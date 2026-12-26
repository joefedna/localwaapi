import http from 'node:http';
import { ApprovalWindow } from './approval.js';
import { loadConfig } from './config.js';
import { Outbox } from './outbox.js';
import { createHandler } from './server.js';
import { WhatsApp } from './whatsapp.js';

/** Starts the service in this process. Logs go to stderr, because stdout belongs to MCP. */
export async function startService(onStopped: () => void): Promise<() => Promise<void>> {
  const config = loadConfig();
  // Take the port first, so a second copy fails before touching Chrome or the outbox.
  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, '127.0.0.1', resolve);
  });
  const wa = new WhatsApp();
  const outbox = new Outbox(wa);
  const approvals = new ApprovalWindow(() => wa.browser(), outbox);
  let stopping: Promise<void> | undefined;
  const stop = () => (stopping ??= (async () => {
    server.close();
    // Closing Chrome properly keeps the sign-in intact, but never hang on it.
    await Promise.race([wa.close(), new Promise((r) => setTimeout(r, 5000))]);
    server.closeAllConnections();
    onStopped();
  })());
  server.on('request', createHandler(wa, outbox, () => approvals.show(), () => void stop()));
  console.error(`${new Date().toISOString()} listening on 127.0.0.1:${config.port}`);
  if (config.mode) void wa.connect(config.mode);
  return stop;
}
