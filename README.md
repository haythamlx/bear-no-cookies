<p align="center">
  <img src=".github/assets/banner.png" alt="Bear No Cookies: no cookies, no fuss." width="100%">
</p>

<h1 align="center">Bear No Cookies</h1>

<p align="center">
  A Chrome extension that says <b>no</b> to cookie banners for you.<br>
  It rejects, never accepts, and leaves a banner alone when it can't find a way to say no.
</p>

<p align="center">
  <a href="https://bearnocookies.com">Website</a> ·
  <a href="#install">Install</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="https://github.com/haythamlx/bearnocookies/issues/new/choose">Report a site</a>
</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-2f4a3a">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2f4a3a">
  <img alt="No tracking" src="https://img.shields.io/badge/analytics-none-2f4a3a">
</p>

---

## What it does

- **Declines 1,700+ known banners**: OneTrust, Cookiebot, Didomi, Usercentrics, Sourcepoint and many more.
- **Finds the reject button in 22 languages**, including on banners that sites build themselves.
- **Opens the settings when there's no reject button**, switches off every optional toggle (including "legitimate interest") and saves.
- **Never clicks Accept.** If there's no way to say no, the banner stays exactly as it is.
- **Minimize or hide**: shrink the banner to a small "Cookies declined" note, or hide it completely.
- **Off for any site** with one switch, and a two-tap report when it gets a site wrong.
- **No account, no analytics, no tracking.** Settings stay in your browser.

## Screenshots

<table>
  <tr>
    <td><img src="store/screenshots/1-declined.png" alt="A news site after the banner was declined, with a small Cookies declined note"></td>
    <td><img src="store/screenshots/2-popup.png" alt="The toolbar popup"></td>
  </tr>
  <tr>
    <td><img src="store/screenshots/3-off-for-a-site.png" alt="Turning the extension off for one site"></td>
    <td><img src="store/screenshots/4-report.png" alt="Reporting a site in two taps"></td>
  </tr>
</table>

<p align="center"><img src="store/screenshots/5-settings.png" alt="Settings page" width="70%"></p>

## Install

**From source** (until the Chrome Web Store listing is live):

```sh
git clone https://github.com/haythamlx/bearnocookies.git
cd bearnocookies
npm install
npm run build          # writes dist/
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `dist/` folder.
After a code change, run `npm run build` again and press the reload icon on the extension card.

## How it works

The extension climbs a ladder and stops at the first step that works:

1. **The CMP's own API** (OneTrust, Didomi, Cookiebot…), through [autoconsent](https://github.com/duckduckgo/autoconsent)'s bundled snippets, run in the page by the service worker. No code from strings, ever.
2. **A one-click "Reject all" / "Only necessary" button**: autoconsent's ~2,000 CMP rules, then its reject-only text heuristic.
3. **The settings layer**: for unknown banners, [`src/content/ladder.js`](src/content/ladder.js) opens "Manage settings", switches off every optional toggle and presses "Save". It never presses anything that reads as "Accept all", and skips login, payment and banking pages.
4. **Nothing.** If all of that fails, the banner stays as it is: no hiding, no toast, no badge. You can report the site.

Safeguards: cosmetic-only rules are off (they hide without answering), Hide mode's pre-hide lifts after 3 s, a site declined 3 times in 60 s stops the extension for that tab (reload loops), and scroll locks are only removed after a confirmed decline.

### Rule updates

Rules ship as one signed JSON file, so a fix reaches every user within a day without a store release. The extension checks once a day (with jitter and an ETag), verifies the Ed25519 signature with the public key built into it, and keeps the last good pack if anything is wrong.

## Privacy

No analytics. The extension makes two kinds of network call, both to the project's own API:

- the daily rule-pack check, which sends no user data;
- the optional site report, sent only when you press Report: hostname, reason, your note, extension version, mode, and banner details (CMP name, last step reached, page language). Never the full URL.

The full policy is in [`store/privacy.html`](store/privacy.html).

## Project layout

```
src/            the extension
  background/   service worker: settings, tab state, counter, rule packs, reports
  content/      content script: autoconsent, the settings ladder, the toast, cleanup
  popup/        toolbar popup and report flow
  options/      Settings page
  shared/       hostname rules, signed-pack checks, word lists, i18n
  _locales/en/  every UI string
rules/          our own rules, kill list, site overrides and word lists (go into rule packs)
scripts/        build, keygen, make-pack, upload-pack
test/           unit tests, end-to-end tests and fixture pages
worker/         Cloudflare Worker + D1: reports API and rule-pack serving
website/        bearnocookies.com (Cloudflare Pages)
store/          Chrome Web Store listing, screenshots and privacy policy
```

## Development

```sh
npm test                 # unit tests
npm run test:e2e         # builds, loads dist/ in Chrome and checks the pages in test/fixtures
npm run test:backend     # rule packs + reports against a local Worker (see worker/README.md)
npm run watch            # rebuild on change
```

### Build settings (`bnc.config.json`)

| Key | What | Empty means |
|---|---|---|
| `apiBase` | The Worker's URL | no reports or rule updates |
| `rulePackPublicKey` | Public key printed by `npm run keygen` | remote rule packs are off; bundled rules only |
| `feedbackUrl` | Where "Report a problem" in Settings goes | the link is hidden |

Environment variables `BNC_API_BASE`, `BNC_RULE_PACK_PUBLIC_KEY` and `BNC_FEEDBACK_URL` override the file.
If you fork the project, run `npm run keygen` and point these at your own Worker: packs signed with
another key are refused.

## Contributing

Found a site where the banner isn't declined? [Open a site report](https://github.com/haythamlx/bearnocookies/issues/new?template=site-not-declined.yml).
Want to add a rule or fix a bug? See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Haytham Bassiouny.

Built on DuckDuckGo's [autoconsent](https://github.com/duckduckgo/autoconsent) (MPL-2.0); its licence ships with every
build in `dist/rules/AUTOCONSENT-LICENSE.txt`. Fonts (Inter, Bricolage Grotesque, JetBrains Mono) are under the SIL Open Font License.
