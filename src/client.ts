import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { home, inHome, loadConfig } from './config.js';
import { proof } from './server.js';

let inProcess: (() => Promise<void>) | undefined;
/** Stops the service if this process is hosting it. */
export const stopHosted = async () => { await inProcess?.(); };

/** True only if our own service answers, so tokens are never sent to another program on the port. */
export async function running(): Promise<boolean> {
  const { port, agentToken } = loadConfig();
  const nonce = randomBytes(16).toString('hex');
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health?nonce=${nonce}`, { signal: AbortSignal.timeout(2000) });
    return ((await r.json()) as { proof?: string }).proof === proof(agentToken, nonce);
  } catch { return false; }
}

let starting: Promise<void> | undefined;
/** Agents often call several tools at once, so concurrent callers share one start. */
export const ensureRunning = () => (starting ??= start().finally(() => { starting = undefined; }));

async function start() {
  if (await running()) return;
  // Claude Desktop runs extensions with its own built-in Node, which cannot start a separate background process.
  if (process.env.LOCALWA_IN_PROCESS) {
    const { startService } = await import('./service.js');
    try { inProcess = await startService(() => { inProcess = undefined; }); }
    catch (e) { if (!(await running())) throw new Error(`Port ${loadConfig().port} is in use by another program (${(e as Error).message}).`); }
    return;
  }
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  const log = fs.openSync(inHome('service.log'), 'a', 0o600);
  spawn(process.execPath, [__filename, 'serve'], { detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
  fs.closeSync(log);
  for (let n = 0; n < 50; n++) {
    await new Promise((r) => setTimeout(r, 200));
    if (await running()) return;
  }
  throw new Error(`The service did not start. Port ${loadConfig().port} may be in use. See ${inHome('service.log')}`);
}

export async function raw(method: string, path: string, body?: unknown, as: 'agent' | 'admin' = 'agent'): Promise<Response> {
  const c = loadConfig();
  const r = await fetch(`http://127.0.0.1:${c.port}/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${as === 'admin' ? c.adminToken : c.agentToken}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok && r.status !== 502) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
  return r;
}

export const api = async <T = any>(...args: Parameters<typeof raw>): Promise<T> => (await raw(...args)).json() as Promise<T>;
