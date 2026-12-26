# Security

## What is protected

- **Unwanted sends.** Agents and apps get a token that can read and request sends. Approving needs a second token that is never given to them, or a real click in the approval window, which has no address another program could load. Files are copied when requested, so the approved file is the one that is sent.
- **Your sign-in.** The QR code appears only in the Chrome window. It is never passed to agents or written to logs.
- **Web pages.** The service listens on `127.0.0.1` only, needs a token, and refuses requests that carry an `Origin` header or an unexpected `Host`.
- **Repeat sends.** Each request is sent at most once. If the outcome is unclear, it is marked failed and never retried.

## What is not protected

- **An agent that can run any command as you.** It can read both tokens in `~/.localwaapi`, or control Chrome itself. Run such agents in a sandbox, or under another user account.
- **What agents do with messages they read.** A message can contain text meant to trick an agent. Approval stops it from sending WhatsApp messages without you, but not from using its other tools.
- **MCP apps that answer prompts automatically.** If yours does, it approves sends for you.

## Report a problem

Use "Report a vulnerability" on the repository's Security tab. Please do not open a public issue.
