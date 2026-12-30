import http from 'node:http';
import express from 'express';
import { ENV } from './src/config/env.js';
import { WorkspaceModel } from './src/models/workspaceModel.js';
import { MemoryModel } from './src/models/memoryModel.js';
import { HardwareModel } from './src/models/hardwareModel.js';
import { SystemControlModel } from './src/models/systemControlModel.js';
import { WeatherModel } from './src/models/weatherModel.js';
import { TimerModel } from './src/models/timerModel.js';
import { NotesModel } from './src/models/notesModel.js';
import { DocumentModel } from './src/models/documentModel.js';
import { AiRouterService } from './src/services/aiRouterService.js';
import { startTimeSyncScheduler } from './src/services/timeSyncService.js';
import { createSessionHub } from './src/services/sessionHub.js';
import { createToolExecutor } from './src/controllers/toolController.js';
import { createSystemController } from './src/controllers/systemController.js';
import { createWeatherController } from './src/controllers/weatherController.js';
import { createTimerController } from './src/controllers/timerController.js';
import { createDocumentController } from './src/controllers/documentController.js';
import { createApiRouter, getLocalNetworkUrls } from './src/routes/apiRoutes.js';
import { createUploadRouter } from './src/routes/uploadRoutes.js';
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

/* ---------- MVC: Models ---------- */
const systemModel = new SystemControlModel();
const weatherModel = new WeatherModel({ defaultCity: ENV.JARVIS_WEATHER_CITY });
const timerModel = new TimerModel();
const notesModel = new NotesModel(ENV.SERVER_DIR);
const documentModel = new DocumentModel({ workspaceModel: workspace });

/* ---------- Session Hub (WebSocket broadcast + upload injectors) ---------- */
const hub = createSessionHub();

/* ---------- MVC: Controllers ---------- */
const systemController = createSystemController({
  systemModel,
  workspaceDir: ENV.WORKSPACE_DIR,
  serverDir: ENV.SERVER_DIR
});
const weatherController = createWeatherController({ weatherModel, hub });
const timerController = createTimerController({ timerModel, hub, systemModel });
const documentController = createDocumentController({ documentModel });

const executeSystemTool = createToolExecutor({
  workspace,
  memory,
  hardware,
  systemController,
  weatherController,
  timerController,
  documentController,
  notes: notesModel,
  aiRouter
});

timerController.start(1000);

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(ENV.PUBLIC_DIR, { etag: true, lastModified: true }));

app.use(
  '/workspace',
  express.static(ENV.WORKSPACE_DIR, {
    setHeaders: (res, filePath) => {
      if (/\.(md|csv|txt|json|html)$/i.test(filePath)) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
    }
  })
);

/* ---------- MVC: Routes ---------- */
app.use(
  '/api',
  createApiRouter({ workspace, hardware, executeSystemTool, timerController, weatherController })
);
app.use('/api', createUploadRouter({ aiRouter, hub }));

const server = http.createServer(app);
attachJarvisWebSocket({ server, memory, hardware, aiRouter, executeSystemTool, hub });

server.listen(ENV.PORT, '0.0.0.0', () => {
  const networkUrls = getLocalNetworkUrls();
  console.log('\n==============================================================');
  console.log('   J.A.R.V.I.S. // ASSISTENTE PESSOAL NEURAL ONLINE');
  console.log('==============================================================');
  console.log(`   Núcleo      : Multi-Modelo Adaptativo (Voz: ${ENV.GEMINI_VOICE})`);
  console.log(`   Workspace   : ${ENV.WORKSPACE_DIR}`);
  console.log(`   Servidor    : ${ENV.SERVER_DIR}`);
  console.log(`   Local (PC)  : http://localhost:${ENV.PORT}`);
  for (const net of networkUrls) {
    console.log(`   Rede Wi-Fi  : ${net.url} (${net.iface})`);
  }
  console.log('==============================================================\n');
});
