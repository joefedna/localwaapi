import type { Browser, Page } from 'puppeteer-core';
import { describe } from './describe.js';
import type { Outbox } from './outbox.js';

const HTML = `<!doctype html><meta charset="utf-8"><title>Approve WhatsApp messages</title>
<style>
:root{color-scheme:light dark;--bg:#f4f5f4;--card:#fff;--ink:#17201b;--soft:#5a665f;--line:#d9dedb;--go:#2456c7}
@media(prefers-color-scheme:dark){:root{--bg:#141816;--card:#1e2421;--ink:#edf2ef;--soft:#a2aea7;--line:#36403a;--go:#3d6fe0}}
body{margin:0;padding:20px;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,sans-serif}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 16px;color:var(--soft)}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px;margin-bottom:12px}
pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;max-height:45vh;overflow:auto;margin:0 0 12px}
button{font:inherit;padding:8px 16px;border-radius:8px;border:1px solid var(--line);background:none;color:inherit;cursor:pointer;margin-right:8px}
button.go{background:var(--go);border-color:var(--go);color:#fff}button:disabled{opacity:.5;cursor:default}
.error{color:#c0392b;margin:10px 0 0}
</style><h1>Send these messages?</h1><p>Nothing is sent until you choose Send. Close this window to decide later.</p><main></main>`;

/**
 * A window in the service's own Chrome, driven directly over the browser connection.
 * There is no URL, so nothing else on the computer can load it or submit it.
 */
export class ApprovalWindow {
  private page: Page | null = null;
  private work: Promise<void> = Promise.resolve();

  constructor(private browser: () => Browser | null, private outbox: Outbox) {
    outbox.onChange = () => { if (this.page) this.queue(false); };
  }

  show() { return this.queue(true); }

  private queue(open: boolean) {
    this.work = this.work.then(() => this.render(open)).catch((e) => console.error(`Approval window: ${(e as Error).message}`));
    return this.work;
  }

  private async render(open: boolean) {
    const items = this.outbox.pending();
    if (this.page?.isClosed()) this.page = null;
    if (!items.length) {
      const page = this.page;
      this.page = null;
      await page?.close();
      return;
    }
    if (!this.page) {
      const browser = this.browser();
      if (!open || !browser?.connected) return;
      const page = await browser.newPage({ type: 'window', windowBounds: { width: 520, height: 560 } });
      await page.exposeFunction('decide', (id: string, send: boolean) => this.decide(id, send));
      await page.setContent(HTML);
      page.on('close', () => { if (this.page === page) this.page = null; });
      this.page = page;
    }
    // Text goes in through textContent, so message content can never become markup or script.
    await this.page.evaluate((items) => {
      const main = document.querySelector('main')!;
      const ids = new Set(items.map((i) => i.id));
      for (const el of [...main.children]) if (!ids.has((el as HTMLElement).dataset.id!)) el.remove();
      for (const i of items) {
        if (main.querySelector(`[data-id="${i.id}"]`)) continue;
        const card = document.createElement('section');
        card.dataset.id = i.id;
        const text = document.createElement('pre');
        text.textContent = i.text;
        const error = document.createElement('div');
        error.className = 'error';
        error.setAttribute('role', 'alert');
        const buttons = ([['Send', true], ["Don't send", false]] as const).map(([label, send]) => {
          const b = document.createElement('button');
          b.textContent = label;
          b.disabled = true;
          if (send) b.className = 'go';
          b.onclick = async (e) => {
            if (!e.isTrusted) return;
            buttons.forEach((x) => (x.disabled = true));
            const problem = await (window as any).decide(i.id, send);
            if (problem) { error.textContent = problem; buttons.forEach((x) => (x.disabled = false)); }
          };
          return b;
        });
        card.append(text, ...buttons, error);
        main.append(card);
        // A click already on its way when the window appears must not send anything.
        setTimeout(() => buttons.forEach((b) => (b.disabled = false)), 700);
      }
    }, items.map((i) => ({ id: i.id, text: describe(i) })));
    if (open) await this.page.bringToFront();
  }

  /** Returns a problem to show, or an empty string. */
  private async decide(id: string, send: boolean): Promise<string> {
    try {
      const i = send ? await this.outbox.approve(id) : this.outbox.reject(id);
      return i.status === 'failed' ? (i.error ?? 'Sending failed.') : '';
    } catch (e) { return (e as Error).message; }
  }
}
