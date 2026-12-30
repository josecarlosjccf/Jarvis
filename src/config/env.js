import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const ENV = {
  PORT: Number(process.env.PORT || 3000),
  HTTPS_PORT: Number(process.env.JARVIS_HTTPS_PORT || 3443),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  HF_API_KEY: process.env.HF_API_KEY,
  GEMINI_VOICE: process.env.GEMINI_VOICE || 'Charon',
  JARVIS_MEMORY_KEY: process.env.JARVIS_MEMORY_KEY,
  JARVIS_WEATHER_CITY: process.env.JARVIS_WEATHER_CITY || 'São Paulo',
  ROOT_DIR,
  PUBLIC_DIR: path.join(ROOT_DIR, 'public'),
  WORKSPACE_DIR: path.join(ROOT_DIR, 'JARVIS_Workspace'),
  SERVER_DIR: path.join(ROOT_DIR, 'JARVIS_Server')
};

export const GEMINI_LIVE_PROFILES = [
  {
    id: process.env.GEMINI_LIVE_MODEL || 'models/gemini-3.1-flash-live-preview',
    capabilities: { tools: true, transcription: true, audioInputFormat: 'audio' }
  },
  {
    id: 'models/gemini-2.5-flash-native-audio-preview-12-2025',
    capabilities: { tools: true, transcription: true, audioInputFormat: 'audio' }
  },
  {
    id: 'models/gemini-2.5-flash-native-audio-preview-09-2025',
    capabilities: { tools: true, transcription: true, audioInputFormat: 'audio' }
  }
];
