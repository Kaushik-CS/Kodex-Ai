import type {IncomingMessage, ServerResponse} from 'node:http';
import {
  getGeminiClient,
  isCrossOriginRequest,
  isRateLimited,
  streamReviewWithFallback,
  validateReviewPayload,
} from '../server/reviewCore.ts';

export const config = {
  maxDuration: 60,
};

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
  if (!res.writableEnded && !res.destroyed) {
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
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  const vercelFwd = req.headers['x-vercel-forwarded-for'];
  if (typeof vercelFwd === 'string' && vercelFwd.trim()) {
    return vercelFwd.split(',')[0].trim();
  }
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    const parts = fwd.split(',').map((p) => p.trim()).filter(Boolean);
    return parts[parts.length - 1] || 'unknown';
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

  if (isCrossOriginRequest(req.headers)) {
    sendJson(res, 403, {error: 'Cross-origin requests are not allowed.'});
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
      error:
        'The AI service is not configured yet. Please add GEMINI_API_KEY in Vercel Environment Variables.',
    });
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  if (!res.writableEnded && !res.destroyed) {
    res.write(': connected\n\n');
  }

  try {
    const result = await streamReviewWithFallback({
      ai,
      code: validated.code,
      language: validated.language,
      mode: validated.mode,
      shouldAbort: () => Boolean(res.writableEnded || res.destroyed),
      onDelta: (text) => writeSse(res, {type: 'delta', text}),
    });

    if (!res.writableEnded && !res.destroyed) {
      if (result.ok) {
        writeSse(res, {type: 'done'});
      } else {
        writeSse(res, {type: 'error', message: result.message});
      }
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}
