// Packs dist/ as a Claude Desktop extension. Run after build.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const dir = 'dist/extension';
fs.mkdirSync(`${dir}/server`, { recursive: true });
for (const f of ['cli.cjs', 'THIRD_PARTY_NOTICES.txt']) fs.copyFileSync(`dist/${f}`, `${dir}/server/${f}`);
fs.copyFileSync('LICENSE', `${dir}/LICENSE`);
const tools = [...fs.readFileSync('src/mcp.ts', 'utf8').matchAll(/registerTool\('(\w+)', \{\s*description: '([^']+)'/g)].map(([, name, description]) => ({ name, description }));
fs.writeFileSync(`${dir}/manifest.json`, JSON.stringify({
  manifest_version: '0.3', name: pkg.name, display_name: 'Local WA API', version: pkg.version, description: pkg.description,
  long_description: 'Read your WhatsApp chats and draft messages with Claude. Runs on your computer and needs Google Chrome. You approve messages before they are sent. Unofficial: WhatsApp can ban numbers that use automation.',
  author: { name: 'Local WA API contributors' }, license: pkg.license, tools,
  server: { type: 'node', entry_point: 'server/cli.cjs', mcp_config: { command: 'node', args: ['${__dirname}/server/cli.cjs', 'mcp'], env: { LOCALWA_IN_PROCESS: '1' } } },
  compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: pkg.engines.node } },
}, null, 2));
execFileSync(process.execPath, ['node_modules/@anthropic-ai/mcpb/dist/cli/cli.js', 'pack', dir, `dist/${pkg.name}.mcpb`], { stdio: 'inherit' });
