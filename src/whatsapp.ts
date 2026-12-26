import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import wweb from 'whatsapp-web.js';
import { useMainFrameBridge } from './bridge.js';
import { inHome, type Mode } from './config.js';
import { HttpError, type Backend, type Chat, type Contact, type Msg, type Outgoing, type Recipient, type Status } from './types.js';

const { Client, MessageMedia } = wweb;
const STARTUP_LIMIT = 25_000;
const URL_WA = 'https://web.whatsapp.com/';

/** Chrome writes this file while "Allow remote debugging" is switched on. */
function debuggingEnabled(): boolean {
  const h = os.homedir();
  const dir =
    process.platform === 'darwin' ? path.join(h, 'Library/Application Support/Google/Chrome')
    : process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || path.join(h, 'AppData/Local'), 'Google/Chrome/User Data')
    : path.join(process.env.CHROME_CONFIG_HOME || process.env.XDG_CONFIG_HOME || path.join(h, '.config'), 'google-chrome');
  return fs.existsSync(path.join(dir, 'DevToolsActivePort'));
}

class SetupNeeded extends Error {}

/**
 * whatsapp-web.js normally opens its own tab and closes the whole browser on exit.
 * Neither is acceptable in someone's everyday Chrome, so start and stop are replaced here.
 */
class LocalClient extends (Client as any) {
  constructor(private mode: Mode) {
    super({ userAgent: false, webVersionCache: { type: 'none' }, qrMaxRetries: 0, authTimeoutMs: 90_000 });
  }

  async initialize() {
    const self = this as any;
    let browser: Browser;
    let page: Page | undefined;
    if (this.mode === 'attach') {
      if (!debuggingEnabled()) throw new SetupNeeded('Remote debugging is off in Chrome.');
      try {
        browser = await puppeteer.connect({
          channel: 'chrome',
          defaultViewport: null, // otherwise the user's window content gets resized
          // Never attach to unrelated tabs. about:blank is needed to open a new one.
          targetFilter: (t) => !['page', 'tab'].includes(t.type()) || t.url().startsWith(URL_WA) || t.url() === 'about:blank',
        });
      } catch (e) {
        throw new SetupNeeded(`Chrome did not accept the connection (${(e as Error).message}).`);
      }
      self.pupBrowser = browser;
      page = (await browser.pages()).find((p) => p.url().startsWith(URL_WA));
    } else {
      browser = await puppeteer.launch({
        channel: 'chrome', headless: false,
        pipe: true, // no debugging port that other programs could connect to
        defaultViewport: null, userDataDir: inHome('chrome-profile'),
        args: ['--window-size=1100,800', '--no-first-run'],
      });
      self.pupBrowser = browser;
      page = (await browser.pages())[0];
    }

    const existing = !!page?.url().startsWith(URL_WA);
    page ??= await browser.newPage();
    self.pupPage = page;
    await useMainFrameBridge(page, (name, e) => {
      console.error(`${name} failed: ${e.message}`);
      if (name === 'onAppStateHasSyncedEvent') self.emit('startup_failed');
    });
    browser.on('disconnected', () => self.emit('lost', 'Chrome closed or ended the connection.'));
    page.on('close', () => self.emit('lost', 'The WhatsApp tab was closed.'));

    if (!existing) await page.goto(URL_WA, { waitUntil: 'load', timeout: 0 });
    // Hooks left by an earlier connection are dead; only a reload clears them.
    else if (await page.evaluate(() => 'WWebJS' in window || 'onAppStateHasSyncedEvent' in window)) await page.reload({ waitUntil: 'load', timeout: 0 });

    self.emit('loaded');
    self._registerFramenavigatedHandler();
    try { await self.inject(); }
    catch (e) {
      console.error(`Startup: ${e instanceof Error ? e.message : e}`);
      self.emit('startup_failed');
    }
  }

  async destroy() {
    const self = this as any;
    self._injectAbort?.abort();
    self.removeAllListeners();
    const browser: Browser | null = self.pupBrowser;
    if (!browser?.connected) return;
    if (this.mode === 'attach') await browser.disconnect();
    else await browser.close();
  }
}

