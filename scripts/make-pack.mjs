// Builds and signs a rule pack from autoconsent's rules plus our own files in rules/.
//   node scripts/make-pack.mjs --key keys/rule-pack-signing.pem [--version 2026.12.16.1] [--rollout 100] [--out dist-pack/pack.json]
//
// rules/extra-rules/*.json   our CMP rules and site fixes, in autoconsent's JSON rule syntax
// rules/kill-list.json       ["rule name", ...]  rules to switch off
// rules/site-overrides.json  { "example.com": { "heuristic": false, "disabled": false } }
// rules/word-lists.json      { "save": { "fi": [...] }, "required": {...}, "never": {...} }
//
// Upload the output to the R2 bucket the Worker serves (see worker/README.md).
import { createPrivateKey, sign } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback);

const keyFile = arg('key');
if (!keyFile) {
  console.error('Usage: node scripts/make-pack.mjs --key keys/rule-pack-signing.pem [--version X] [--rollout 100] [--out dist-pack/pack.json]');
  process.exit(1);
}
const now = new Date();
const version = arg('version', `${now.getUTCFullYear()}.${now.getUTCMonth() + 1}.${now.getUTCDate()}.${now.getUTCHours() * 100 + now.getUTCMinutes()}`);
const rollout = Number(arg('rollout', '100'));
const out = arg('out', join(root, 'dist-pack/pack.json'));

const extraDir = join(root, 'rules/extra-rules');
const extraRules = existsSync(extraDir)
  ? readdirSync(extraDir).filter((f) => f.endsWith('.json')).sort().map((f) => readJson(join(extraDir, f)))
  : [];
for (const r of extraRules) {
  if (!r.name || !Array.isArray(r.detectCmp) || !Array.isArray(r.optOut)) throw new Error(`rule ${r.name || '?'} needs name, detectCmp and optOut`);
  if (r.optIn && JSON.stringify(r.optIn).length > 2) console.warn(`note: ${r.name} has optIn steps; the Bear never runs them`);
}

const pack = {
  format: 1,
  version,
  minExtensionVersion: arg('min-extension', '0.1.0'),
  rolloutPercent: rollout,
  compact: readJson(join(root, 'node_modules/@duckduckgo/autoconsent/rules/compact-rules.json')),
  extraRules,
  killList: readJson(join(root, 'rules/kill-list.json'), []),
  siteOverrides: readJson(join(root, 'rules/site-overrides.json'), {}),
  wordLists: readJson(join(root, 'rules/word-lists.json'), {}),
};

const payload = JSON.stringify(pack);
const key = createPrivateKey(readFileSync(keyFile));
const sig = sign(null, Buffer.from(payload, 'utf8'), key).toString('base64');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ keyId: 'k1', payload, sig }));
console.log(`Signed pack ${version} (${(payload.length / 1024).toFixed(0)} KB, rollout ${rollout}%) -> ${out}`);
