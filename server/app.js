import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import problemsRouter from './routes/problems.js';
import archiveRouter from './routes/archive.js';
import { toErrorResponse } from './lib/errors.js';
import { config } from './config.js';
import { isMistralConfigured } from './services/mistral.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.join(here, '..', 'web');

export function createApp({ onShutdown } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, now: new Date().toISOString() });
  });

  app.get('/api/meta', (req, res) => {
    res.json({
      mistral: {
        configured: isMistralConfigured(),
        model: config.mistral.model,
      },
      archiveDir: config.archiveDir,
    });
  });

  /**
   * POST /api/shutdown —— 停止工作台进程。
   * 要求 JSON 请求体（跨站表单发不出来）并显式 confirm，避免误触或被任意页面关闭。
   */
  app.post('/api/shutdown', (req, res) => {
    if (!req.is('application/json')) {
      res
        .status(415)
        .json({ error: { code: 'unsupported_media_type', message: '需要 application/json 请求体' } });
      return;
    }
    if (!onShutdown) {
      res
        .status(503)
        .json({ error: { code: 'shutdown_unavailable', message: '当前运行方式不支持关闭' } });
      return;
    }
    if (req.body?.confirm !== true) {
      res
        .status(400)
        .json({ error: { code: 'confirm_required', message: '需要 {"confirm": true}' } });
      return;
    }

    res.json({ ok: true, message: '工作台即将关闭' });
    res.on('finish', () => setImmediate(onShutdown));
  });

  app.use('/api/problems', problemsRouter);
  app.use('/api/archive', archiveRouter);

  app.all('/api/*splat', (req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: '接口不存在' } });
  });

  app.use(express.static(webRoot, { extensions: ['html'] }));

  // 本地 KaTeX，预览公式时不依赖 CDN
  app.use(
    '/vendor/katex',
    express.static(path.join(here, '..', 'node_modules', 'katex', 'dist'), {
      maxAge: '7d',
      immutable: true,
    }),
  );

  app.use((err, req, res, next) => {
    const { status, body } = toErrorResponse(err);
    if (status >= 500) console.error('[api]', err);
    res.status(status).json(body);
  });

  return app;
}
