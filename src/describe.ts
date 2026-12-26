import type { Item } from './outbox.js';

/** Remove characters that could hide or rewrite text where a person reviews it. */
export const visible = (s: string) => s.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '\uFFFD');

/** What a person sees when deciding whether to send. */
export function describe(i: Item): string {
  const who = i.to.isGroup ? 'group' : i.to.number ? `+${i.to.number}` : 'number not shown by WhatsApp';
  return [
    `To: ${visible(i.to.name) || 'Unknown contact'} (${who})${i.to.hasChat ? '' : ' - you have no chat with this number yet'}`,
    i.file && `File: ${visible(i.file.source)} (${Math.ceil(i.file.bytes / 1024)} KB)`,
    i.quotedId && 'Sent as a reply to an earlier message',
    i.text && `Message:\n${visible(i.text)}`,
  ].filter(Boolean).join('\n');
}
