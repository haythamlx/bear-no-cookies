// Builds the static site into dist/. No dependencies: `node build.mjs`.
//
// Pages live in src/pages/*.html. Each starts with a comment holding its settings:
//   <!--page {"path": "/privacy", "title": "...", "description": "...", "nav": "privacy", ...} -->
// and may use these placeholders:
//   {{key}}               a value from site.config.json or a computed one (year, privacyDate, ...)
//   {{> name}}            a partial from src/partials/name.html
//   {{#key}}...{{/key}}   kept only when key is truthy
//   {{^key}}...{{/key}}   kept only when key is falsy
//   {{storeButton size label}}   an Add to Chrome button (see storeButton below)
//   {{svg id class}}      an <svg><use> from /assets/sprite.svg
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, 'dist');
const config = JSON.parse(readFileSync(join(root, 'site.config.json'), 'utf8'));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const siteUrl = config.siteUrl.replace(/\/$/, '');
const now = new Date();
const fmtDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const privacyDateIso = config.privacyUpdated || now.toISOString().slice(0, 10);

const vars = {
  ...config,
  year: String(now.getUTCFullYear()),
  privacyDate: fmtDate(new Date(privacyDateIso + 'T00:00:00Z')),
  privacyDateIso,
  mailto: `mailto:${config.contactEmail}`,
  ratingValue: config.rating?.value ?? '',
  ratingCount: config.rating?.count ?? '',
};

const sprite = '/assets/sprite.svg';
const svg = (id, cls = '') => `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="${sprite}#${id}"/></svg>`;
const plus = '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 2.5v11M2.5 8h11" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

// Add to Chrome button. The label is swapped by /js/site.js on browsers that can't install Chrome extensions.
function storeButton(size = 'lg', variant = 'primary', label = 'Add to Chrome, it’s free') {
  const cls = ['btn', size !== 'md' && `btn--${size}`, variant !== 'primary' && `btn--${variant}`].filter(Boolean).join(' ');
  return `<a class="${cls}" href="${esc(config.storeUrl)}" data-store>${plus}<span data-store-label>${label}</span></a>`;
}

function render(tpl, ctx, depth = 0) {
  if (depth > 5) throw new Error('partials nested too deep');
  tpl = tpl.replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, name) => render(readFileSync(join(root, 'src/partials', `${name}.html`), 'utf8'), ctx, depth + 1));
  tpl = tpl.replace(/\{\{([#^])(\w+)\}\}([\s\S]*?)\{\{\/\2\}\}/g, (_, kind, key, body) => ((kind === '#') === Boolean(ctx[key]) ? body : ''));
  tpl = tpl.replace(/\{\{storeButton\s*([^}]*)\}\}/g, (_, args) => {
    const m = args.match(/^(\w+)?\s*(\w+)?\s*(?:"([^"]*)")?/);
    return storeButton(m[1], m[2], m[3]);
  });
  tpl = tpl.replace(/\{\{svg\s+([\w-]+)\s*([\w -]*)\}\}/g, (_, id, cls) => svg(id, cls.trim()));
  tpl = tpl.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in ctx)) throw new Error(`unknown placeholder {{${key}}}`);
    return esc(ctx[key]);
  });
  return tpl;
}

const text = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// FAQPage schema from the page's own accordion, so the answers can't drift from the visible copy.
function faqSchema(html) {
  const items = [...html.matchAll(/<details[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)];
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(([, q, a]) => ({
      '@type': 'Question',
      name: text(q),
      acceptedAnswer: { '@type': 'Answer', text: text(a) },
    })),
  };
}

