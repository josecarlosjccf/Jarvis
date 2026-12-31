/**
 * Ponte Node <-> Python (python/jarvis_ai/*).
 *
 * Cada script Python lê um JSON no stdin e responde um JSON no stdout.
 * Se o Python ou as dependências não existirem, tudo retorna null e o
 * chamador cai no fallback em JavaScript — o J.A.R.V.I.S. nunca quebra.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const SCRIPTS_DIR = path.join(PROJECT_ROOT, 'python', 'jarvis_ai');

const PYTHON_CANDIDATES = process.platform === 'win32'
  ? ['python', 'py', 'python3']
  : ['python3', 'python'];

let cachedPython = null; // null = ainda não testado | false = indisponível | string = binário
let availabilityChecked = false;

async function detectPython() {
  if (availabilityChecked) return cachedPython || null;
  availabilityChecked = true;
  for (const cmd of PYTHON_CANDIDATES) {
    // `py` no Windows exige `-3` para escolher o Python 3
    const probe = cmd === 'py' ? ['-3', '--version'] : ['--version'];
    const ok = await new Promise((resolve) => {
      const child = spawn(cmd, probe, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      child.on('error', () => resolve(false));
      child.on('close', (code) => resolve(code === 0));
      setTimeout(() => {
        try { child.kill(); } catch { /* noop */ }
        resolve(false);
      }, 4000).unref();
    });
    if (ok) {
      cachedPython = cmd;
      return cmd;
    }
  }
  cachedPython = false;
  return null;
}

/**
 * Executa um script Python com payload JSON.
 * @returns {Promise<object|null>} JSON parseado ou null se indisponível/falhar.
 */
export async function runPython(scriptName, payload, { timeoutMs = 20000, maxStdout = 8 * 1024 * 1024 } = {}) {
  const bin = await detectPython();
  if (!bin) return null;

  const scriptPath = path.join(SCRIPTS_DIR, scriptName);
  if (!fs.existsSync(scriptPath)) return null;

  const args = bin === 'py' ? ['-3', scriptPath] : [scriptPath];
  const input = JSON.stringify(payload ?? {});

  return new Promise((resolve) => {
    let stdout = '';
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* noop */ }
      done(null);
    }, timeoutMs);
    timer.unref?.();

    let child;
    try {
      child = spawn(bin, args, {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: SCRIPTS_DIR
      });
    } catch {
      done(null);
      return;
    }

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.length > maxStdout) {
        try { child.kill('SIGKILL'); } catch { /* noop */ }
        done(null);
      }
    });
    child.stderr.on('data', () => { /* stderr ignorado — script sinaliza via JSON */ });
    child.on('error', () => done(null));
    child.on('close', () => {
      try {
        const parsed = JSON.parse(stdout.trim().split('\n').pop());
        done(parsed && typeof parsed === 'object' ? parsed : null);
      } catch {
        done(null);
      }
    });

    try {
      child.stdin.write(input);
      child.stdin.end();
    } catch {
      done(null);
    }
  });
}

/** true se houver Python utilizável (cacheado após a 1ª chamada). */
export async function isPythonAvailable() {
  return (await detectPython()) !== null;
}
