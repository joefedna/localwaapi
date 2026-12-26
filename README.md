# Local WA API

A WhatsApp API and MCP server for your own number. It runs on your computer and works through your own Chrome, so there is no cloud service and no WhatsApp Business account.

Agents can read chats and draft messages. **You approve each message before it is sent**, unless you allow a chat to skip that.

> **Your number can be banned.** This is an unofficial project, not affiliated with WhatsApp or Meta, and WhatsApp's terms do not permit this kind of automation. Do not use it for bulk messages or for people who do not know you.

## Set up

You need Google Chrome. Then choose one:

**Claude Desktop:** download `localwaapi.mcpb` from the Releases page and open it. Click Install.

**Claude Code** (needs [Node.js](https://nodejs.org) 20 or later):

```sh
claude mcp add whatsapp -- npx -y localwaapi mcp
```

**Any other MCP client** (needs Node.js 20 or later):

```json
{ "mcpServers": { "whatsapp": { "command": "npx", "args": ["-y", "localwaapi", "mcp"] } } }
```

Then tell your agent **"connect my WhatsApp"**. A Chrome window opens with a QR code. On your phone, open WhatsApp > Settings > Linked devices > Link a device, and scan it. You do this once. The window then minimizes; leave it open, because it is what keeps WhatsApp connected.

Claude on the web and on phones cannot use this, because it runs only on your computer.

## Approve messages

When an agent wants to send something, you see the full message and choose **Send** or **Don't send**. This appears in your agent's app if it supports MCP prompts, and otherwise in a small Chrome window.

Files always need approval. To let texts to one chat skip it, run `localwa allow +15551234567`. At most 30 messages are sent per hour; change `hourlyLimit` in `~/.localwaapi/config.json`.

## Use the command line

```sh
npm install -g localwaapi
localwa connect
localwa --help
```

## Use the HTTP API

`localwa token` prints the address and token.

```sh
curl -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:47821/v1/chats?unread=true"

curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:47821/v1/messages \
  -d '{"to": "+15551234567", "text": "Running 10 minutes late"}'
```

| Request | Purpose |
|---|---|
| `GET /v1/status` | Connection state |
| `GET /v1/chats?query=&unread=&limit=` | List chats |
| `GET /v1/chats/:id/messages?limit=` | Read a chat, without marking it as read |
| `GET /v1/messages/search?q=&chatId=&limit=` | Search messages |
| `GET /v1/messages/:id/media` | Download media |
| `GET /v1/contacts?query=&limit=` | Find contacts |
| `POST /v1/messages` | Request a send: `to`, with `text`, `file` (absolute path) or both, and optional `quotedId`. Opens the approval window unless `prompt` is `false` |
| `GET /v1/outbox`, `GET /v1/outbox/:id` | Messages waiting, or the result of one |

A send returns `202` while it waits for approval and `200` once sent. `502` means the send failed or its outcome is unclear, so check the chat before trying again.

**Incoming messages:** `localwa webhook https://example.com/hook` posts each one as JSON. The `x-localwaapi-signature` header is `sha256=` plus the HMAC-SHA256 of the body, using the secret printed by that command.

## Good to know

- It works only while your computer is awake, the WhatsApp window is open and you are online.
- WhatsApp Web changes often, and a change can break this until it is updated.
- Settings, the WhatsApp sign-in, downloads and logs are in `~/.localwaapi`. Treat that folder like a password. To disconnect fully, run `localwa stop`, remove the device under Linked devices on your phone, then delete the folder.
- Anything an agent reads goes to whichever AI provider that agent uses.

See [SECURITY.md](SECURITY.md) for what the approval step does and does not protect against.

## Advanced: use the Chrome you are signed in to

`localwa connect --attach` uses the WhatsApp Web tab in your everyday Chrome instead of its own window. You must switch on remote debugging at `chrome://inspect/#remote-debugging`, and allow the connection each time the service starts. While that setting is on, other programs can also ask to control Chrome, so refuse requests you did not start. Most people should not need this.

## Develop

```sh
npm install --ignore-scripts   # skips an unneeded Chrome download
npm run build && npm test && npm run typecheck
npm run extension              # makes dist/localwaapi.mcpb
```

Built on [whatsapp-web.js](https://github.com/wwebjs/whatsapp-web.js). MIT licensed.
