import express from 'express';
import multer from 'multer';
import { ENV } from '../config/env.js';
import {
  MAX_UPLOAD_FILES,
  MAX_UPLOAD_BYTES,
  processUploadedFiles,
  analyzeFilesMultimodal
} from '../services/fileAnalyzerService.js';

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: MAX_UPLOAD_FILES,
    fileSize: MAX_UPLOAD_BYTES
  }
});

export function createUploadRouter({ aiRouter, activeSessions }) {
  const router = express.Router();

  router.post('/analyze-upload', (req, res) => {
    uploadMiddleware.array('files', MAX_UPLOAD_FILES)(req, res, async (uploadErr) => {
      if (uploadErr) {
        if (uploadErr.code === 'LIMIT_FILE_COUNT') {
          return res.status(400).json({
            success: false,
            error: `Limite excedido: máximo de ${MAX_UPLOAD_FILES} arquivos por envio.`
          });
        }
        if (uploadErr.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({
            success: false,
            error: 'Um dos arquivos excede o limite máximo de 20 MB.'
          });
        }
        return res.status(400).json({ success: false, error: uploadErr.message });
      }

      try {
        const processedFiles = await processUploadedFiles(req.files);
        const userPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';

        const analysis = await analyzeFilesMultimodal({
          geminiApiKey: ENV.GEMINI_API_KEY,
          prompt: userPrompt,
          processedFiles,
          aiRouter
        });

        for (const injectFn of activeSessions) {
          injectFn({ processedFiles, analysis, userPrompt });
        }

        res.json({
          success: true,
          files: processedFiles.map((f) => ({
            name: f.name,
            kind: f.kind,
            size: f.size
          })),
          analysis
        });
      } catch (err) {
        res.status(400).json({ success: false, error: err.message });
      }
    });
  });

  return router;
}
