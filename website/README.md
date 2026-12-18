# Bear No Cookies website

The marketing site for the extension, at [bearnocookies.com](https://bearnocookies.com).
Plain HTML and CSS with a small script for extras; no framework and no dependencies to build.

| Page | URL | Source |
|---|---|---|
| Landing | `/` | `src/pages/index.html` |
| Privacy policy | `/privacy` | `src/pages/privacy.html` |
| Support | `/support` | `src/pages/support.html` |
| Goodbye page (noindex) | `/bye` | `src/pages/bye.html` |
| Not found | any other URL | `src/pages/404.html` |

## Build

```sh
node build.mjs        # writes dist/
```

`dist/` is the whole site. A built copy is already in `dist/`, so you can deploy without running anything.

Everything that is still a placeholder is in **`site.config.json`**:

| Key | What | Now |
|---|---|---|
| `siteUrl` | your domain, used for canonical, sitemap and share links | `https://bearnocookies.example` (placeholder) |
| `storeUrl` | Chrome Web Store listing | store home page (placeholder) |
| `githubUrl`, `githubNewIssueUrl` | repo and its new-issue page | `https://github.com/` |
| `linkedinUrl` | your profile | `https://www.linkedin.com/in/` |
| `rating` | `{ "value": 4.8, "count": 120 }` once the store has real reviews; shows the stars and adds `AggregateRating` | `null` (hidden) |
| `byeEndpoint` | where the goodbye form posts | `/api/bye` (the Pages Function below) |
| `privacyUpdated` | "Last updated" date on the privacy page, `YYYY-MM-DD` | empty = the build date |
| `analyticsHtml` | a snippet for a cookieless analytics tool, added to every page | empty |

Change a value, run `node build.mjs`, deploy again.

## Deploy to Cloudflare Pages

Two ways. Use one of them; both serve `/privacy` from `privacy.html` and `404.html` for unknown URLs automatically.

**A. Wrangler from this folder (keeps the goodbye form working):**

```sh
npx wrangler login              # once
node build.mjs
npx wrangler pages deploy       # reads wrangler.toml: uploads dist/ and the functions/ folder
```

The first deploy creates the Pages project `bearnocookies-website`. Then in the Cloudflare dashboard,
Workers & Pages → bearnocookies-website → Custom domains, add your domain.

**B. Git:** push this folder to a repo, then Workers & Pages → Create → Pages → Connect to Git.
Build command `node build.mjs`, output directory `dist`. Functions in `functions/` are picked up.

Dragging `dist/` into the dashboard also works for the pages, but drag-and-drop uploads don't run
Functions, so the goodbye form would have nowhere to post.

### Goodbye form storage (optional, for `/api/bye`)

The form sends only `reason` and `note`. `functions/api/bye.js` stores them in D1 with the day they arrived:
no IP, no cookies, no identifiers. Every row has `source = 'website-bye'`, so it can't be mixed up with the extension's reports in the shared database. Without a D1 binding it accepts answers and drops them.

```sh
npx wrangler d1 execute bearnocookies-reports --remote --file=migrations/0001_uninstall_feedback.sql
```

Then uncomment the `[[d1_databases]]` block in `wrangler.toml` with the database id
(`npx wrangler d1 list`), or add the binding `DB` under the Pages project's Settings → Bindings.
Read answers with:

```sh
npx wrangler d1 execute bearnocookies-reports --remote --command "SELECT source, reason, COUNT(*) FROM uninstall_feedback GROUP BY source, reason"
```

### Analytics

The privacy policy promises cookieless analytics. Cloudflare Web Analytics fits and needs no code:
Pages project → Metrics → Web Analytics → enable. The Content-Security-Policy in `public/_headers`
already allows its script. For another tool, put its snippet in `analyticsHtml` and add its host to the CSP.

## Check it

```sh
npm install                     # Playwright, for the checks only
npx playwright install chromium
npm run build && npm run serve  # in one terminal
npm run check                   # in another: the spec's acceptance checks
npm run shots                   # full-page screenshots at 1440/1024/768/375 into test/shots/
```

## Layout

```
build.mjs            the build (templating, SEO tags, schema, sitemap, robots)
site.config.json     placeholders
src/pages/           one file per page, settings in the first comment
src/partials/        header, footer, popup illustration
public/              copied to dist/ as is: css/, js/, fonts/, assets/ (sprite.svg, img/), favicons, _headers
functions/api/bye.js the goodbye form endpoint (Cloudflare Pages Function)
migrations/          D1 table for it
test/                acceptance checks and screenshots
```

Fonts: Bricolage Grotesque, Inter and JetBrains Mono (SIL Open Font License, see `public/fonts/licenses/`).
The hand-off files cover basic Latin; the `-ext` files add Latin Extended (for example the "ć" in "Odrzuć").
