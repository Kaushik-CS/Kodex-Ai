import type {IncomingMessage, ServerResponse} from 'node:http';
import {KODEX_LIMITS} from '../src/shared/kodex.ts';

export default function handler(_req: IncomingMessage, res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.statusCode = 200;
  res.end(
    JSON.stringify({
      ok: true,
      service: 'kodex-ai',
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      limits: KODEX_LIMITS,
    }),
  );
}
