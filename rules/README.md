# Rules

Data that ships in signed rule packs (see `scripts/make-pack.mjs`). No code: packs are JSON only.

- `extra-rules/` – our own CMP rules and site fixes, one file per rule, in
  [autoconsent's rule syntax](https://github.com/duckduckgo/autoconsent/blob/main/docs/rule-syntax.md).
  Write `optOut` steps only; the Bear never runs `optIn`.
- `kill-list.json` – names of rules to switch off for everyone (a rule that started breaking a site).
- `site-overrides.json` – per-site switches: `{ "bank.example": { "heuristic": false } }` turns off the
  generic button-guessing on that site; `"disabled": true` turns the Bear off there entirely.
- `word-lists.json` – extra button words for the Bear's own steps, keyed by kind (`save`, `reject`,
  `settings`, `required`, `never`) then language.

A fix: add or edit a file here, test it against the site, run `npm run pack`, upload the pack.
