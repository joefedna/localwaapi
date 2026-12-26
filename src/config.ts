import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Mode = 'attach' | 'separate';

export interface Config {
  port: number;
  mode: Mode | null;
  /** Read, and request sends. Given to agents and apps. */
  agentToken: string;
  /** Approve sends and control the service. Used only by the CLI and the approval prompt. */
  adminToken: string;
  /** Chat ids that text messages may be sent to without approval. */
  allow: { id: string; name: string }[];
  /** Send text messages to any chat without approval. Off unless the user turns it on. */
  autoSend: boolean;
  /** Most messages sent in any rolling hour. */
  hourlyLimit: number;
  webhook: { url: string; secret: string } | null;
}

export const home = () => process.env.LOCALWA_HOME || path.join(os.homedir(), '.localwaapi');
export const inHome = (...parts: string[]) => path.join(home(), ...parts);

export function writePrivate(file: string, data: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function loadConfig(): Config {
  const file = inHome('config.json');
  let saved: Partial<Config> = {};
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    // A damaged file must not silently become fresh tokens and an empty allowlist.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`Cannot read ${file}: ${(e as Error).message}`);
  }
  const config: Config = {
    port: 47821,
    mode: null,
    agentToken: randomBytes(32).toString('hex'),
    adminToken: randomBytes(32).toString('hex'),
    allow: [],
    autoSend: false,
    hourlyLimit: 30,
    webhook: null,
    ...saved,
  };
  if (!saved.agentToken || !saved.adminToken) saveConfig(config);
  return config;
}

export const saveConfig = (config: Config) => writePrivate(inHome('config.json'), JSON.stringify(config, null, 2));

export function updateConfig(change: (c: Config) => void): Config {
  const config = loadConfig();
  change(config);
  saveConfig(config);
  return config;
}
