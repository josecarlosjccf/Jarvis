import os from 'node:os';
import express from 'express';
import { ENV } from '../config/env.js';
import { getBrasiliaNow } from '../services/timeSyncService.js';

let cachedNetInfo = { ts: 0, data: [] };

export function getLocalNetworkUrls() {
  const now = Date.now();
  if (now - cachedNetInfo.ts < 30000 && cachedNetInfo.data.length > 0) {
    return cachedNetInfo.data;
  }

  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const [ifaceName, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        const isPrivateLan =
          addr.address.startsWith('192.168.') ||
          addr.address.startsWith('10.') ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(addr.address);
        const isVirtual = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Loopback/i.test(ifaceName);
        candidates.push({
          iface: ifaceName,
          ip: addr.address,
          url: `http://${addr.address}:${ENV.PORT}`,
          secureUrl: `https://${addr.address}:${ENV.HTTPS_PORT}`,
          priority: (isPrivateLan ? 2 : 1) - (isVirtual ? 2 : 0)
        });
      }
    }
  }
  candidates.sort((a, b) => b.priority - a.priority);
  cachedNetInfo = { ts: now, data: candidates };
  return candidates;
}

/**
 * Rotas REST da View (front-end) e utilitários internos.
 */
export function createApiRouter({ workspace, hardware, executeSystemTool, timerController, weatherController }) {
  const router = express.Router();

  router.get('/info', (_req, res) => {
    const networkUrls = getLocalNetworkUrls();
    res.json({
      localUrl: `http://localhost:${ENV.PORT}`,
      secureLocalUrl: `https://localhost:${ENV.HTTPS_PORT}`,
      networkUrls,
      primaryNetworkUrl: networkUrls[0]?.url || `http://localhost:${ENV.PORT}`,
      workspacePath: ENV.WORKSPACE_DIR,
      voice: ENV.GEMINI_VOICE,
      platform: process.platform
    });
  });

  router.get('/time', (_req, res) => {
    res.json(getBrasiliaNow());
  });

  router.get('/telemetry', async (_req, res) => {
    try {
      res.json(await hardware.getSnapshot());
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/files', (req, res) => {
    try {
      const folder = typeof req.query.folder === 'string' ? req.query.folder : '';
      res.json(workspace.listFiles(folder));
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  router.get('/download', (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!relPath) return res.status(400).json({ error: 'Parâmetro path obrigatório.' });
      res.download(workspace.resolveSafePath(relPath));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/timers', (_req, res) => {
    try {
      res.json(timerController.snapshot());
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/weather', async (req, res) => {
    try {
      const cidade = typeof req.query.city === 'string' ? req.query.city : undefined;
      const data = await weatherController.consultarClima({ cidade });
      res.status(data.success ? 200 : 502).json(data);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/tools/execute', async (req, res) => {
    try {
      const { name, args } = req.body || {};
      res.json(await executeSystemTool(name, args));
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });

  return router;
}
