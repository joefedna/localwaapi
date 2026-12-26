// Clicks the real approval window in a real, hidden Chrome.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { ApprovalWindow } from '../src/approval.js';
import { ALICE, start } from './helpers.js';

let browser: Browser;
before(async () => { browser = await puppeteer.launch({ channel: 'chrome', headless: true, args: process.env.CI ? ['--no-sandbox'] : [] }); });
after(() => browser.close());

const until = async (ok: () => unknown) => {
  for (let i = 0; i < 100; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 50)); }
  assert.fail('timed out');
};

test('approval window: shows text safely, sends, rejects, reports problems, closes', async () => {
  const t = await start();
  try {
    const w = new ApprovalWindow(() => browser, t.outbox);
    const text = '<img src=x onerror="window.hacked=1"> hello';
    const a = await t.outbox.request({ to: ALICE, text });
    await w.show();
    const page = (await browser.pages()).at(-1)! as Page;
    assert.match(await page.$eval('pre', (e) => e.textContent!), /Alice \(\+15551234567\)[\s\S]*<img src=x onerror="window.hacked=1"> hello/);
    assert.equal(await page.evaluate(() => 'hacked' in window || !!document.querySelector('img')), false);
    assert.equal(await page.$eval('button.go', (b) => b.disabled), true, 'Send is briefly disabled');

    const b = await t.outbox.request({ to: ALICE, text: 'second' });
    await until(async () => (await page.$$('section')).length === 2);
    await until(() => page.evaluate(() => [...document.querySelectorAll('button')].every((x) => !x.disabled)));

    // A scripted click is not a person.
    await page.$eval('button.go', (x) => (x as HTMLButtonElement).click());
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(t.wa.sent.length, 0);

    t.wa.state = { state: 'disconnected', mode: 'separate' };
    await page.click(`[data-id="${a.id}"] button.go`);
    await until(() => page.$eval('.error', (e) => /not ready/.test(e.textContent!)));
    t.wa.state = { state: 'ready', mode: 'separate' };

    await page.click(`[data-id="${a.id}"] button.go`);
    await until(async () => (await page.$$('section')).length === 1);
    assert.deepEqual(t.wa.sent.map((s) => s.text), [text]);
    await page.click(`[data-id="${b.id}"] button:not(.go)`);
    await until(() => page.isClosed());
    assert.equal(t.outbox.get(b.id).status, 'rejected');
    assert.equal(t.wa.sent.length, 1);

    // Closing the window leaves the message waiting, and the next request reopens it.
    const c = await t.outbox.request({ to: ALICE, text: 'third' });
    await w.show();
    await (await browser.pages()).at(-1)!.close();
    assert.equal(t.outbox.get(c.id).status, 'pending');
    await w.show();
    assert.equal(await (await browser.pages()).at(-1)!.$$eval('section', (s) => s.length), 1);
  } finally { t.stop(); }
});
