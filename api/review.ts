import type {IncomingMessage, ServerResponse} from 'node:http';
import {
  MODEL_ID,
  addLineNumbers,
  buildSystemInstruction,
  getGeminiClient,
  isRateLimited,
  mapGeminiError,
  validateReviewPayload,
} from '../server/reviewCore.ts';

interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

const MAX_BODY_BYTES = 256 * 1024;

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function writeSse(res: ServerResponse, payload: Record<string, unknown>): void {
  if (!res.writableEnded) {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

async function readJsonBody(req: VercelRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      return JSON.parse(req.body);
    }
    if (Buffer.isBuffer(req.body)) {
      return JSON.parse(req.body.toString('utf8'));
    }
    return req.body;
  }

  return await new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), {type: 'entity.too.large'}));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), {type: 'entity.parse.failed'}));
      }
    });
    req.on('error', reject);
  });
}

function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, {error: 'Method not allowed. Use POST.'});
    return;
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp)) {
    sendJson(res, 429, {
      error: 'Too many requests. Please wait a minute before running another review.',
    });
    return;
  }

  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const errType = (err as {type?: string} | null)?.type;
    if (errType === 'entity.too.large') {
      sendJson(res, 413, {error: 'Request payload is too large. Please shorten your code.'});
      return;
    }
    sendJson(res, 400, {error: 'Invalid JSON request payload.'});
    return;
  }

  const validated = validateReviewPayload(body);
  if (!validated.ok) {
    sendJson(res, validated.status, {error: validated.error});
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    sendJson(res, 503, {
      error: 'The AI service is not configured yet. Please add GEMINI_API_KEY in Vercel Environment Variables.',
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
    console.error('[api/review] upstream initialization failed:', mapped.status);
    sendJson(res, mapped.status, {error: mapped.message});
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let emittedAnyText = false;

  try {
    for await (const event of stream) {
      if (clientClosed) break;
      if (
        event.event_type === 'step.delta' &&
        event.delta?.type === 'text' &&
        typeof event.delta.text === 'string' &&
        event.delta.text.length > 0
      ) {
        emittedAnyText = true;
        writeSse(res, {type: 'delta', text: event.delta.text});
      }
    }

    if (!clientClosed) {
      if (!emittedAnyText) {
        writeSse(res, {
          type: 'error',
          message: 'No review output was returned. Please try again with different code.',
        });
      } else {
        writeSse(res, {type: 'done'});
      }
    }
  } catch (error) {
    if (!clientClosed) {
      const mapped = mapGeminiError(error);
      console.error('[api/review] stream interrupted:', mapped.status);
      writeSse(res, {type: 'error', message: mapped.message});
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}
