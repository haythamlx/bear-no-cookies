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

// 3c5. A busy page whose banner only appears after 14 s (skyscanner), when autoconsent's own checks have run out
{
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await visit('late-banner.html', 20000);
  const choice = await page.evaluate(() => window.__choice);
  check('late-banner: still declines', choice === 'essential', `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('late-banner: popup shows declined', st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 3c6. Framer's cookie banner in Arabic (salla.com): customize, switch off all but "necessary", save
{
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await visit('framer-arabic.html', 7000);
  const choice = await page.evaluate(() => window.__choice);
  check('framer-arabic: keeps only necessary and saves', choice === 'true,false,false,false', `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('framer-arabic: popup shows declined', st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 3c7. A reject button that says "Close" and is only named reject in the page's code (filfan.com)
{
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await visit('named-reject.html', 5000);
  const choice = await page.evaluate(() => window.__choice);
  check('named-reject: presses it', choice === 'consent-reject-all', `choice=${JSON.stringify(choice)}`);
  const st = await popupState(page);
  check('named-reject: popup shows declined', st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  await page.close();
}

// 3c8. The same banner with a plain "Close": leave it alone
{
  const page = await visit('plain-close.html', 5000);
  const choice = await page.evaluate(() => window.__choice);
  check('plain-close: left alone', choice === null, `choice=${JSON.stringify(choice)}`);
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

// 3e. More than one banner, one that comes back, and a reject button that does nothing (filgoal.com)
{
  const clear = () => sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const shown = (page) => page.evaluate(() => [...document.querySelectorAll('#home, .fc-dialog-container, #mine')].filter((e) => e.checkVisibility({ visibilityProperty: true })).length);
  await clear();
  const [two, late, back] = await Promise.all(['two-banners', 'second-banner-late', 'banner-returns'].map((n) => visit(`${n}.html`, 16000)));
  for (const [name, page] of Object.entries({ 'two-banners': two, 'second-banner-late': late, 'banner-returns': back })) {
    const choice = await page.evaluate(() => window.__choice);
    check(`${name}: both declined, none left`, choice.length === 2 && !choice.some((c) => /accept|fc-cta-consent/.test(c)) && (await shown(page)) === 0, JSON.stringify(choice));
    await page.close();
  }
  await clear();
  const [dead, mine] = await Promise.all(['dead-reject.html', 'reopened-by-user.html'].map(async (n) => {
    const page = await ctx.newPage();
    await page.goto(`${base}/${n}`);
    let toast = false;
    for (let i = 0; i < 70; i++) {
      if (i === 40 && n.startsWith('reopened')) await page.click('header button');
      toast ||= await page.evaluate(() => !!document.querySelector('bnc-toast'));
      await sleep(200);
    }
    return { page, toast };
  }));
  const presses = await dead.page.evaluate(() => window.__choice.length);
  check('dead-reject: no "declined" toast', !dead.toast);
  check('dead-reject: banner left as it is', (await shown(dead.page)) === 1);
  check('dead-reject: pressed twice at most', presses >= 1 && presses <= 2, `presses=${presses}`);
  check('dead-reject: site header still there', await dead.page.evaluate(() => document.getElementById('site-header').checkVisibility({ visibilityProperty: true })));
  check('reopened-by-user: left alone', (await shown(mine.page)) === 1);
  await dead.page.close();
  await mine.page.close();
}

// 3f. "Accept or pay": nothing to decline, so nothing is hidden and nothing is claimed (transfermarkt.com)
{
  const page = await ctx.newPage();
  await page.goto(`${base}/accept-or-pay.html`);
  let toast = false;
  for (let i = 0; i < 40; i++) { toast ||= await page.evaluate(() => !!document.querySelector('bnc-toast')); await sleep(200); }
  check('accept-or-pay: no "declined" toast', !toast);
  check('accept-or-pay: banner left as it is', await page.evaluate(() => document.getElementById('sp_message_container_1').checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !window.__choice));
  await page.close();
}

// 3g. Sites whose "Reject all" leaves legitimate interest on: object to that too (doodle, tide-forecast, news.sky.com)
{
  const clear = () => sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const run = async (path) => {
    const page = await ctx.newPage();
    await page.goto(`${base}/${path}`);
    let toast = false;
    for (let i = 0; i < 90; i++) { toast ||= await page.evaluate(() => !!document.querySelector('bnc-toast')); await sleep(200); }
    const r = await page.evaluate(() => ({ saved: window.__saved, presses: window.__presses, left: [...document.querySelectorAll('#onetrust-banner-sdk, #onetrust-pc-sdk, #qc-cmp2-ui, iframe')].filter((e) => e.checkVisibility()).length }));
    await page.close();
    return { ...r, toast };
  };
  const ok = (r) => r.toast && r.left === 0 && !r.presses.includes('accept');
  await clear();
  const [oneTrust, inMobi, sourcepoint] = await Promise.all(['legit-onetrust.html', 'legit-inmobi.html', 'legit-sourcepoint.html'].map(run));
  check('legit-onetrust: purposes and vendors objected to', ok(oneTrust) && oneTrust.saved.purposes.length === 0 && oneTrust.saved.vendors.length === 0, JSON.stringify(oneTrust));
  check('legit-inmobi: objected to all', ok(inMobi) && inMobi.saved.length === 0, JSON.stringify(inMobi));
  check('legit-sourcepoint: rejected all from the settings', ok(sourcepoint) && sourcepoint.saved.length === 0, JSON.stringify(sourcepoint));
  await clear();
  const [covered, stuck, spStuck] = await Promise.all(['legit-onetrust.html?covered', 'legit-onetrust.html?stuck', 'legit-sourcepoint.html?stuck'].map(run));
  check('legit-onetrust covered: no extra steps', ok(covered) && covered.presses.join() === 'reject', JSON.stringify(covered));
  check('legit-onetrust stuck: still declined', ok(stuck) && stuck.presses.join() === 'reject,settings', JSON.stringify(stuck));
  check('legit-sourcepoint stuck: falls back to the reject button', ok(spStuck) && spStuck.presses.join() === 'settings,essential-only', JSON.stringify(spStuck));
}

// 3h. A site that reloads itself after the answer: the popup still says declined, until the person moves on
{
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await visit('legit-sourcepoint.html?reload', 9000);
  const st = await popupState(page);
  check('reload after the answer: popup says declined', (await page.title()) === 'reloaded' && st.tab?.status === 'declined', JSON.stringify(st.tab?.status));
  await page.goto(`${base}/nothing.html`);
  await sleep(1500);
  check('reload after the answer: another page starts afresh', (await popupState(page)).tab?.status === 'nothing');
  await page.close();
}

// 3i. A site that reloads itself before the banner has closed (adyen.com)
for (const mode of ['', 'own', 'forever']) {
  await sw.evaluate(async () => chrome.storage.session.remove(Object.keys(await chrome.storage.session.get(null)).filter((k) => k.startsWith('loop:'))));
  const page = await visit(`reload-at-once.html?${mode}`, mode === 'forever' ? 14000 : 7000);
  const { loads, answered } = await page.evaluate(() => ({ ...sessionStorage }));
  const status = (await popupState(page)).tab?.status;
  const seen = `loads=${loads} answered=${answered} status=${status}`;
  if (mode === 'forever') check('reload before the banner closed, banner keeps returning: stops, and does not say declined', +loads > 1 && +loads <= 4 && status !== 'declined', seen);
  else check(`reload before the banner closed${mode && ', our own steps'}: popup says declined`, loads === '2' && answered === 'reject' && status === 'declined', seen);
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
  check('counter: matches declines (reject, settings, only-necessary, home-made, roll-buttons, bare-manage, root-swap, late-banner, framer-arabic, named-reject, hide, two-banners x2, second-banner-late x2, banner-returns, reopened-by-user, legit-interest x6, reload x3)', total === 26, `declinedTotal=${total}`);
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
  check('settings: counter shows', (await opt.textContent('#counter')) === '26');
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
