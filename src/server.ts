import { createHmac, timingSafeEqual } from 'node:crypto';
import type http from 'node:http';
import { z } from 'zod';
import { loadConfig } from './config.js';
import { normalizeRecipient, Outbox } from './outbox.js';
import { HttpError, type Backend, type Msg } from './types.js';

export const proof = (token: string, nonce: string) => createHmac('sha256', token).update(`localwaapi:${nonce}`).digest('hex');

const same = (a: string, b: string) => {
  const x = createHmac('sha256', 'cmp').update(a).digest();
  return timingSafeEqual(x, createHmac('sha256', 'cmp').update(b).digest());
};

const limit = (max: number, fallback: number) => z.coerce.number().int().min(1).max(max).default(fallback);
const flag = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');
const chatId = z.string().regex(/^[\w.-]+@(c\.us|g\.us|lid)$/, 'must be a chat id');
const SendBody = z.strictObject({ to: z.string().min(1).max(100), text: z.string().max(65_536).optional(), file: z.string().optional(), quotedId: z.string().optional(), prompt: z.boolean().default(true) });

async function readJson(req: http.IncomingMessage): Promise<unknown> {
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1_000_000) throw new HttpError(413, 'Request body is too large.');
  }
  try { return body ? JSON.parse(body) : {}; } catch { throw new HttpError(400, 'Body must be JSON.'); }
}

export function sendWebhook(m: Msg) {
  const hook = loadConfig().webhook;
  if (!hook) return;
  const body = JSON.stringify({ event: 'message', message: m });
  const signature = createHmac('sha256', hook.secret).update(body).digest('hex');
  const attempt = async (n: number): Promise<void> => {
    try {
      const r = await fetch(hook.url, {
        method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { 'content-type': 'application/json', 'x-localwaapi-signature': `sha256=${signature}` },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (n < 3) { setTimeout(() => void attempt(n + 1), 1000 * 4 ** (n - 1)); return; }
      console.error(`Webhook failed after 3 attempts: ${(e as Error).message}`);
    }
  };
  void attempt(1);
}

export function createHandler(wa: Backend, outbox: Outbox, showApprovals: () => Promise<void>, onStop: () => void): http.RequestListener {
  wa.onMessage(sendWebhook);

  const route = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const config = loadConfig();
    const port = (req.socket.address() as { port: number }).port;
    // Web pages always send Origin on cross-site POSTs, and a rebinding attack shows a foreign Host.
    if (req.headers.origin || ![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) throw new HttpError(403, 'Browser requests are not allowed.');

    const url = new URL(req.url ?? '/', 'http://localhost');
    const query = Object.fromEntries(url.searchParams);
    if (url.pathname === '/health') return { app: 'localwaapi', proof: proof(config.agentToken, (query.nonce ?? '').slice(0, 100)) };

    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    const admin = same(token, config.adminToken);
    if (!admin && !same(token, config.agentToken)) throw new HttpError(401, 'Missing or wrong token. Run: localwa token');
    const needAdmin = () => { if (!admin) throw new HttpError(403, 'Only the person at this computer can do this. Run: localwa approve'); };

    const parts = url.pathname.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { throw new HttpError(400, 'Bad path.'); } });
    if (parts.shift() !== 'v1') throw new HttpError(404, 'Not found.');
    const [a, b, c] = parts;

    if (req.method === 'GET') {
      if (a === 'status' && !b) {
        return { ...wa.status(), pendingApprovals: outbox.pending().length };
      }
      if (a === 'chats' && !b) return wa.chats(z.object({ query: z.string().optional(), unread: flag, limit: limit(200, 30) }).parse(query));
      if (a === 'chats' && c === 'messages') return wa.messages(chatId.parse(b), z.object({ limit: limit(200, 30) }).parse(query).limit);
      if (a === 'messages' && b === 'search') {
        const q = z.object({ q: z.string().min(1), chatId: chatId.optional(), limit: limit(100, 20) }).parse(query);
        return wa.search(q.q, q.chatId, q.limit);
      }
      if (a === 'messages' && b && c === 'media') {
        const m = await wa.media(b);
        if (!m) throw new HttpError(404, 'This message has no media, or it is no longer available.');
        res.writeHead(200, {
          'content-type': m.mimetype, 'content-length': m.data.length, 'x-content-type-options': 'nosniff',
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(m.filename || 'media')}`,
        });
        res.end(m.data);
        return undefined;
      }
      if (a === 'contacts' && !b) {
        const q = z.object({ query: z.string().min(1), limit: limit(100, 20) }).parse(query);
        return wa.contacts(q.query, q.limit);
      }
      if (a === 'outbox' && !b) return outbox.pending();
      if (a === 'outbox' && !c) return outbox.get(b);
    }
    if (req.method === 'POST') {
      if (a === 'messages' && !b) {
        const { prompt, ...body } = SendBody.parse(await readJson(req));
        const item = await outbox.request(body);
        if (item.status === 'pending' && prompt) void showApprovals();
        res.statusCode = item.status === 'pending' ? 202 : item.status === 'sent' ? 200 : 502;
        return item;
      }
      if (a === 'outbox' && b === 'show') { void showApprovals(); return { ok: true }; }
      if (a === 'outbox' && c === 'approve') { needAdmin(); return outbox.approve(b); }
      if (a === 'outbox' && c === 'reject') { needAdmin(); return outbox.reject(b); }
      if (a === 'resolve' && !b) {
        needAdmin();
        const found = await wa.resolve(normalizeRecipient(z.object({ to: z.string() }).parse(await readJson(req)).to));
        if (!found) throw new HttpError(404, 'That number is not on WhatsApp, or the chat does not exist.');
        return found;
      }
      if (a === 'connect' && !b) {
        needAdmin();
        void wa.connect(z.object({ mode: z.enum(['attach', 'separate']) }).parse(await readJson(req)).mode);
        return { ok: true };
      }
      if (a === 'stop' && !b) { needAdmin(); res.on('finish', onStop); return { ok: true }; }
    }
    throw new HttpError(404, 'Not found.');
  };

  return (req, res) => {
    route(req, res).then(
      (data) => { if (data !== undefined) json(res, res.statusCode, data); },
      (e) => {
        if (res.headersSent) return void res.destroy();
        if (e instanceof HttpError) return json(res, e.status, { error: e.message });
        if (e instanceof z.ZodError) return json(res, 400, { error: e.issues.map((i) => `${i.path.join('.') || 'request'}: ${i.message}`).join('; ') });
        console.error(`${req.method} failed: ${e instanceof Error ? e.message : e}`);
        json(res, 500, { error: 'WhatsApp Web returned an error. See: localwa logs' });
      },
    );
  };
}

function json(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}
