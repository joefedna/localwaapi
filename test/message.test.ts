import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe } from '../src/describe.js';
import { toMsg } from '../src/whatsapp.js';

const base = { id: { _serialized: 'x', remote: '1@lid', fromMe: false }, from: '1@lid', t: 1 };

test('a text with a link preview keeps its text', () => {
  const m = toMsg({ ...base, type: 'chat', body: 'see https://a.test', mediaKey: 'k', directPath: '/p' });
  assert.equal(m.text, 'see https://a.test');
  assert.equal(m.hasMedia, false);
});

test('a photo gives its caption, never the thumbnail data', () => {
  const m = toMsg({ ...base, type: 'image', body: '/9j/thumb', mediaKey: 'k' });
  assert.equal(m.text, '');
  assert.equal(m.hasMedia, true);
});

test('an internal @lid id is never shown as a phone number', () => {
  const s = describe({ id: 'a', status: 'pending', text: 'hi', createdAt: 0, to: { id: '987654321@lid', name: 'Bob', isGroup: false, hasChat: true } });
  assert.doesNotMatch(s, /987654321/);
});
