# Local WA API

A WhatsApp API and MCP server for your own number. It runs on your computer and works through your own Chrome, so there is no cloud service and no WhatsApp Business account.

Agents can read chats and draft messages. **You approve each message before it is sent**, unless you allow a chat to skip that or turn on automatic sending.

> **Your number can be banned.** This is an unofficial project, not affiliated with WhatsApp or Meta, and WhatsApp's terms do not permit this kind of automation. Do not use it for bulk messages or for people who do not know you.

It works with any app that runs local MCP servers, including Claude, Codex, Gemini CLI, Cursor, VS Code, Cline, Goose, OpenCode and Zed.

## Set up

You need Google Chrome and [Node.js](https://nodejs.org) 20 or later.

### 1. Add it to your app

**With a command**

| App | Run |
|---|---|
| Claude Code | `claude mcp add whatsapp -- npx -y localwaapi mcp` |
| Cline CLI | `cline mcp add whatsapp --yes -- npx -y localwaapi mcp` |
| Codex | `codex mcp add whatsapp -- npx -y localwaapi mcp` |
| Gemini CLI | `gemini mcp add whatsapp npx -- -y localwaapi mcp` |
| OpenCode | `opencode mcp add whatsapp -- npx -y localwaapi mcp` |
| VS Code | `code --add-mcp '{"name":"whatsapp","command":"npx","args":["-y","localwaapi","mcp"]}'` |

**With a settings file**

Most other apps read this:

```json
{
  "mcpServers": {
    "whatsapp": { "command": "npx", "args": ["-y", "localwaapi", "mcp"] }
  }
}
```

| App | Where it goes |
|---|---|
| Claude Desktop | Settings > Developer > Edit Config |
| Cline in an editor | MCP Servers > Configure > Configure MCP Servers |
| Cursor | `~/.cursor/mcp.json` |
| Devin Desktop (formerly Windsurf) | `~/.config/devin/mcp_config.json` |
| Gemini CLI | `~/.gemini/settings.json` |

These use their own format:

<details>
<summary>Goose: <code>~/.config/goose/config.yaml</code></summary>

```yaml
extensions:
  whatsapp:
    name: WhatsApp
    type: stdio
    cmd: npx
    args: [-y, localwaapi, mcp]
    enabled: true
    timeout: 300
```
</details>

<details>
<summary>Zed: <code>settings.json</code></summary>

```json
{
  "context_servers": {
    "whatsapp": { "command": "npx", "args": ["-y", "localwaapi", "mcp"] }
  }
}
```
</details>

For any other app, add a local (stdio) server with the command `npx` and the arguments `-y localwaapi mcp`.

### 2. Sign in

Tell your agent **"connect my WhatsApp"**. A Chrome window opens with a QR code. On your phone, open WhatsApp > Settings > Linked devices > Link a device, and scan it. You do this once. The window then minimizes; leave it open, because it is what keeps WhatsApp connected.

AI apps on the web or on a phone cannot use this, because it runs only on your computer.

## MCP tools

| Tool | What it does | Inputs |
|---|---|---|
| `connect_whatsapp` | Opens the sign-in window, or reconnects | None |
| `whatsapp_status` | Shows the connection and how many messages await approval | None |
| `list_chats` | Lists chats, most recent first | `query`, `unread`, `limit` |
| `read_messages` | Reads the latest messages in a chat, without marking them as read | **`chatId`**, `limit` |
| `search_messages` | Searches all chats, or one | **`q`**, `chatId`, `limit` |
| `find_contacts` | Finds contacts by name or number | **`query`**, `limit` |
| `download_media` | Saves a photo, document or other media to your computer | **`messageId`** |
| `send_message` | Asks to send text, a file or both, optionally as a reply | **`to`**, `text`, `file`, `quotedId` |
| `get_send_status` | Shows whether a message was approved and sent | **`id`** |

Inputs in bold are required. `send_message` also needs `text` or `file`.

Things to try:

- "What did I miss on WhatsApp today?"
- "Find the address Priya sent me."
- "Draft a reply to the last message from the school group."

## Approve messages

When an agent wants to send something, you see the full message and choose **Send** or **Don't send**. This appears in your agent's app if it supports MCP prompts, and otherwise in a small Chrome window.

Files always need approval. To let texts to one chat skip it, run `localwa allow +15551234567`. To let agents send every text without asking, run `localwa autosend on`; `localwa autosend off` brings approval back. With automatic sending on, a wrong or manipulated agent can message any of your contacts, so leave it off unless you trust the agent and what it reads. At most 30 messages are sent per hour; change `hourlyLimit` in `~/.localwaapi/config.json`.

## Use the command line

```sh
npm install -g localwaapi
```

| Command | What it does |
|---|---|
| `localwa connect` | Opens WhatsApp and signs in |
| `localwa status` | Shows the connection |
| `localwa approve` | Reviews waiting messages in the terminal |
| `localwa allow [number or chat id]` | Lets texts to a chat skip approval, or lists those chats |
| `localwa disallow <number or chat id>` | Requires approval again |
| `localwa autosend [on\|off]` | Sends every text without asking, or asks again; no value shows the setting |
| `localwa webhook <url or off>` | Posts incoming messages to a URL |
| `localwa token` | Prints the API address and token |
| `localwa logs` | Shows the service log |
| `localwa stop` | Stops the service |
| `localwa mcp` | Runs the MCP server; your app starts this for you |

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

## Build from source

```sh
git clone https://github.com/joefedna/localwaapi.git
cd localwaapi
npm install --ignore-scripts   # skips an unneeded Chrome download
npm run build                  # makes dist/cli.cjs
npm test && npm run typecheck
npm run extension              # makes dist/localwaapi.mcpb, a one-click extension for Claude Desktop
```

Built on [whatsapp-web.js](https://github.com/wwebjs/whatsapp-web.js). MIT licensed.
