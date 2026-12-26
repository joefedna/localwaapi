// Runs the built bundle the way an agent does. Needs `npm run build` first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { ALICE, start } from './helpers.js';

async function agent(dir: string, decision?: string) {
  const client = new Client({ name: 'test', version: '1' }, { capabilities: decision ? { elicitation: {} } : {} });
  const prompts: string[] = [];
  if (decision) client.setRequestHandler(ElicitRequestSchema, async (r) => { prompts.push(r.params.message); return { action: 'accept', content: { decision } }; });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['dist/cli.cjs', 'mcp'], env: { ...(process.env as Record<string, string>), LOCALWA_HOME: dir } }));
  const call = async (name: string, args = {}) => JSON.parse(((await client.callTool({ name, arguments: args })).content as any)[0].text);
  return { client, call, prompts };
}

test('MCP: read, approve in the client, decline, and fall back to the window', async () => {
  const t = await start();
  const agents = await Promise.all([agent(t.dir, 'send'), agent(t.dir, 'do not send'), agent(t.dir)]);
  try {
    const [yes, no, plain] = agents;
    assert.equal((await yes.client.listTools()).tools.length, 9);
    assert.equal((await yes.call('list_chats'))[0].name, 'Alice');

    assert.equal((await yes.call('send_message', { to: ALICE, text: 'hello there' })).status, 'sent');
    assert.match(yes.prompts[0], /Alice \(\+15551234567\)[\s\S]*hello there/);
    assert.equal((await no.call('send_message', { to: ALICE, text: 'x' })).status, 'rejected');
    assert.equal(t.wa.sent.length, 1);
    assert.equal(t.shown.count, 0);

    // Without prompt support, the approval window opens and the tool waits for the answer.
    const result = plain.call('send_message', { to: ALICE, text: 'y' });
    while (!t.outbox.pending().length) await new Promise((r) => setTimeout(r, 20));
    assert.equal(t.shown.count, 1);
    await t.outbox.approve(t.outbox.pending()[0].id);
    const sent = await result;
    assert.equal(sent.status, 'sent');
    assert.equal((await plain.call('get_send_status', { id: sent.id })).status, 'sent');

    const media = await plain.call('download_media', { messageId: 'm1' });
    assert.equal(path.dirname(media.path), path.join(t.dir, 'downloads'));
    assert.equal(fs.readFileSync(media.path, 'utf8'), 'img');

    const login = await plain.call('connect_whatsapp');
    assert.equal(login.state, 'needs_login');
    assert.match(login.next, /QR code/);
  } finally {
    await Promise.all(agents.map((a) => a.client.close()));
    t.stop();
  }
});
