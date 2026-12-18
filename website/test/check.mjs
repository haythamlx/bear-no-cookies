// Acceptance checks for the site, against the built dist/ served on :8080.
//   npm run build && npx http-server dist -p 8080 -e html & node test/check.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestPost } from '../functions/api/bye.js';

const base = process.env.BASE || 'http://localhost:8080';
const origin = new URL(base).origin;
let failures = 0;
const check = async (name, fn) => {
  try { await fn(); console.log('ok  ', name); } catch (e) { failures++; console.log('FAIL', name, '\n     ', e.message); }
};

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const external = [];
page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) external.push(r.url()); });

for (const p of ['/', '/privacy', '/support', '/bye']) {
  await page.goto(base + p, { waitUntil: 'networkidle' });
  await check(`${p}: one h1`, async () => assert.equal(await page.locator('h1').count(), 1));
  await check(`${p}: no cookies set`, async () => assert.deepEqual(await ctx.cookies(), []));
  await check(`${p}: no links to /about`, async () => assert.equal(await page.locator('a[href^="/about"]').count(), 0));
  await check(`${p}: no horizontal scroll at 375 px`, async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.ok(sw <= 375, `scrollWidth ${sw}`);
  });
}
await check('no third-party requests', async () => assert.deepEqual(external, []));

const html = (f) => readFileSync(new URL(`../dist/${f}`, import.meta.url), 'utf8');
await check('H1 source reads "Bye bye, cookie banners."', async () => {
  await page.goto(base + '/');
  const t = await page.evaluate(() => {
    const h = document.getElementById('hero-title').cloneNode(true);
    h.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    return h.textContent.replace(/\s+/g, ' ').trim();
  });
  assert.match(t, /^Bye bye,\s?cookie banners\.$/);
});
await check('landing has all six FAQ answers + FAQPage schema', async () => {
  const s = html('index.html');
  assert.equal((s.match(/<details/g) || []).length, 6);
  const ld = [...s.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.equal(ld.find((x) => x['@type'] === 'FAQPage').mainEntity.length, 6);
  assert.ok(ld.find((x) => x['@type'] === 'SoftwareApplication'));
});
await check('support has five answers + FAQPage schema', async () => {
  const s = html('support.html');
  assert.equal((s.match(/<details/g) || []).length, 5);
  assert.match(s, /"@type":"FAQPage"/);
});
await check('/support#report opens the report item', async () => {
  await page.goto(base + '/support#report');
  assert.equal(await page.evaluate(() => document.getElementById('report').open), true);
});
await check('/bye is noindex and not in the sitemap', async () => {
  assert.match(html('bye.html'), /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(html('sitemap.xml'), /\/bye/);
  assert.doesNotMatch(html('robots.txt'), /Disallow/);
});
await check('stepper swaps the stage', async () => {
  await page.goto(base + '/');
  await page.locator('.step[data-step="1"]').click();
  assert.equal(await page.locator('[data-stage-label]').textContent(), 'STEP 1 OF 3');
  assert.equal(await page.locator('[data-scene="1"]').isVisible(), true);
  assert.equal(await page.locator('[data-scene="3"]').isVisible(), false);
});
await check('rating is hidden while config has none', async () => assert.equal(await page.locator('.rating').count(), 0));
await check('decorative art is aria-hidden and has nothing focusable', async () => {
  const n = await page.evaluate(() => [...document.querySelectorAll('.art a, .art button, .art input, .art [tabindex]')].length);
  assert.equal(n, 0);
});

// Store button on a browser that can't install Chrome extensions
const ff = await browser.newContext({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:133.0) Gecko/20100101 Firefox/133.0' });
const fp = await ff.newPage();
await fp.addInitScript(() => { Object.defineProperty(navigator, 'userAgentData', { get: () => undefined }); });
await fp.goto(base + '/');
await check('Firefox sees "Install on your computer" and a dialog', async () => {
  assert.equal((await fp.locator('.hero [data-store-label]').textContent()).trim(), 'Install on your computer');
  await fp.locator('.hero a[data-store]').click();
  assert.equal(await fp.locator('dialog.install-dialog').isVisible(), true);
});
await check('Chromium keeps "Add to Chrome"', async () => {
  assert.equal((await page.locator('.hero [data-store-label]').textContent()).trim(), 'Add to Chrome, it’s free');
});

// Bye form: JS path (with the Pages Function mocked on the route) and the no-JS thank-you
await check('bye form posts only reason and note, then thanks', async () => {
  let posted;
  await page.route('**/api/bye', async (route) => { posted = route.request().postData(); await route.fulfill({ json: { ok: true } }); });
  await page.goto(base + '/bye');
  await page.locator('label[for="r2"]').click();
  await page.fill('#bye-note', 'ikea.com');
  await page.click('button[type=submit]');
  await page.waitForSelector('.bye-thanks', { state: 'visible' });
  const sent = Object.fromEntries(new URLSearchParams(posted));
  assert.deepEqual(Object.keys(sent).sort(), ['note', 'reason']);
  assert.equal(sent.reason, 'site_broke');
});
const nojs = await browser.newContext({ javaScriptEnabled: false });
const np = await nojs.newPage();
await check('no-JS: /bye?sent=1#thanks shows the thank-you instead of the form', async () => {
  await np.goto(base + '/bye?sent=1#thanks');
  assert.equal(await np.locator('.bye-thanks').isVisible(), true);
  assert.equal(await np.locator('.bye-form').isVisible(), false);
});
await check('no-JS: How it works shows step 3 and all steps', async () => {
  await np.goto(base + '/');
  assert.equal(await np.locator('[data-scene="3"]').isVisible(), true);
  assert.equal(await np.locator('.step').count(), 3);
});

// The Pages Function itself
const rows = [];
const env = { DB: { prepare: (sql) => ({ bind: (...a) => ({ run: async () => rows.push([sql, a]) }) }) } };
const req = (body, headers = {}) => new Request('https://x/api/bye', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers } });
await check('function: form post stores reason+note and redirects', async () => {
  const r = await onRequestPost({ request: req('reason=site_broke&note=hi&website='), env });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('Location'), '/bye?sent=1#thanks');
  assert.deepEqual(rows.at(-1)[1], ['website-bye', 'site_broke', 'hi']);
});
await check('function: JSON answer, bad reason dropped, note capped', async () => {
  const r = await onRequestPost({ request: req('reason=evil&note=' + 'x'.repeat(400), { Accept: 'application/json' }), env });
  assert.equal(r.status, 200);
  assert.deepEqual(rows.at(-1)[1], ['website-bye', null, 'x'.repeat(280)]);
});
await check('function: honeypot and empty answers store nothing', async () => {
  const n = rows.length;
  await onRequestPost({ request: req('reason=site_broke&website=spam'), env });
  await onRequestPost({ request: req('reason=&note='), env });
  assert.equal(rows.length, n);
});
await check('function: no cookies in the response', async () => {
  const r = await onRequestPost({ request: req('reason=dont_need'), env });
  assert.equal(r.headers.get('Set-Cookie'), null);
});

await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