const iso = (t?: number) => (t ? new Date(t * 1000).toISOString() : null);

export function toMsg(raw: any): Msg {
  const sid = (x: any) => (typeof x === 'string' ? x : x?._serialized ?? x?.$1 ?? '');
  // Texts with a link preview also carry media keys, for the preview picture.
  const media = raw.type !== 'chat' && (!!raw.directPath || !!raw.mediaKey);
  return {
    id: sid(raw.id),
    chatId: sid(raw.id?.remote),
    from: sid(raw.author) || sid(raw.from),
    fromName: raw.notifyName || undefined,
    fromMe: !!raw.id?.fromMe,
    time: iso(raw.t) ?? '',
    type: raw.type === 'chat' ? 'text' : raw.type,
    // For media, body holds a thumbnail rather than text.
    text: String((media ? raw.caption : raw.body) || ''),
    hasMedia: media,
    filename: raw.filename || undefined,
  };
}

export class WhatsApp implements Backend {
  private client: any = null;
  private current: Status = { state: 'idle', mode: null };
  private listeners: ((m: Msg) => void)[] = [];

  status() { return this.current; }
  onMessage(fn: (m: Msg) => void) { this.listeners.push(fn); }

  async connect(mode: Mode) {
    if (this.current.state === 'connecting') return;
    if (this.current.mode === mode && ['ready', 'syncing', 'needs_login'].includes(this.current.state)) {
      if (this.current.state === 'needs_login') await this.window('normal');
      return;
    }
    this.current = { state: 'connecting', mode };
    await this.client?.destroy().catch(() => {});
    const client: any = (this.client = new LocalClient(mode));
    const set = (s: Omit<Status, 'mode'>) => { if (this.client === client) this.current = { mode, ...s }; };

    // WhatsApp Web sometimes reloads itself during startup, which breaks it. A fresh load recovers.
    let timer: NodeJS.Timeout | undefined;
    let retries = 0;
    const recover = () => {
      clearTimeout(timer);
      if (this.client !== client || !['connecting', 'syncing'].includes(this.current.state)) return;
      if (++retries > 3) return set({ state: 'disconnected', detail: 'WhatsApp Web did not finish loading. Try connecting again.' });
      console.error(`Startup did not finish. Reloading WhatsApp Web (attempt ${retries} of 3).`);
      timer = setTimeout(recover, STARTUP_LIMIT);
      client.pupPage.reload({ timeout: 0 }).catch((e: Error) => console.error(`Reload: ${e.message}`));
    };
    client.on('qr', () => {
      clearTimeout(timer);
      const first = this.current.state !== 'needs_login';
      set({ state: 'needs_login' }); // the person scans it in the window itself
      if (first) void this.window('normal');
    });
    const arm = () => { clearTimeout(timer); timer = setTimeout(recover, STARTUP_LIMIT); };
    client.on('loaded', arm);

    // Some people get a newer sign-in page at /login/, which the library does not know. Watch for it here.
    let newLogin = false;
    const watch = setInterval(async () => {
      if (this.client !== client || !client.pupBrowser?.connected && client.pupBrowser) return clearInterval(watch);
      if (!newLogin && this.current.state !== 'connecting') return;
      const onLogin: boolean | null = await client.pupPage?.evaluate(() => location.pathname.startsWith('/login') && !!document.querySelector('canvas')).catch(() => null) ?? null;
      const path: string = client.pupPage?.url() ?? '';
      if (onLogin && !newLogin && this.current.state === 'connecting') {
        newLogin = true;
        clearTimeout(timer);
        set({ state: 'needs_login' });
        void this.window('normal');
      } else if (newLogin && onLogin !== null && !path.startsWith(`${URL_WA}login`)) {
        newLogin = false; // signed in: the normal startup takes over, with its time limit
        if (this.current.state === 'needs_login') { set({ state: 'connecting' }); arm(); }
      }
    }, 1000);
    client.on('startup_failed', () => { clearTimeout(timer); timer = setTimeout(recover, 1500); });
    client.on('authenticated', () => {
      set({ state: 'syncing' });
      arm();
    });
    client.on('lost', () => clearTimeout(timer));
    client.on('ready', () => {
      clearTimeout(timer);
      retries = 0;
      set({
        state: 'ready',
        account: { name: client.info?.pushname ?? '', id: client.info?.wid?._serialized ?? client.info?.wid?.$1 ?? '' },
      });
      void this.window('minimized');
    });
    client.on('disconnected', (r: string) => set({ state: 'disconnected', detail: String(r) }));
    client.on('lost', (r: string) => set({ state: 'disconnected', detail: r }));
    client.on('message', (m: any) => {
      const msg = toMsg(m.rawData);
      if (!msg.chatId.endsWith('@broadcast')) this.listeners.forEach((f) => f(msg));
    });

    try {
      await client.initialize();
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      set({ state: e instanceof SetupNeeded ? 'needs_chrome_setup' : 'disconnected', detail });
      await client.destroy().catch(() => {});
    }
  }

