import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import express from 'express';
import selfsigned from 'selfsigned';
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
import { createDocumentJobService } from './src/services/documentJobService.js';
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
const documentJobService = createDocumentJobService({
  workspace, documentModel, hub, aiRouter
});

/* ---------- MVC: Controllers ---------- */
const systemController = createSystemController({
  systemModel,
  workspaceDir: ENV.WORKSPACE_DIR,
  serverDir: ENV.SERVER_DIR
});
const weatherController = createWeatherController({ weatherModel, hub });
const timerController = createTimerController({ timerModel, hub, systemModel });
const documentController = createDocumentController({ documentModel, documentJobService });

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

/* ---------- HTTPS autoassinado (microfone/fala no celular via IP) ----------
 * getUserMedia exige contexto seguro: http://IP não libera o mic no celular.
 * O HTTPS na porta extra resolve — o usuário aceita o aviso do cert 1x. */
function lanIPv4s() {
  const out = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out;
}

async function createHttpsServer() {
  try {
    const altNames = [
      { type: 2, value: 'localhost' },
      { type: 7, value: '127.0.0.1' },
      ...lanIPv4s().map((ip) => ({ type: 7, value: ip }))
    ];
    const pems = await new Promise((resolve, reject) => {
      selfsigned.generate(
        [{ name: 'commonName', value: 'J.A.R.V.I.S.' }],
        {
          days: 825,
          keySize: 2048,
          algorithm: 'sha256',
          extensions: [{ name: 'subjectAltName', altNames }]
        },
        (err, p) => (err ? reject(err) : resolve(p))
      );
    });
    const s = https.createServer({ key: pems.private, cert: pems.cert }, app);
    s.listen(ENV.HTTPS_PORT, '0.0.0.0', () => {
      console.log(`   HTTPS      : https://localhost:${ENV.HTTPS_PORT} (para celular/rede — aceite o aviso do certificado 1x)`);
      for (const ip of lanIPv4s()) {
        console.log(`   Celular    : https://${ip}:${ENV.HTTPS_PORT}`);
      }
    });
    return s;
  } catch (err) {
    console.warn(`[Núcleo] HTTPS indisponível (${err.message}) — voz por IP não funcionará no celular.`);
    return null;
  }
}

const httpsServer = await createHttpsServer();
attachJarvisWebSocket({
  server: httpsServer ? [server, httpsServer] : server,
  memory,
  hardware,
  aiRouter,
  executeSystemTool,
  hub
});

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
  if (httpsServer) {
    console.log(`   Celular     : https://localhost:${ENV.HTTPS_PORT} (PC) / https://<IP-do-PC>:${ENV.HTTPS_PORT} (celular — aceite o aviso do certificado 1x)`);
  }
  console.log('==============================================================\n');
});
