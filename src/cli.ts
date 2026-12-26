#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { api, ensureRunning, running } from './client.js';
import { inHome, loadConfig, updateConfig, type Mode } from './config.js';
import { describe, visible } from './describe.js';
import { serveMcp } from './mcp.js';
import { normalizeRecipient, type Item } from './outbox.js';
import type { Status } from './types.js';
import pkg from '../package.json' with { type: 'json' };

const HELP = `localwa ${pkg.version} - local WhatsApp API and MCP server

  localwa connect            Open WhatsApp and sign in (start here)
  localwa approve            Review waiting messages here instead of in the window
  localwa status             Show the connection
  localwa stop               Stop the service

  localwa allow [<to>]       Let texts to a chat id or number skip approval; no <to> lists them
  localwa disallow <to>      Require approval again
  localwa autosend [on|off]  Send every text without asking, or ask again; no value shows the setting
  localwa webhook <url|off>  Post incoming messages to a URL
  localwa token              Print the API address and token
  localwa logs               Show the service log
  localwa mcp                Run the MCP server (your agent starts this)
`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tty = () => !!process.stdin.isTTY && !!process.stdout.isTTY;

async function ask(question: string) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim().toLowerCase(); } finally { rl.close(); }
}

async function connect(flags: { attach?: boolean; separate?: boolean }) {
  if (flags.attach && flags.separate) throw new Error('Choose --attach or --separate, not both.');
  const saved = loadConfig().mode;
  const mode: Mode = flags.attach ? 'attach' : flags.separate ? 'separate' : saved ?? 'separate';
  if (!saved) console.log('This is unofficial. WhatsApp can restrict or ban numbers that use automation.\nAvoid bulk messages and messages to people who do not know you.\n');
  updateConfig((c) => { c.mode = mode; });
  await ensureRunning();
  await api('POST', '/connect', { mode }, 'admin');

  let last = '';
  for (const end = Date.now() + 10 * 60_000; Date.now() < end; await sleep(1000)) {
    const s = await api<Status>('GET', '/status', undefined, 'admin');
    const key = s.state;
    const changed = key !== last;
    if (s.state === 'needs_chrome_setup') {
      if (changed) console.log(`\n${s.detail}\nIn Chrome:\n  1. Open chrome://inspect/#remote-debugging\n  2. Tick "Allow remote debugging for this browser instance"\n  3. Click Allow when Chrome asks\nTurn it off again whenever you stop using attach mode. Waiting...`);
      last = key;
      await sleep(2000);
      await api('POST', '/connect', { mode }, 'admin');
      await sleep(500);
      continue;
    }
    if (s.state === 'connecting') { if (!last) { console.log(mode === 'attach' ? 'Connecting. Click Allow if Chrome asks.' : 'Opening Chrome...'); last = key; } continue; }
    if (changed) {
      last = key;
      if (s.state === 'needs_login') console.log('\nScan the QR code in the Chrome window.\nOn your phone: WhatsApp > Settings > Linked devices > Link a device.');
      if (s.state === 'syncing') console.log('Signed in. Loading chats...');
      if (s.state === 'disconnected') throw new Error(`Could not connect: ${s.detail ?? 'unknown reason'}`);
      if (s.state === 'ready') {
        // npx runs from a temporary folder, so only then is the package name the lasting address.
        const self = __filename.includes('_npx') ? `npx -y ${pkg.name} mcp` : `"${process.execPath}" "${__filename}" mcp`;
        console.log(`Connected${s.account?.name ? ` as ${visible(s.account.name)}` : ''}.\n\nTo use it in an AI app, add a local MCP server with this command:\n  ${self}\n\nSteps for each app: https://github.com/joefedna/localwaapi#set-up`);
        return;
      }
    }
  }
  throw new Error('Timed out. Run localwa connect again.');
}

async function approve() {
  // A person has to be at the keyboard; this must not be scriptable by an agent.
  if (!tty()) throw new Error('Run localwa approve in a terminal.');
  await ensureRunning();
  const items = await api<Item[]>('GET', '/outbox');
  if (!items.length) return console.log('Nothing is waiting.');
  for (const [n, i] of items.entries()) {
    console.log(`\n--- ${n + 1} of ${items.length} ---\n${describe(i)}\n`);
    const a = await ask('Send? [y]es, [n]o, [l]ater: ');
    if (a === 'y' || a === 'yes') {
      const r = await api<Item>('POST', `/outbox/${i.id}/approve`, {}, 'admin');
      console.log(r.status === 'sent' ? 'Sent.' : `Failed: ${r.error}`);
    } else if (a === 'n' || a === 'no') { await api('POST', `/outbox/${i.id}/reject`, {}, 'admin'); console.log('Not sent.'); }
    else console.log('Left waiting.');
  }
}