  browser(): Browser | null { return this.client?.pupBrowser ?? null; }

  /** Show our own window for sign-in and tuck it away afterwards. The user's everyday Chrome is left alone. */
  private async window(windowState: 'normal' | 'minimized') {
    const page: Page | undefined = this.client?.pupPage;
    if (this.current.mode !== 'separate' || !page) return;
    try {
      await page.browser().setWindowBounds(await page.windowId(), { windowState });
      if (windowState === 'normal') await page.bringToFront();
    } catch (e) { console.error(`Window: ${(e as Error).message}`); }
  }

  async close() { await this.client?.destroy().catch(() => {}); }

  private get page(): Page {
    if (this.current.state !== 'ready') throw new HttpError(503, `WhatsApp is not ready (${this.current.state}). Use the connect_whatsapp tool, or run: localwa connect`);
    return this.client.pupPage;
  }

  chats(o: { query?: string; unread?: boolean; limit: number }): Promise<Chat[]> {
    return this.page.evaluate((o) => {
      const { Chat } = (window as any).require('WAWebCollections');
      const q = o.query?.toLowerCase();
      return Chat.getModelsArray()
        .map((c: any) => ({
          id: c.id._serialized ?? c.id.$1,
          name: c.formattedTitle || c.name || '',
          isGroup: !!c.groupMetadata || String(c.id._serialized ?? c.id.$1).endsWith('@g.us'),
          unread: Math.max(0, c.unreadCount || 0),
          t: c.t || 0,
        }))
        .filter((c: any) => /@(c\.us|g\.us|lid)$/.test(c.id) && (!q || c.name.toLowerCase().includes(q)) && (!o.unread || c.unread > 0))
        .sort((a: any, b: any) => b.t - a.t)
        .slice(0, o.limit)
        .map(({ t, ...c }: any) => ({ ...c, lastActivity: t ? new Date(t * 1000).toISOString() : null }));
    }, o);
  }

  async messages(chatId: string, limit: number): Promise<Msg[]> {
    const raw = await this.page.evaluate(async (id, limit) => {
      const w = window as any;
      // Look up only: reading must never create a chat.
      const chat = w.require('WAWebCollections').Chat.get(w.require('WAWebWidFactory').createWid(id));
      if (!chat) return null;
      const system = ['gp2', 'message_history_notice', 'e2e_notification', 'notification', 'notification_template', 'protocol'];
      const keep = (m: any) => !m.isNotification && !system.includes(m.type);
      let msgs = chat.msgs.getModelsArray().filter(keep);
      while (msgs.length < limit) {
        const more = await w.require('WAWebChatLoadMessages').loadEarlierMsgs({ chat });
        if (!more?.length) break;
        msgs = [...more.filter(keep), ...msgs];
      }
      return msgs.sort((a: any, b: any) => a.t - b.t).slice(-limit).map((m: any) => w.WWebJS.getMessageModel(m));
    }, chatId, limit);
    if (!raw) throw new HttpError(404, 'No chat with that id. Use the ids returned by the chat list.');
    return raw.map(toMsg);
  }

