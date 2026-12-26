import type { Page } from 'puppeteer-core';

/**
 * Replaces page.exposeFunction for this page. Puppeteer's version updates every embedded frame, and throws if
 * one closes meanwhile. WhatsApp Web opens and closes frames while loading, so startup failed at random.
 * This version touches the main frame only. Calls from the page do not wait for a result.
 */
export async function useMainFrameBridge(page: Page, onError: (name: string, e: Error) => void) {
  const handlers = new Map<string, Function>();
  const session = await page.createCDPSession();
  session.on('Runtime.bindingCalled', ({ name, payload }) => {
    if (name !== '__localwa') return;
    const call = JSON.parse(payload) as { name: string; args: unknown[] };
    Promise.resolve().then(() => handlers.get(call.name)?.(...call.args)).catch((e) => onError(call.name, e instanceof Error ? e : new Error(String(e))));
  });
  await session.send('Runtime.enable');
  await session.send('Page.enable'); // without this, hooks do not come back after a reload
  await session.send('Runtime.addBinding', { name: '__localwa' });

  page.exposeFunction = async (name, fn) => {
    handlers.set(name, typeof fn === 'function' ? fn : fn.default);
    const n = JSON.stringify(name);
    const source = `if (window === top) window[${n}] = async (...args) => { __localwa(JSON.stringify({ name: ${n}, args })); };`;
    await session.send('Page.addScriptToEvaluateOnNewDocument', { source });
    await page.evaluate(source);
  };
}
