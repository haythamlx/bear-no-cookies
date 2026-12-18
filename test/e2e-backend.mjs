// End-to-end check of the signed rule pack and the report API, against a local Worker.
//   cd worker && npm run migrate:local && npx wrangler dev --port 8787     (in another terminal)
//   node test/e2e-backend.mjs
// Builds its own copy of the extension pointed at http://127.0.0.1:8787 with a throwaway signing key.
import { chromium } from 'playwright';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API = process.env.BNC_TEST_API || 'http://127.0.0.1:8787';
const ADMIN = process.env.BNC_TEST_ADMIN_TOKEN || 'local-dev-token';
const tmp = mkdtempSync(join(os.tmpdir(), 'bnc-be-'));
const ext = join(tmp, 'ext');

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
execFileSync('node', [join(root, 'scripts/build.mjs'), '--out', ext], {
  env: { ...process.env, BNC_API_BASE: API, BNC_RULE_PACK_PUBLIC_KEY: pub },
  stdio: 'ignore',
});

function uploadPack(pack, key = privateKey) {
  const payload = JSON.stringify(pack);
  const file = join(tmp, 'pack.json');
  writeFileSync(file, JSON.stringify({ keyId: 'k1', payload, sig: sign(null, Buffer.from(payload), key).toString('base64') }));
  const etag = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 32);
  execFileSync('npx', ['wrangler', 'kv', 'key', 'put', '--binding', 'RULES_KV', 'pack.json', '--path', file, '--metadata', JSON.stringify({ etag }), '--local'], {
    cwd: join(root, 'worker'),
    stdio: 'ignore',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
}
const compact = JSON.parse(readFileSync(join(root, 'node_modules/@duckduckgo/autoconsent/rules/compact-rules.json'), 'utf8'));

const fixtures = join(root, 'test/fixtures');
const server = http.createServer((req, res) => {
  const f = join(fixtures, (req.url || '/').split('?')[0].replace(/^\/+/, ''));
  if (!f.startsWith(fixtures) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), {
  executablePath: process.env.CHROME_PATH || undefined,
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};

// 1. A pack signed with another key is refused
{
  uploadPack({ format: 1, version: '9999.1.1.1', compact }, generateKeyPairSync('ed25519').privateKey);
  const r = await sw.evaluate(() => bnc.checkRules());
  check('pack: wrong signature refused', r.status === 'rejected', JSON.stringify(r));
}

// 2. A good pack that turns the Bear off on 127.0.0.1 is applied
{
  uploadPack({ format: 1, version: '2026.12.16.1', compact, siteOverrides: { '127.0.0.1': { disabled: true } } });
  const r = await sw.evaluate(() => bnc.checkRules());
  check('pack: good pack applied', r.status === 'updated', JSON.stringify(r));
  const r2 = await sw.evaluate(() => bnc.checkRules());
  check('pack: unchanged pack costs a 304', r2.status === 'unchanged', JSON.stringify(r2));
  const page = await ctx.newPage();
  await page.goto(`${base}/reject.html`);
  await sleep(4000);
  check('pack: site override honoured', (await page.evaluate(() => window.__choice)) === null);
  await page.close();
}

// 3. An older pack is not applied over a newer one; then a newer one lifts the override
{
  uploadPack({ format: 1, version: '2026.12.15.1', compact });
  const r = await sw.evaluate(() => bnc.checkRules());
  check('pack: older pack ignored', r.status === 'not-newer', JSON.stringify(r));
  uploadPack({ format: 1, version: '2026.12.16.2', compact });
  const r2 = await sw.evaluate(() => bnc.checkRules());
  check('pack: newer pack applied', r2.status === 'updated', JSON.stringify(r2));
}

// 4. Report flow reaches D1 with the hostname only
{
  const page = await ctx.newPage();
  await page.goto(`${base}/accept-only.html?secret=path`);
  await sleep(3000);
  const tabId = await sw.evaluate(async (url) => (await chrome.tabs.query({ url }))[0].id, page.url());
  const popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
  const resp = await popup.evaluate((tabId) => chrome.runtime.sendMessage({ type: 'SEND_REPORT', tabId, reason: 'banner_still_showing', note: 'only accept button' }), tabId);
  check('report: sent', resp?.sent === true, JSON.stringify(resp));
  const res = await fetch(`${API}/v1/admin/reports?triage=all`, { headers: { Authorization: `Bearer ${ADMIN}` } });
  const { groups } = await res.json();
  const g = groups.find((x) => x.hostname === '127.0.0.1' && x.reason === 'banner_still_showing');
  check('report: stored with hostname, reason, note', !!g && g.notes.includes('only accept button'), JSON.stringify(g));
  check('report: no path or query stored', !JSON.stringify(groups).includes('secret'));
  await page.close();
  await popup.close();
}

await ctx.close();
server.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