  async search(q: string, chatId: string | undefined, limit: number): Promise<Msg[]> {
    const page = this.page;
    const raw = await page.evaluate(async (q, limit, remote) => {
      const w = window as any;
      const { messages } = await w.require('WAWebCollections').Msg.search(q, 1, limit, remote);
      return messages.map((m: any) => w.WWebJS.getMessageModel(m));
    }, q, limit, chatId);
    return raw.map(toMsg);
  }

  contacts(query: string, limit: number): Promise<Contact[]> {
    return this.page.evaluate((query, limit) => {
      const { Contact } = (window as any).require('WAWebCollections');
      const sid = (x: any) => (x ? String(x._serialized ?? x.$1 ?? x) : '');
      const q = query.toLowerCase();
      const digits = /^[\d\s()+-]+$/.test(query) ? query.replace(/\D/g, '') : '';
      const seen = new Set<string>();
      const out: { id: string; name: string; number?: string }[] = [];
      for (const c of Contact.getModelsArray()) {
        const id = sid(c.id);
        if (!/@(c\.us|lid)$/.test(id)) continue;
        const pn = id.endsWith('@c.us') ? id : sid(c.phoneNumber);
        const name = c.name || c.verifiedName || c.pushname || '';
        const number = pn ? pn.split('@')[0] : undefined;
        if (!name.toLowerCase().includes(q) && !(digits && number?.includes(digits))) continue;
        const key = pn || id;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ id: key, name, number });
        if (out.length >= limit) break;
      }
      return out;
    }, query, limit);
  }

  async media(messageId: string) {
    void this.page;
    const message = await this.client.getMessageById(messageId);
    if (!message) throw new HttpError(404, 'No message with that id.');
    const m = await message.downloadMedia();
    if (!m) return null;
    return { data: Buffer.from(m.data, 'base64'), mimetype: m.mimetype || 'application/octet-stream', filename: m.filename || '' };
  }

  resolve(to: string): Promise<Recipient | null> {
    return this.page.evaluate(async (to) => {
      const w = window as any;
      const { Chat, Contact } = w.require('WAWebCollections');
      const sid = (x: any) => x._serialized ?? x.$1;
      let wid = w.require('WAWebWidFactory').createWid(to);
      let chat = Chat.get(wid);
      if (!chat && to.endsWith('@c.us')) {
        const found = await w.require('WAWebQueryExistsJob').queryWidExists(wid);
        if (!found?.wid) return null;
        wid = found.wid;
        chat = Chat.get(wid);
      }
      if (!chat && to.endsWith('@g.us')) return null;
      const contact = Contact.get(wid);
      const id = sid(chat?.id ?? wid);
      // A @lid id is internal to WhatsApp and is not a phone number.
      const phone = to.endsWith('@c.us') ? to : id.endsWith('@lid') ? w.require('WAWebApiContact').getPhoneNumber(chat?.id ?? wid) : id.endsWith('@c.us') ? id : null;
      return {
        id, isGroup: id.endsWith('@g.us'), hasChat: !!chat,
        number: phone ? String(typeof phone === 'string' ? phone : sid(phone)).split('@')[0] : undefined,
        name: chat?.formattedTitle || contact?.name || contact?.pushname || '',
      };
    }, to);
  }

  async send(chatId: string, m: Outgoing) {
    void this.page;
    const opts = { sendSeen: false, waitUntilMsgSent: true, quotedMessageId: m.quotedId, ignoreQuoteErrors: false };
    const sent = m.file
      ? await this.client.sendMessage(chatId, MessageMedia.fromFilePath(m.file), { ...opts, caption: m.text || undefined })
      : await this.client.sendMessage(chatId, m.text, opts);
    const messageId = sent?.id?._serialized;
    if (!messageId) throw new Error('WhatsApp did not confirm the message.');
    return { messageId };
  }
}
