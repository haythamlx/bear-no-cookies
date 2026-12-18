// Builds the unpacked extension into dist/.  node scripts/build.mjs [--watch]
import * as esbuild from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const acLib = join(root, 'node_modules/@duckduckgo/autoconsent/lib');
const acRules = join(root, 'node_modules/@duckduckgo/autoconsent/rules/compact-rules.json');
const watch = process.argv.includes('--watch');
const outArg = process.argv.indexOf('--out');
const out = outArg > -1 ? resolve(process.argv[outArg + 1]) : join(root, 'dist');

// Settings: bnc.config.json, overridden by BNC_API_BASE / BNC_RULE_PACK_PUBLIC_KEY / BNC_FEEDBACK_URL.
const fileConfig = existsSync(join(root, 'bnc.config.json')) ? JSON.parse(readFileSync(join(root, 'bnc.config.json'), 'utf8')) : {};
const cfg = {
  apiBase: process.env.BNC_API_BASE ?? fileConfig.apiBase ?? '',
  rulePackPublicKey: process.env.BNC_RULE_PACK_PUBLIC_KEY ?? fileConfig.rulePackPublicKey ?? '',
  feedbackUrl: process.env.BNC_FEEDBACK_URL ?? fileConfig.feedbackUrl ?? '',
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Static files
for (const p of ['manifest.json', '_locales', 'icons', 'assets', 'shared/base.css', 'popup/popup.html', 'popup/popup.css', 'options/options.html', 'options/options.css']) {
  cpSync(join(src, p), join(out, p), { recursive: true });
}
mkdirSync(join(out, 'rules'), { recursive: true });
cpSync(acRules, join(out, 'rules/compact-rules.json'));
// Our own rules ship in the package too, so they work before the first pack download.
const extraDir = join(root, 'rules/extra-rules');
const extraRules = existsSync(extraDir)
  ? readdirSync(extraDir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(join(extraDir, f), 'utf8')))
  : [];
writeFileSync(join(out, 'rules/extra-rules.json'), JSON.stringify(extraRules));
// autoconsent is MPL-2.0: ship its licence with the files we bundle from it.
cpSync(join(root, 'node_modules/@duckduckgo/autoconsent/LICENSE'), join(out, 'rules/AUTOCONSENT-LICENSE.txt'));

const options = {
  bundle: true,
  format: 'esm',
  target: 'chrome137',
  minify: false, // readable bundles make Web Store review easier
  legalComments: 'inline',
  loader: { '.svg': 'text' },
  alias: { '@ac': acLib },
  logLevel: 'warning',
  define: {
    __BNC_API_BASE__: JSON.stringify(cfg.apiBase.replace(/\/+$/, '')),
    __BNC_RULE_PACK_PUBLIC_KEY__: JSON.stringify(cfg.rulePackPublicKey),
    __BNC_FEEDBACK_URL__: JSON.stringify(cfg.feedbackUrl),
  },
};

const builds = [
  { entryPoints: [join(src, 'background/index.js')], outfile: join(out, 'background.js') },
  // content scripts can't be ES modules
  { entryPoints: [join(src, 'content/index.js')], outfile: join(out, 'content.js'), format: 'iife' },
  { entryPoints: [join(src, 'popup/popup.js')], outfile: join(out, 'popup/popup.js') },
  { entryPoints: [join(src, 'options/options.js')], outfile: join(out, 'options/options.js') },
];

if (watch) {
  for (const b of builds) (await esbuild.context({ ...options, ...b })).watch();
} else {
  await Promise.all(builds.map((b) => esbuild.build({ ...options, ...b })));
  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  console.log(`Built ${manifest.version} into ${out}`);
  if (!cfg.apiBase) console.log('  note: apiBase is empty in bnc.config.json, so reports and rule updates are off');
  if (!cfg.rulePackPublicKey) console.log('  note: rulePackPublicKey is empty, so remote rule packs are off');
}
