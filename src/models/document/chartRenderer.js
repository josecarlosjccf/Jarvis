import { runPython } from '../../services/pythonBridge.js';

function pngSize(buf) {
  // PNG IHDR: largura/altura em big-endian nos bytes 16-24
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  return null;
}

/**
 * Gera gráfico PNG 300 DPI via Python (matplotlib/pandas).
 * Retorna { buf, size } ou null se Python/deps indisponíveis.
 */
export async function renderChartPng(spec) {
  const py = await runPython('chart_generator.py', { spec }, { timeoutMs: 60000, maxStdout: 16 * 1024 * 1024 });
  if (!py?.ok || !py.png_b64) return null;
  const buf = Buffer.from(py.png_b64, 'base64');
  return { buf, size: pngSize(buf) };
}
