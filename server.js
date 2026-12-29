import http from 'node:http';
import express from 'express';
import { ENV } from './src/config/env.js';
import { WorkspaceModel } from './src/models/workspaceModel.js';
import { MemoryModel } from './src/models/memoryModel.js';
import { HardwareModel } from './src/models/hardwareModel.js';
import { AiRouterService } from './src/services/aiRouterService.js';
import { startTimeSyncScheduler } from './src/services/timeSyncService.js';
import { createToolExecutor } from './src/controllers/toolController.js';
import { createApiRouter, getLocalNetworkUrls } from './src/controllers/apiController.js';
import { createUploadRouter } from './src/controllers/uploadController.js';
import { attachJarvisWebSocket } from './src/controllers/jarvisSocketController.js';

const workspace = new WorkspaceModel(ENV.WORKSPACE_DIR);
const hardware = new HardwareModel();
startTimeSyncScheduler();

const memory = new MemoryModel({
  serverDir: ENV.SERVER_DIR,
  workspaceDir: ENV.WORKSPACE_DIR,
  secretKeyHex: ENV.JARVIS_MEMORY_KEY
});

const aiRouter = new AiRouterService({
  geminiApiKey: ENV.GEMINI_API_KEY,
  groqApiKey: ENV.GROQ_API_KEY,
  hfApiKey: ENV.HF_API_KEY
});

const executeSystemTool = createToolExecutor({ workspace, memory });
const activeSessions = new Set();

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(ENV.PUBLIC_DIR, { etag: true, lastModified: true }));

app.use(
  '/workspace',
  express.static(ENV.WORKSPACE_DIR, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.md') || filePath.endsWith('.csv') || filePath.endsWith('.txt')) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
    }
  })
);

app.use('/api', createApiRouter({ workspace, hardware, executeSystemTool }));
app.use('/api', createUploadRouter({ aiRouter, activeSessions }));

const server = http.createServer(app);
attachJarvisWebSocket({ server, memory, hardware, aiRouter, executeSystemTool, activeSessions });

server.listen(ENV.PORT, '0.0.0.0', () => {
  const networkUrls = getLocalNetworkUrls();
  console.log('\n==============================================================');
  console.log('   J.A.R.V.I.S. // ASSISTENTE PESSOAL NEURAL ONLINE');
  console.log('==============================================================');
  console.log(`   Núcleo      : Multi-Modelo Adaptativo (Voz: ${ENV.GEMINI_VOICE})`);
  console.log(`   Workspace   : ${ENV.WORKSPACE_DIR}`);
  console.log(`   Local (PC)  : http://localhost:${ENV.PORT}`);
  for (const net of networkUrls) {
    console.log(`   Rede Wi-Fi  : ${net.url} (${net.iface})`);
  }
  console.log('==============================================================\n');
});