function schemas(meta, body) {
  const list = [];
  for (const kind of meta.schema || []) {
    if (kind === 'SoftwareApplication') {
      const app = {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'Bear No Cookies',
        description: meta.description,
        applicationCategory: 'BrowserApplication',
        operatingSystem: 'Chrome',
        url: config.storeUrl,
        image: `${siteUrl}/icon-512.png`,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
      };
      if (config.rating) app.aggregateRating = { '@type': 'AggregateRating', ratingValue: config.rating.value, ratingCount: config.rating.count };
      list.push(app);
    } else if (kind === 'FAQPage') list.push(faqSchema(body));
    else if (kind === 'WebPage') list.push({ '@context': 'https://schema.org', '@type': 'WebPage', name: meta.title, description: meta.description, url: siteUrl + meta.path, dateModified: privacyDateIso });
  }
  // `<` is escaped so text in the JSON can never close the script element.
  return list.map((s) => `<script type="application/ld+json">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`).join('\n');
}

function layout(meta, body) {
  const canonical = siteUrl + meta.path;
  const index = meta.robots !== 'noindex';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(meta.title)}</title>
${meta.description ? `<meta name="description" content="${esc(meta.description)}">` : ''}
${index ? `<link rel="canonical" href="${esc(canonical)}">` : '<meta name="robots" content="noindex, nofollow">'}
<meta name="theme-color" content="#C9D9C3">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="/favicon-16.png" sizes="16x16" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/fonts/brico.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin>
${meta.preloadImage ? `<link rel="preload" href="${meta.preloadImage}" as="image" type="image/webp" fetchpriority="high">` : ''}
<link rel="stylesheet" href="/css/site.css">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Bear No Cookies">
<meta property="og:title" content="${esc(meta.ogTitle || meta.title)}">
${meta.description ? `<meta property="og:description" content="${esc(meta.description)}">` : ''}
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(siteUrl)}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Bear No Cookies: no cookies, no fuss.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(meta.ogTitle || meta.title)}">
${meta.description ? `<meta name="twitter:description" content="${esc(meta.description)}">` : ''}
<meta name="twitter:image" content="${esc(siteUrl)}/og-image.png">
${schemas(meta, body)}
<script src="/js/site.js" defer></script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${body}
${config.analyticsHtml || ''}
</body>
</html>
`.replace(/\n{2,}/g, '\n');
}

// ---------- build ----------
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'public'), out, { recursive: true });

const sitemap = [];
for (const file of readdirSync(join(root, 'src/pages')).filter((f) => f.endsWith('.html'))) {
  const src = readFileSync(join(root, 'src/pages', file), 'utf8');
  const m = src.match(/^<!--page\s+([\s\S]*?)-->\s*/);
  if (!m) throw new Error(`${file}: missing <!--page {...} --> settings`);
  const meta = JSON.parse(m[1]);
  const nav = meta.nav || '';
  const ctx = {
    ...vars,
    navHow: '', // the How it works link is an in-page anchor, never "current"
    navPrivacy: nav === 'privacy',
    navSupport: nav === 'support',
    headerSage: meta.header === 'sage',
  };
  let body = render(src.slice(m[0].length), ctx);
  body = body.replace(/ data-current="(true|false)"/g, (_, v) => (v === 'true' ? ' aria-current="page"' : ''));
  writeFileSync(join(out, file), layout(meta, body));
  if (meta.sitemap !== false && meta.robots !== 'noindex') sitemap.push(meta.path);
}

writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemap.sort().map((p) => `  <url><loc>${siteUrl}${p}</loc></url>`).join('\n')}
</urlset>
`);
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`);
writeFileSync(join(out, 'site.webmanifest'), JSON.stringify({
  name: 'Bear No Cookies', short_name: 'Bear No Cookies', start_url: '/', display: 'browser',
  background_color: '#F5F8F3', theme_color: '#C9D9C3',
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
}, null, 2));

if (siteUrl.endsWith('.example')) console.warn('Note: siteUrl in site.config.json is still a placeholder.');
if (!existsSync(join(out, 'index.html'))) throw new Error('no index.html built');
console.log(`Built ${sitemap.length} indexed pages into dist/.`);
