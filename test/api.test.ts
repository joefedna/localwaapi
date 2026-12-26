import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { visible } from '../src/describe.js';
import { updateConfig } from '../src/config.js';
import { normalizeRecipient, Outbox } from '../src/outbox.js';
import { ALICE, start } from './helpers.js';

let t: Awaited<ReturnType<typeof start>>;
beforeEach(async () => { t = await start(); });
afterEach(() => t.stop());

const send = (body: object, token?: string) => t.call('POST', '/v1/messages', { body: { to: ALICE, ...body }, token });
const approve = (id: string, token = t.config.adminToken) => t.call('POST', `/v1/outbox/${id}/approve`, { token });

test('requires a token and refuses browsers and foreign hosts', async () => {
  assert.equal((await t.call('GET', '/v1/chats', { token: 'nope' })).status, 401);
  assert.equal((await t.call('GET', '/v1/chats', { headers: { origin: 'https://evil.test' } })).status, 403);
  const status = await new Promise((r) => http.get({ port: t.port, host: '127.0.0.1', path: '/v1/chats', headers: { host: 'evil.test', authorization: `Bearer ${t.config.agentToken}` } }, (x) => r(x.statusCode)));
  assert.equal(status, 403);
  assert.equal((await t.call('GET', '/v1/chats')).body[0].name, 'Alice');
});

test('secrets are only readable by the owner', { skip: process.platform === 'win32' }, () => {
  assert.equal(fs.statSync(path.join(t.dir, 'config.json')).mode & 0o777, 0o600);
});

test('a send waits, and an agent cannot approve it', async () => {
  const r = await send({ text: 'hi' });
  assert.equal(r.status, 202);
  assert.equal((await approve(r.body.id, t.config.agentToken)).status, 403);
  assert.equal(t.wa.sent.length, 0);
  assert.equal((await approve(r.body.id)).body.status, 'sent');
  assert.deepEqual(t.wa.sent.map((s) => s.text), ['hi']);
});

test('double approval sends once', async () => {
  const { body } = await send({ text: 'hi' });
  const codes = (await Promise.all([approve(body.id), approve(body.id)])).map((r) => r.status).sort();
  assert.deepEqual(codes, [200, 409]);
  assert.equal(t.wa.sent.length, 1);
});

test('rejected messages cannot be sent', async () => {
  const { body } = await send({ text: 'hi' });
  await t.call('POST', `/v1/outbox/${body.id}/reject`, { token: t.config.adminToken });
  assert.equal((await approve(body.id)).status, 409);
  assert.equal(t.wa.sent.length, 0);
});

test('allowed chats skip approval for text but not files', async () => {
  updateConfig((c) => { c.allow = [{ id: ALICE, name: 'Alice' }]; });
  assert.equal((await send({ text: 'hi' })).body.status, 'sent');
  const file = path.join(t.dir, 'a.txt');
  fs.writeFileSync(file, 'x');
  assert.equal((await send({ file })).body.status, 'pending');
});

test('automatic sending skips approval for text to any chat but not for files', async () => {
  assert.equal((await send({ text: 'hi' })).body.status, 'pending');
  updateConfig((c) => { c.autoSend = true; });
  assert.equal((await send({ text: 'hi' })).body.status, 'sent');
  const file = path.join(t.dir, 'a.txt');
  fs.writeFileSync(file, 'x');
  assert.equal((await send({ file })).body.status, 'pending');
});

test('the approved file is the file that is sent, and the copy is removed', async () => {
  const file = path.join(t.dir, 'a.txt');
  fs.writeFileSync(file, 'original');
  const { body } = await send({ file });
  fs.writeFileSync(file, 'swapped');
  await approve(body.id);
  assert.equal(t.wa.sent[0].fileBody, 'original');
  assert.equal(fs.existsSync(path.join(t.dir, 'outbox-files', body.id)), false);
});

test('hourly limit keeps the message waiting', async () => {
  updateConfig((c) => { c.hourlyLimit = 1; });
  const [a, b] = [(await send({ text: '1' })).body, (await send({ text: '2' })).body];
  assert.equal((await approve(a.id)).status, 200);
  assert.equal((await approve(b.id)).status, 429);
  assert.equal(t.outbox.get(b.id).status, 'pending');
});

test('disconnected keeps the message waiting; a failed send is never retried', async () => {
  const { body } = await send({ text: 'hi' });
  t.wa.state = { state: 'disconnected', mode: 'separate' };
  assert.equal((await approve(body.id)).status, 503);
  t.wa.state = { state: 'ready', mode: 'separate' };
  t.wa.fail = true;
  assert.equal((await approve(body.id)).body.status, 'failed');
  t.wa.fail = false;
  assert.equal((await approve(body.id)).status, 409);
});

test('a crash during sending is reported, not resent', async () => {
  const { body } = await send({ text: 'hi' });
  const file = path.join(t.dir, 'outbox.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved[0].status = 'sending';
  fs.writeFileSync(file, JSON.stringify(saved));
  assert.equal(new Outbox(t.wa).get(body.id).status, 'failed');
});

test('a waiting send opens the approval window unless the client asks itself', async () => {
  await send({ text: 'hi' });
  assert.equal(t.shown.count, 1);
  await send({ text: 'hi', prompt: false });
  assert.equal(t.shown.count, 1);
});

test('audit log leaves out message text', async () => {
  await approve((await send({ text: 'private words' })).body.id);
  const log = fs.readFileSync(path.join(t.dir, 'audit.jsonl'), 'utf8');
  assert.match(log, /"sent"/);
  assert.doesNotMatch(log, /private words/);
});

test('recipients: numbers and ids pass, names and broadcasts do not', () => {
  assert.equal(normalizeRecipient('+1 (555) 123-4567'), ALICE);
  assert.equal(normalizeRecipient('120363@g.us'), '120363@g.us');
  for (const bad of ['Alice', 'status@broadcast', '1@newsletter', '0555123456']) assert.throws(() => normalizeRecipient(bad));
});

test('bad requests get a 400, unknown numbers a 404', async () => {
  assert.equal((await send({})).status, 400);
  assert.equal((await send({ text: 'x', extra: 1 })).status, 400);
  assert.equal((await t.call('GET', '/v1/chats?limit=0')).status, 400);
  assert.equal((await send({ to: '9991234567', text: 'x' })).status, 404);
});

test('text that hides content is made visible for review', () => {
  assert.equal(visible('a\u001b[2Kb\u202ec\nd'), 'a\uFFFD[2Kb\uFFFDc\nd');
});

test('webhook is signed', async () => {
  const got = new Promise<{ body: string; sig: string }>((resolve) => {
    const s = http.createServer(async (req, res) => {
      let body = ''; for await (const c of req) body += c;
      res.end(); s.close(); resolve({ body, sig: String(req.headers['x-localwaapi-signature']) });
    }).listen(0, '127.0.0.1', () => {
      updateConfig((c) => { c.webhook = { url: `http://127.0.0.1:${(s.address() as any).port}`, secret: 'k' }; });
      t.wa.receive('hello');
    });
  });
  const { body, sig } = await got;
  assert.equal(JSON.parse(body).message.text, 'hello');
  assert.equal(sig, 'sha256=' + createHmac('sha256', 'k').update(body).digest('hex'));
});
