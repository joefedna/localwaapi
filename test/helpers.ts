import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { loadConfig, updateConfig } from '../src/config.js';
import { Outbox } from '../src/outbox.js';
import { createHandler } from '../src/server.js';
import type { Backend, Msg, Outgoing, Status } from '../src/types.js';

export const ALICE = '15551234567@c.us';

export class Fake implements Backend {
  sent: { to: string; text: string; fileBody?: string }[] = [];
  state: Status = { state: 'ready', mode: 'separate' };
  fail = false;
  private fn: (m: Msg) => void = () => {};
  status() { return this.state; }
  async connect() { this.state = { state: 'needs_login', mode: 'separate' }; }
  async close() {}
  onMessage(fn: (m: Msg) => void) { this.fn = fn; }
  receive(text: string) { this.fn({ id: 'm1', chatId: ALICE, from: ALICE, fromMe: false, time: '', type: 'text', text, hasMedia: false }); }
  async chats() { return [{ id: ALICE, name: 'Alice', isGroup: false, unread: 1, lastActivity: null }]; }
  async messages() { return []; }
  async search() { return []; }
  async contacts() { return []; }
  async media() { return { data: Buffer.from('img'), mimetype: 'image/png', filename: '../../evil.png' }; }
  async resolve(to: string) { return to.startsWith('999') ? null : { id: to, name: 'Alice', isGroup: false, hasChat: true, number: to.split('@')[0] }; }
  async send(to: string, m: Outgoing) {
    if (this.fail) throw new Error('boom.');
    this.sent.push({ to, text: m.text, fileBody: m.file && fs.readFileSync(m.file, 'utf8') });
    return { messageId: `sent${this.sent.length}` };
  }
}

export async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localwaapi-test-'));
  process.env.LOCALWA_HOME = dir;
  const wa = new Fake();
  const outbox = new Outbox(wa, 0);
  const shown = { count: 0 };
  const server = http.createServer(createHandler(wa, outbox, async () => { shown.count++; }, () => {}));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  const config = updateConfig((c) => { c.port = port; });
  const call = async (method: string, p: string, o: { body?: unknown; token?: string; headers?: Record<string, string> } = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, {
      method, headers: { authorization: `Bearer ${o.token ?? config.agentToken}`, ...o.headers }, body: o.body === undefined ? undefined : JSON.stringify(o.body),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
  return { dir, wa, outbox, shown, port, call, config: loadConfig(), stop: () => { server.close(); server.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
