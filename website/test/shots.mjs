// Screenshots of every page at phone, tablet and desktop widths (needs a server on :8080).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const base = process.env.BASE || 'http://localhost:8080';
const widths = (process.env.WIDTHS || '1440,1024,768,375').split(',').map(Number);
const pages = (process.env.PAGES || '/,/privacy,/support,/bye').split(',');
mkdirSync('test/shots', { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const p of pages) {
    await page.goto(base + p, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    const name = (p === '/' ? 'landing' : p.slice(1)) + '-' + w;
    await page.screenshot({ path: `test/shots/${name}.png`, fullPage: true });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > w) console.log(`OVERFLOW ${p} @${w}: scrollWidth ${sw}`);
  }
  await ctx.close();
}
await browser.close();
