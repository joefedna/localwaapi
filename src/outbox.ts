import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inHome, loadConfig, writePrivate } from './config.js';
import { HttpError, type Backend, type Recipient } from './types.js';

export interface Item {
  id: string;
  status: 'pending' | 'sending' | 'sent' | 'rejected' | 'expired' | 'failed';
  to: Recipient;
  text: string;
  file?: { name: string; bytes: number; source: string };
  quotedId?: string;
  createdAt: number;
  sentAt?: number;
  messageId?: string;
  error?: string;
}

const DAY = 86_400_000;
const MAX_PENDING = 50;
const MAX_FILE = 64 * 1024 * 1024;
const MAYBE_SENT = 'It may have been sent. Check the chat before trying again.';

/** Every outgoing message passes through here. An item is sent at most once. */
export class Outbox {
  onChange: () => void = () => {};
  private items: Item[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private wa: Backend, private gapMs = 2000) {
    const file = inHome('outbox.json');
    if (fs.existsSync(file)) this.items = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const i of this.items) {
      if (i.status === 'sending') Object.assign(i, { status: 'failed', error: `The service stopped during sending. ${MAYBE_SENT}` });
    }
    this.save();
  }

  private save() {
    const now = Date.now();
    for (const i of this.items) if (i.status === 'pending' && now - i.createdAt > DAY) this.finish(i, 'expired');
    this.items = this.items.filter((i) => i.status === 'pending' || i.status === 'sending' || now - i.createdAt < 7 * DAY);
    writePrivate(inHome('outbox.json'), JSON.stringify(this.items));
  }

  /** Message text is dropped once an item is finished; the chat itself is the record. */
  private finish(i: Item, status: Item['status']) {
    i.status = status;
    i.text = '';
    fs.rmSync(this.dir(i), { recursive: true, force: true });
    this.audit(i);
    this.onChange();
  }

  private dir = (i: Item) => inHome('outbox-files', i.id);
  private filePath = (i: Item) => path.join(this.dir(i), i.file!.name);

  private audit(i: Item) {
    const line = { time: new Date().toISOString(), event: i.status, id: i.id, to: i.to.id, file: i.file?.name, messageId: i.messageId, error: i.error };
    fs.appendFileSync(inHome('audit.jsonl'), JSON.stringify(line) + '\n', { mode: 0o600 });
  }

  pending() { this.save(); return this.items.filter((i) => i.status === 'pending'); }

  get(id: string): Item {
    this.save();
    const i = this.items.find((x) => x.id === id);
    if (!i) throw new HttpError(404, 'No outgoing message with that id.');
    return i;
  }

  async request(o: { to: string; text?: string; file?: string; quotedId?: string }): Promise<Item> {
    const text = o.text ?? '';
    if (!text.trim() && !o.file) throw new HttpError(400, 'Give text, a file, or both.');
    if (this.pending().length >= MAX_PENDING) throw new HttpError(429, 'Too many messages are waiting for approval.');
    const to = await this.wa.resolve(normalizeRecipient(o.to));
    if (!to) throw new HttpError(404, 'That number is not on WhatsApp, or the chat does not exist.');

    const item: Item = { id: randomBytes(6).toString('hex'), status: 'pending', to, text, quotedId: o.quotedId, createdAt: Date.now() };
    if (o.file) {
      // Copy now, so what is approved is exactly what gets sent.
      if (!path.isAbsolute(o.file)) throw new HttpError(400, 'file must be an absolute path.');
      let stat: fs.Stats;
      try { stat = fs.statSync(o.file); } catch { throw new HttpError(400, 'That file cannot be read.'); }
      if (!stat.isFile()) throw new HttpError(400, 'file must be a regular file.');
      if (stat.size > MAX_FILE) throw new HttpError(413, 'Files are limited to 64 MB.');
      item.file = { name: path.basename(o.file), bytes: stat.size, source: fs.realpathSync(o.file) };
      fs.mkdirSync(this.dir(item), { recursive: true, mode: 0o700 });
      try { fs.copyFileSync(o.file, this.filePath(item)); } catch { fs.rmSync(this.dir(item), { recursive: true, force: true }); throw new HttpError(400, 'That file cannot be read.'); }
    }
    this.items.push(item);
    this.audit(item);
    this.save();
    this.onChange();

    // Files always need approval: skipping it must not become a way to copy files off the computer.
    const config = loadConfig();
    if (!item.file && (config.autoSend === true || config.allow.some((a) => a.id === to.id))) return this.approve(item.id);
    return item;
  }

  reject(id: string): Item {
    const i = this.get(id);
    if (i.status !== 'pending') throw new HttpError(409, `This message is already ${i.status}.`);
    this.finish(i, 'rejected');
    this.save();
    return i;
  }

  approve(id: string): Promise<Item> {
    const run = this.queue.then(() => this.sendNow(id));
    this.queue = run.catch(() => {});
    return run;
  }

  private async sendNow(id: string): Promise<Item> {
    const i = this.get(id);
    if (i.status !== 'pending') throw new HttpError(409, `This message is already ${i.status}.`);
    const now = Date.now();
    const recent = this.items.filter((x) => x.sentAt && now - x.sentAt < 3_600_000);
    const limit = loadConfig().hourlyLimit;
    if (recent.length >= limit) throw new HttpError(429, `Hourly limit of ${limit} messages reached. This message is still waiting.`);
    const wait = Math.max(0, ...recent.map((x) => x.sentAt! + this.gapMs - now));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    if (i.status !== 'pending') throw new HttpError(409, `This message is already ${i.status}.`); // rejected during the wait
    const s = this.wa.status().state;
    if (s !== 'ready') throw new HttpError(503, `WhatsApp is not ready (${s}). This message is still waiting.`);

    i.status = 'sending';
    i.sentAt = Date.now(); // counts toward the limit even if the outcome is unclear
    this.save();
    try {
      i.messageId = (await this.wa.send(i.to.id, { text: i.text, file: i.file && this.filePath(i), quotedId: i.quotedId })).messageId;
      this.finish(i, 'sent');
    } catch (e) {
      i.error = `${e instanceof Error ? e.message : e} ${MAYBE_SENT}`;
      this.finish(i, 'failed');
    }
    this.save();
    return i;
  }
}

/** Accepts a chat id or an international phone number. Names are refused: they are ambiguous. */
export function normalizeRecipient(to: string): string {
  const t = to.trim();
  if (/^[\d-]+@(c\.us|g\.us|lid)$/.test(t)) return t;
  const digits = t.replace(/[\s()+.-]/g, '');
  if (/^[1-9]\d{6,14}$/.test(digits)) return `${digits}@c.us`;
  throw new HttpError(400, 'Use a chat id, or a phone number with country code. Look names up first.');
}
