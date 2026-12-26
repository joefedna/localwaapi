import type { Mode } from './config.js';

export type State = 'idle' | 'connecting' | 'needs_chrome_setup' | 'needs_login' | 'syncing' | 'ready' | 'disconnected';

export interface Status { state: State; mode: Mode | null; detail?: string; account?: { name: string; id: string } }
export interface Chat { id: string; name: string; isGroup: boolean; unread: number; lastActivity: string | null }
export interface Msg {
  id: string; chatId: string; from: string; fromName?: string; fromMe: boolean; time: string;
  type: string; text: string; hasMedia: boolean; filename?: string;
}
export interface Contact { id: string; name: string; number?: string }
export interface Recipient { id: string; name: string; isGroup: boolean; hasChat: boolean; number?: string }
export interface Outgoing { text: string; file?: string; quotedId?: string }

/** Everything the HTTP layer needs from WhatsApp. Tests supply a fake. */
export interface Backend {
  status(): Status;
  connect(mode: Mode): Promise<void>;
  close(): Promise<void>;
  onMessage(fn: (m: Msg) => void): void;
  chats(o: { query?: string; unread?: boolean; limit: number }): Promise<Chat[]>;
  messages(chatId: string, limit: number): Promise<Msg[]>;
  search(q: string, chatId: string | undefined, limit: number): Promise<Msg[]>;
  contacts(query: string, limit: number): Promise<Contact[]>;
  media(messageId: string): Promise<{ data: Buffer; mimetype: string; filename: string } | null>;
  resolve(to: string): Promise<Recipient | null>;
  send(chatId: string, m: Outgoing): Promise<{ messageId: string }>;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
