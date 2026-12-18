// Renders the Chrome Web Store screenshots (1280×800) into store/screenshots/.
//   node scripts/build.mjs && node store/make-screenshots.mjs
// Popup states are shown by answering the popup's POPUP_STATE request with a fixed example.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ext = join(root, 'dist');
const demo = join(root, 'store/demo');
const out = join(root, 'store/screenshots');
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const f = join(demo, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(demo) || !fs.existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(join(os.tmpdir(), 'bnc-shots-')), {
  executablePath: process.env.CHROME_PATH || undefined,
  headless: true,
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;

// 1. A news site: the banner shrinks into the corner and the toast shows.
{
  const page = await ctx.newPage();
  await page.goto(`${base}/news.html`);
  await page.waitForFunction(() => document.querySelector('bnc-toast'), null, { timeout: 8000 });
  await sleep(700);
  await page.screenshot({ path: join(out, '1-declined.png') });
  await page.close();
}

// Popup captures at 2x, for the composed shots.
async function popupShot(info, after) {
  const page = await ctx.newPage({});
  await page.setViewportSize({ width: 320, height: 600 });
  await page.addInitScript((info) => {
    const orig = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = (msg) => (msg?.type === 'POPUP_STATE' ? Promise.resolve(info) : msg?.type === 'SEND_REPORT' ? Promise.resolve({ ok: true }) : orig(msg));
  }, info);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 600, deviceScaleFactor: 2, mobile: false });
  await page.goto(`chrome-extension://${extId}/popup/popup.html`);
  await page.waitForSelector('.top');
  if (after) await after(page);
  await sleep(300);
  const buf = await page.locator('.card').screenshot();
  await page.close();
  return buf.toString('base64');
}

const site = { hostname: 'ridgecourier.example', canToggle: true, canReport: true };
const popDeclined = await popupShot({ ...site, state: 'declined' });
const popPaused = await popupShot({ ...site, state: 'paused' });
const popReport = await popupShot({ ...site, state: 'declined' }, async (p) => {
  await p.click('#report-btn');
  await p.click('input[value="page_broken"]', { force: true });
  await p.fill('#note', 'The video player stays blank after the banner goes.');
  await p.locator('#note').blur();
});

const fontUrl = (f) => `data:font/woff2;base64,${fs.readFileSync(join(demo, f)).toString('base64')}`;
async function compose(file, headline, body, popB64) {
  const page = await ctx.newPage();
  await page.setContent(`<!DOCTYPE html><html><head><style>
    @font-face{font-family:Brico;src:url(${fontUrl('brico.woff2')});font-weight:200 800}
    @font-face{font-family:Inter;src:url(${fontUrl('inter.woff2')});font-weight:100 900}
    html,body{margin:0;width:1280px;height:800px;overflow:hidden}
    body{background:#E9F0E7;display:grid;grid-template-columns:1fr 480px;align-items:center;padding:0 110px;box-sizing:border-box;gap:60px;font-family:Inter}
    h1{font-family:Brico;font-weight:700;font-size:58px;line-height:1.02;letter-spacing:-1.5px;color:#24332B;margin:0 0 22px}
    p{font-size:21px;line-height:1.5;color:#46534A;margin:0;max-width:470px}
    .pop{justify-self:center;width:400px;box-shadow:0 30px 60px rgba(36,51,43,.22),0 4px 12px rgba(36,51,43,.12);border-radius:14px;overflow:hidden;line-height:0}
    .pop img{width:100%}
  </style></head><body><div><h1>${headline}</h1><p>${body}</p></div><div class="pop"><img src="data:image/png;base64,${popB64}"></div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await sleep(200);
  await page.screenshot({ path: join(out, file) });
  await page.close();
}

await compose('2-popup.png', 'Says no, so you<br>don’t have to.', 'The Bear finds the cookie banner and declines it, the way you would: Reject all, or only necessary cookies. It never clicks Accept.', popDeclined);
await compose('3-off-for-a-site.png', 'Your call, site<br>by site.', 'Turn the Bear off for any site with one switch. If it can’t say no, it leaves the banner exactly as it is, so you always know.', popPaused);
await compose('4-report.png', 'Something off?<br>Tell the Bear.', 'Report a site in two taps. Only the site name, your choice and your note are sent, plus banner details to help fix it.', popReport);

// 5. Settings page.
{
  await sw.evaluate(() => chrome.storage.local.set({ declinedTotal: 1284 }));
  await sw.evaluate(() => chrome.storage.sync.set({ allowedSites: ['bank.example', 'mail.example'] }));
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${extId}/options/options.html`);
  await page.waitForLoadState('networkidle');
  await sleep(500);
  await page.screenshot({ path: join(out, '5-settings.png') });
  await page.close();
}

await ctx.close();
server.close();
console.log('Screenshots in', out);
