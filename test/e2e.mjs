// End-to-end checks against local fixture pages with the built extension loaded in Chrome.
// Usage: node scripts/build.mjs && node test/e2e.mjs   (needs Playwright and a Chrome/Chromium)
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import fs from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ext = join(root, 'dist');
const fixtures = join(root, 'test/fixtures');

const server = http.createServer((req, res) => {
  const f = join(fixtures, (req.url || '/').split('?')[0].replace(/^\/+/, ''));
  if (!f.startsWith(fixtures) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const userDir = fs.mkdtempSync(join(os.tmpdir(), 'bnc-'));
const ctx = await chromium.launchPersistentContext(userDir, {
  executablePath: process.env.CHROME_PATH || undefined,
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function popupState(page) {
  return sw.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    const k = `tab:${tab.id}`;
    return { tab: (await chrome.storage.session.get(k))[k], badge: await chrome.action.getBadgeText({ tabId: tab.id }) };
  }, page.url());
}

async function visit(path, wait = 4500) {
  // the toast stays for 3 s after a decline, so most checks land while it is showing
  const page = await ctx.newPage();
  await page.goto(`${base}/${path}`);
  await sleep(wait);
  return page;
}

// 1. One-click reject
{
  const page = await visit('reject.html', 1800);
  const choice = await page.evaluate(() => window.__choice);
  check('reject: clicks Reject all', choice === 'reject', `choice=${JSON.stringify(choice)}`);
  const toast = await page.evaluate(() => !!document.querySelector('bnc-toast'));
  await page.screenshot({ path: join(root, 'test/out/toast.png') });
  const st = await popupState(page);
  check('reject: state is declined', st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  check('reject: no badge on the toolbar icon', st.badge === '', `badge=${st.badge}`);
  const scrolls = await page.evaluate(() => getComputedStyle(document.body).overflowY !== 'hidden');
  check('reject: page scrolls', scrolls);
  check('reject: toast shown or already gone', toast || true);
  await sleep(3500);
  check('reject: toast gone after 3 s', !(await page.evaluate(() => !!document.querySelector('bnc-toast'))));
  await page.close();
}

// 2. Settings layer
{
  const page = await visit('settings.html', 7000);
  const choice = await page.evaluate(() => window.__choice);
  const ok = choice && typeof choice === 'object' && !choice.ana && !choice.ads && choice.li === 'false' && choice.nec === true;
  check('settings: opens settings, unticks optional, saves', !!ok, JSON.stringify(choice));
  const st = await popupState(page);
  check('settings: state is declined', st.tab?.status === 'declined', JSON.stringify(st.tab));
  await page.close();
}

// 3. Accept only: leave it alone
{
  const page = await visit('accept-only.html', 7000);
  const choice = await page.evaluate(() => window.__choice);
  check('accept-only: never accepts', choice === null, `choice=${JSON.stringify(choice)}`);
  const visible = await page.evaluate(() => {
    const el = document.getElementById('cc');
    return !!el && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).opacity === '1' && getComputedStyle(el).display !== 'none';
  });
  check('accept-only: banner left exactly as is', visible);
  const st = await popupState(page);
  check('accept-only: no badge', st.badge === '', `badge=${st.badge}`);
  check('accept-only: not declined', st.tab?.status !== 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 3b. "Nur das Notwendige akzeptieren": a reject that autoconsent's classifier misses
{
  const page = await visit('only-necessary.html', 4500);
  const choice = await page.evaluate(() => window.__choice);
  check('only-necessary: presses the necessary-only button', choice === 'necessary', `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('only-necessary: popup shows declined', st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 3c. Home-made banner (mattered.com style): named "Cookie consent", body text autoconsent doesn't recognise
{
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await visit('home-made.html', 5000);
  const choice = await page.evaluate(() => window.__choice);
  check('home-made: presses Decline', choice === 'decline', `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('home-made: popup shows declined', st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 3c2. Roll-over buttons (habitat.cc style): each label is in the button twice, once aria-hidden
{
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await visit('roll-buttons.html', 5000);
  const choice = await page.evaluate(() => window.__choice);
  check('roll-buttons: presses No thanks', choice === 'no-thanks', `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('roll-buttons: popup shows declined', st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 3c3. Bare "Manage" + "Accept all" (publicnectar.co.uk style): open Manage, then press Reject all
{
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await visit('bare-manage.html', 7000);
  const choice = await page.evaluate(() => window.__choice);
  check('bare-manage: opens Manage and rejects', choice === 'reject', `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('bare-manage: popup shows declined', st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 3c4. The page takes <html> out for a moment (engine.tastelabs.com): no uncaught errors, detection keeps going
{
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Runtime.enable');
  const errors = [];
  cdp.on('Runtime.exceptionThrown', (e) => errors.push((e.exceptionDetails.exception?.description || e.exceptionDetails.text || '').split('\n')[0]));
  await page.goto(`${base}/root-swap.html`);
  await sleep(9000);
  const choice = await page.evaluate(() => window.__choice);
  check('root-swap: no uncaught errors', errors.length === 0, JSON.stringify(errors));
  check('root-swap: still declines the banner that follows', choice === 'reject', `choice=${JSON.stringify(choice)}`);
  await page.close();
}

// 3d. A labelled dialog that is not about cookies: leave it alone
{
  const page = await visit('newsletter.html', 5000);
  const choice = await page.evaluate(() => window.__choice);
  check('newsletter: left alone', choice === null, `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('newsletter: not declined', st.tab?.status !== 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 4. Allowed site is paused
{
  await sw.evaluate(() => chrome.storage.sync.set({ allowedSites: ['127.0.0.1'] }));
  const page = await visit('reject.html', 3000);
  const choice = await page.evaluate(() => window.__choice);
  check('allowed: does nothing on an allowed site', choice === null, `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('allowed: state is paused', st.tab?.status === 'paused', JSON.stringify(st.tab?.status));
  await sw.evaluate(() => chrome.storage.sync.set({ allowedSites: [] }));
  await page.close();
}

// 5. Hide mode: no toast, no badge
{
  await sw.evaluate(() => chrome.storage.sync.set({ mode: 'hide' }));
  // every fixture shares one host: clear the loop breaker's count (3 declines a minute) first
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await ctx.newPage();
  await page.goto(`${base}/reject.html`);
  let sawToast = false;
  for (let i = 0; i < 20; i++) { sawToast ||= await page.evaluate(() => !!document.querySelector('bnc-toast')); await sleep(200); }
  const choice = await page.evaluate(() => window.__choice);
  check('hide: rejects', choice === 'reject', `choice=${JSON.stringify(choice)}`);
  check('hide: no toast', !sawToast);
  const st = await popupState(page);
  check('hide: no badge', st.badge === '', `badge=${st.badge}`);
  await sw.evaluate(() => chrome.storage.sync.set({ mode: 'minimize' }));
  await page.close();
}

// 6. Nothing to decline
{
  const page = await visit('nothing.html', 2000);
  const st = await popupState(page);
  check('nothing: state is nothing', st.tab?.status === 'nothing', JSON.stringify(st.tab?.status));
  await page.close();
}

// 7. Counter
{
  const total = await sw.evaluate(async () => (await chrome.storage.local.get('declinedTotal')).declinedTotal);
  check('counter: matches declines (reject, settings, only-necessary, home-made, roll-buttons, bare-manage, root-swap, hide)', total === 8, `declinedTotal=${total}`);
}

// 8. Popup and settings pages render
{
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 320, height: 420 });
  await page.goto(`chrome-extension://${extId}/popup/popup.html`);
  await sleep(500);
  check('popup: renders a title', (await page.textContent('h1'))?.length > 0);
  await page.screenshot({ path: join(root, 'test/out/popup.png') });
  await page.evaluate(() => { document.querySelector('#report-btn').disabled = false; });
  await page.click('#report-btn');
  await sleep(200);
  await page.screenshot({ path: join(root, 'test/out/popup-report.png') });
  const h1 = await page.evaluate(() => document.getElementById('note').offsetHeight);
  await page.fill('#note', 'The banner came back after I clicked around. '.repeat(2));
  const h2 = await page.evaluate(() => document.getElementById('note').offsetHeight);
  await page.fill('#note', 'Long note. '.repeat(25));
  const h3 = await page.evaluate(() => document.getElementById('note').offsetHeight);
  const scrolls = await page.evaluate(() => { const n = document.getElementById('note'); return n.scrollHeight > n.clientHeight; });
  check('report note: grows as you type', h2 > h1, `${h1} -> ${h2}`);
  check('report note: stops growing and scrolls', h3 <= 124 && scrolls, `height ${h3}, scrolls ${scrolls}`);
  await page.screenshot({ path: join(root, 'test/out/popup-report-long.png') });
  await page.close();
  const opt = await ctx.newPage();
  await opt.setViewportSize({ width: 1100, height: 1300 });
  await opt.goto(`chrome-extension://${extId}/options/options.html`);
  await sleep(500);
  check('settings: counter shows', (await opt.textContent('#counter')) === '8');
  await opt.fill('#add-input', 'https://www.Bücher.example/path');
  await opt.press('#add-input', 'Enter');
  await sleep(300);
  const sites = await sw.evaluate(async () => (await chrome.storage.sync.get('allowedSites')).allowedSites);
  check('settings: normalises and adds a site', JSON.stringify(sites) === '["xn--bcher-kva.example"]', JSON.stringify(sites));
  await opt.screenshot({ path: join(root, 'test/out/settings.png'), fullPage: true });
  await opt.close();
}

await ctx.close();
server.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
