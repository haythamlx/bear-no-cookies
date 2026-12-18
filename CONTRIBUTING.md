# Contributing to Bear No Cookies

Thanks for helping the bear say no. There are three easy ways to help.

## 1. Report a site

The most useful contribution is a site where the banner isn't declined, or where something
breaks. [Open a site report](https://github.com/haythamlx/bearnocookies/issues/new?template=site-not-declined.yml)
with the address, what you saw, and your country (banners differ by region).
You can also use **Report** in the extension's popup.

## 2. Add or fix a rule

Rules are JSON, not code. They live in [`rules/`](rules/README.md):

- `rules/extra-rules/<name>.json`: a rule for one CMP or site, in
  [autoconsent's rule syntax](https://github.com/duckduckgo/autoconsent/blob/main/docs/rule-syntax.md).
  The extension only ever runs `optOut` steps.
- `rules/site-overrides.json`: per-site switches, such as turning off button-guessing on a bank.
- `rules/word-lists.json`: extra button words for a language (`reject`, `save`, `settings`, `required`, `never`).

If the CMP is a common one, consider sending the rule upstream to
[autoconsent](https://github.com/duckduckgo/autoconsent) too, so every user of it benefits.

## 3. Fix a bug or add a feature

```sh
npm install
npm run build        # writes dist/, load it unpacked in chrome://extensions
npm test             # unit tests
npm run test:e2e     # end-to-end tests in Chrome (needs Playwright's Chromium: npx playwright install chromium)
```

For anything bigger than a small fix, open an issue first so we can agree on the approach.

## Ground rules

These are what make the extension trustworthy. Pull requests that break them won't be merged:

- **Never accept.** No code path may press Accept, Agree or Allow all, or run a rule's `optIn`.
- **Leave it alone when unsure.** Hiding a banner without answering it is not a decline.
- **No tracking.** No analytics, no remote code, nothing about the user leaves the browser except an
  explicit report (hostname, never the full URL).
- **Skip sensitive pages**: login, payment and banking.

## Pull requests

- Keep each pull request to one change, with a clear title.
- Add a fixture page in `test/fixtures/` and a test when you change how banners are handled.
- Run `npm test` before you push. CI runs it too.
- Every UI string goes in `src/_locales/en/messages.json`.

By contributing you agree that your work is released under the project's [MIT licence](LICENSE).