async function allow(to?: string) {
  if (!to) {
    const list = loadConfig().allow;
    return console.log(list.length ? list.map((a) => `${a.id}  ${visible(a.name)}`).join('\n') : 'Every message needs approval.');
  }
  if (!tty()) throw new Error('Run localwa allow in a terminal.');
  await ensureRunning();
  const r = await api('POST', '/resolve', { to: normalizeRecipient(to) }, 'admin');
  if ((await ask(`Let agents text ${visible(r.name) || 'this contact'} (${r.isGroup ? 'group' : r.number ? `+${r.number}` : r.id}) without asking you? [y/N]: `)) !== 'y') return console.log('Nothing changed.');
  updateConfig((c) => { c.allow = [...c.allow.filter((a) => a.id !== r.id), { id: r.id, name: r.name }]; });
  console.log('Allowed. Files still need approval.');
}

async function autosend(value?: string) {
  if (!value) return console.log(loadConfig().autoSend === true ? 'On. Texts are sent without asking. Files still need approval.' : 'Off. Every message needs approval, except texts to chats you allowed.');
  if (value === 'off') { updateConfig((c) => { c.autoSend = false; }); return console.log('Off. Approval is required again.'); }
  if (value !== 'on') throw new Error('Use: localwa autosend on, or localwa autosend off');
  if (!tty()) throw new Error('Run localwa autosend on in a terminal.');
  if ((await ask('Let agents send text messages to anyone from your number without asking you? [y/N]: ')) !== 'y') return console.log('Nothing changed.');
  updateConfig((c) => { c.autoSend = true; });
  console.log('On. Files still need approval. Turn it off with: localwa autosend off');
}

async function serve() {
  const { startService } = await import('./service.js');
  process.on('unhandledRejection', (e) => console.error('Unhandled:', e instanceof Error ? e.message : e));
  const stop = await startService(() => process.exit(0));
  process.on('SIGINT', stop).on('SIGTERM', stop);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { attach: { type: 'boolean' }, separate: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } },
  });
  const [command, arg] = positionals;
  if (values.version) return console.log(pkg.version);
  if (values.help || !command) return console.log(HELP);
  switch (command) {
    case 'connect': return connect(values);
    case 'approve': return approve();
    case 'allow': return allow(arg);
    case 'autosend': return autosend(arg);
    case 'mcp': return serveMcp(pkg.version);
    case 'serve': return serve();
    case 'status': {
      if (!(await running())) return console.log('Not running. Start it with: localwa connect');
      const s = await api('GET', '/status');
      return console.log(`${s.state}${s.account?.name ? ` (${visible(s.account.name)})` : ''}${s.detail ? ` - ${s.detail}` : ''}\n${s.pendingApprovals} waiting for approval`);
    }
    case 'stop':
      if (!(await running())) return console.log('Not running.');
      await api('POST', '/stop', {}, 'admin');
      return console.log('Stopped.');
    case 'disallow': {
      if (!arg) throw new Error('Give the chat id shown by: localwa allow');
      const id = normalizeRecipient(arg);
      const before = loadConfig().allow.length;
      const after = updateConfig((c) => { c.allow = c.allow.filter((a) => a.id !== id); }).allow.length;
      if (before === after) throw new Error('That chat is not on the list. Use an id shown by: localwa allow');
      return console.log('Approval is required again.');
    }
    case 'webhook': {
      if (!arg) return console.log(loadConfig().webhook?.url ?? 'No webhook.');
      if (arg === 'off') { updateConfig((c) => { c.webhook = null; }); return console.log('Webhook removed.'); }
      if (!/^https?:$/.test(new URL(arg).protocol)) throw new Error('Use an http or https URL.');
      const secret = randomBytes(32).toString('hex');
      updateConfig((c) => { c.webhook = { url: arg, secret }; });
      return console.log(`Every incoming message will be posted to ${arg}\nSigning secret: ${secret}`);
    }
    case 'token': {
      const c = loadConfig();
      return console.log(`URL    http://127.0.0.1:${c.port}/v1\nToken  ${c.agentToken}`);
    }
    case 'logs': return console.log(fs.existsSync(inHome('service.log')) ? visible(fs.readFileSync(inHome('service.log'), 'utf8').split('\n').slice(-100).join('\n')) : 'No log yet.');
    default: throw new Error(`Unknown command "${command}". Run: localwa --help`);
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
