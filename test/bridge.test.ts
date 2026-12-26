import assert from 'node:assert/strict';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';
import { useMainFrameBridge } from '../src/bridge.js';

test('page hooks work, survive a reload, and report errors', async () => {
  const browser = await puppeteer.launch({ channel: 'chrome', headless: true, args: process.env.CI ? ['--no-sandbox'] : [] });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    const got: unknown[] = [];
    await useMainFrameBridge(page, (name, e) => errors.push(`${name}: ${e.message}`));
    await page.goto('data:text/html,<p>hi');
    await page.exposeFunction('hook', (...a: unknown[]) => { got.push(a); });
    await page.exposeFunction('bad', async () => { throw new Error('boom'); });
    const call = () => page.evaluate(async () => { await (window as any).hook({ a: 1 }, 'é'); await (window as any).bad(); });
    await call();
    await page.reload();
    await call();
    for (let i = 0; i < 50 && errors.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(got, [[{ a: 1 }, 'é'], [{ a: 1 }, 'é']]);
    assert.deepEqual(errors, ['bad: boom', 'bad: boom']);
  } finally { await browser.close(); }
});
