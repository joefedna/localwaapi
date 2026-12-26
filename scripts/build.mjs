// Bundles everything into one file. puppeteer is swapped for puppeteer-core, so installing never downloads a second Chrome.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const { metafile } = await build({
  entryPoints: ['src/cli.ts'], outfile: 'dist/cli.cjs', bundle: true, platform: 'node', format: 'cjs', target: 'node20',
  alias: { puppeteer: 'puppeteer-core' },
  // Used only by a remote-session feature this project does not include.
  external: ['archiver', 'fs-extra', 'unzipper'],
  metafile: true, legalComments: 'none', logLevel: 'warning',
});
fs.chmodSync('dist/cli.cjs', 0o755);

const packages = new Set(Object.keys(metafile.inputs).map((f) => f.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean));
const notices = [...packages].sort().map((dir) => {
  const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const texts = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f) && fs.statSync(path.join(dir, f)).isFile());
  return `${'='.repeat(70)}\n${p.name} ${p.version} (${p.license ?? JSON.stringify(p.licenses)})\n\n${texts.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')}`;
});
fs.writeFileSync('dist/THIRD_PARTY_NOTICES.txt', notices.join('\n'));
console.log(`dist/cli.cjs ${(fs.statSync('dist/cli.cjs').size / 1e6).toFixed(1)} MB, ${packages.size} bundled packages`);
