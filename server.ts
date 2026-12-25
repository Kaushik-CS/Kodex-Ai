import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {KODEX_LIMITS} from './src/shared/kodex.ts';
import {
  MODEL_ID,
  addLineNumbers,
  buildSystemInstruction,
  getGeminiClient,
  isRateLimited,
  mapGeminiError,
  validateReviewPayload,
} from './server/reviewCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(express.json({limit: '256kb'}));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function writeSseEvent(res: express.Response, payload: Record<string, unknown>): void {
  if (!res.writableEnded) {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'kodex-ai',
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    limits: KODEX_LIMITS,
  });
});

app.post('/api/review', async (req, res) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (isRateLimited(clientIp)) {
    res.status(429).json({
      error: 'Too many requests. Please wait a minute before running another review.',
    });
    return;
  }

  const validated = validateReviewPayload(req.body);
  if (!validated.ok) {
    res.status(validated.status).json({error: validated.error});
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'The AI service is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  let stream: AsyncIterable<{event_type: string; delta?: {type?: string; text?: string}}>;
  try {
    stream = (await ai.interactions.create({
      model: MODEL_ID,
      input: `Review this ${validated.language} code in "${validated.mode}" mode. Lines are 1-indexed for reference:\n\n<source_code>\n${addLineNumbers(validated.code)}\n</source_code>`,
      system_instruction: buildSystemInstruction(validated.language, validated.mode),
      generation_config: {
        thinking_level: 'low',
      },
      stream: true,
      store: false,
    })) as AsyncIterable<{event_type: string; delta?: {type?: string; text?: string}}>;
  } catch (error) {
    const mapped = mapGeminiError(error);
    console.error('[review] upstream initialization failed:', mapped.status);
    res.status(mapped.status).json({error: mapped.message});
    return;
  }

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let emittedAnyText = false;

  try {
    for await (const event of stream) {
      if (clientClosed) {
        break;
      }
      if (
        event.event_type === 'step.delta' &&
        event.delta?.type === 'text' &&
        typeof event.delta.text === 'string' &&
        event.delta.text.length > 0
      ) {
        emittedAnyText = true;
        writeSseEvent(res, {type: 'delta', text: event.delta.text});
      }
    }

    if (!clientClosed) {
      if (!emittedAnyText) {
        writeSseEvent(res, {
          type: 'error',
          message: 'No review output was returned. Please try again with different code.',
        });
      } else {
        writeSseEvent(res, {type: 'done'});
      }
    }
  } catch (error) {
    if (!clientClosed) {
      const mapped = mapGeminiError(error);
      console.error('[review] stream interrupted:', mapped.status);
      writeSseEvent(res, {type: 'error', message: mapped.message});
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// Handle malformed or oversized JSON payloads cleanly without leaking stack traces.
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as {type?: string}).type === 'entity.parse.failed'
  ) {
    res.status(400).json({error: 'Invalid JSON request payload.'});
    return;
  }
  if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as {type?: string}).type === 'entity.too.large'
  ) {
    res.status(413).json({error: 'Request payload is too large. Please shorten your code.'});
    return;
  }
  next(err);
});

async function startServer(): Promise<void> {
  if (!IS_PRODUCTION) {
    const {createServer} = await import('vite');
    const vite = await createServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir, {index: false}));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KODEX AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
