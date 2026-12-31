/**
 * Criptografia e compressão (AES-256-GCM + Brotli) da memória e dos logs.
 * Extraído de memoryModel.js — funções puras, recebem a chave por parâmetro.
 */
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { getBrasiliaNow } from '../../services/timeSyncService.js';

const brotliCompressAsync = promisify(zlib.brotliCompress);

export const MAGIC_HEADER = Buffer.from('JVSM');
export const LOG_MAGIC_HEADER = Buffer.from('JVSL');
const V3_FORMAT_VERSION = 0x03;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function packMemoryForDisk(state) {
  const packTurns = (arr) =>
    (arr || []).map((t) => [
      t.role === 'user' ? 0 : 1,
      t.content,
      t.timestamp ? Math.floor(new Date(t.timestamp).getTime() / 1000) : 0
    ]);
  return {
    v: 3,
    u: Math.floor(getBrasiliaNow().epochMs / 1000),
    f: state.layers.facts || [],
    s: state.layers.compactedSummary || '',
    r: packTurns(state.layers.recentTurns),
    a: packTurns(state.layers.archiveTurns)
  };
}

function unpackMemoryFromDisk(parsed) {
  if (parsed?.v === 3) {
    const unpackTurns = (arr) =>
      (arr || []).map(([roleCode, content, epochSec]) => ({
        role: roleCode === 0 ? 'user' : 'assistant',
        content,
        timestamp: epochSec ? new Date(epochSec * 1000).toISOString() : new Date().toISOString()
      }));
    return {
      version: 3,
      updatedAt: parsed.u ? new Date(parsed.u * 1000).toISOString() : new Date().toISOString(),
      layers: {
        facts: Array.isArray(parsed.f) ? parsed.f : [],
        compactedSummary: typeof parsed.s === 'string' ? parsed.s : '',
        recentTurns: unpackTurns(parsed.r),
        archiveTurns: unpackTurns(parsed.a)
      }
    };
  }
  return parsed;
}

function deriveSubkey(key, salt, magicHeader) {
  return Buffer.from(
    crypto.hkdfSync('sha256', key, salt, Buffer.concat([magicHeader, Buffer.from('-v3')]), 32)
  );
}

const BROTLI_PARAMS = {
  params: {
    [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
    [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
    [zlib.constants.BROTLI_PARAM_LGWIN]: 24
  }
};

function buildEncryptedPayload(key, compressed, magicHeader) {
  const versionByte = Buffer.from([V3_FORMAT_VERSION]);
  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const subkey = deriveSubkey(key, salt, magicHeader);
  const cipher = crypto.createCipheriv('aes-256-gcm', subkey, iv);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  return Buffer.concat([magicHeader, versionByte, salt, iv, cipher.getAuthTag(), ciphertext]);
}

export function encryptAndCompress(key, obj, magicHeader = MAGIC_HEADER) {
  const payloadObj = magicHeader.equals(MAGIC_HEADER) ? packMemoryForDisk(obj) : obj;
  const jsonBytes = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const compressed = zlib.brotliCompressSync(jsonBytes, BROTLI_PARAMS);
  return buildEncryptedPayload(key, compressed, magicHeader);
}

export async function encryptAndCompressAsync(key, obj, magicHeader = MAGIC_HEADER) {
  const payloadObj = magicHeader.equals(MAGIC_HEADER) ? packMemoryForDisk(obj) : obj;
  const jsonBytes = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const compressed = await brotliCompressAsync(jsonBytes, BROTLI_PARAMS);
  return buildEncryptedPayload(key, compressed, magicHeader);
}

export function decryptAndDecompress(key, buffer, expectedMagic = MAGIC_HEADER) {
  if (buffer.length < expectedMagic.length + IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Arquivo criptografado corrompido ou incompleto.');
  }
  const magic = buffer.subarray(0, 4);
  if (!magic.equals(expectedMagic)) {
    throw new Error('Cabeçalho inválido no arquivo criptografado.');
  }

  let keyToUse = key;
  let ivStart = 4;

  if (buffer[4] === V3_FORMAT_VERSION && buffer.length >= 4 + 1 + SALT_LENGTH + IV_LENGTH + AUTH_TAG_LENGTH) {
    const salt = buffer.subarray(5, 5 + SALT_LENGTH);
    keyToUse = deriveSubkey(key, salt, expectedMagic);
    ivStart = 5 + SALT_LENGTH;
  }

  const tagStart = ivStart + IV_LENGTH;
  const dataStart = tagStart + AUTH_TAG_LENGTH;
  const iv = buffer.subarray(ivStart, tagStart);
  const authTag = buffer.subarray(tagStart, dataStart);
  const ciphertext = buffer.subarray(dataStart);

  const decipher = crypto.createDecipheriv('aes-256-gcm', keyToUse, iv);
  decipher.setAuthTag(authTag);
  const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const jsonBytes = zlib.brotliDecompressSync(compressed);
  const parsed = JSON.parse(jsonBytes.toString('utf8'));
  return expectedMagic.equals(MAGIC_HEADER) ? unpackMemoryFromDisk(parsed) : parsed;
}
