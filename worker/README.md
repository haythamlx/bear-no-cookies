# Bear No Cookies API (Cloudflare Worker + D1 + Workers KV)

Not deployed. Ask before deploying: these steps create resources on the Cloudflare account.

## Endpoints

- `POST /v1/reports` – site report from the extension. Validated, max 4 KB, rate-limited to 10 a
  minute per client. The client IP is only the rate-limit key and is never stored.
- `GET /v1/rules/pack.json` – the signed rule pack from Workers KV (R2 also supported), with ETag/304.
- `GET /v1/admin/reports?triage=new|fixed|known|wontfix|duplicate|all` – reports grouped by
  hostname and reason, most reported first. Needs `Authorization: Bearer <ADMIN_TOKEN>`.
- `POST /v1/admin/triage` – `{ "hostname": "...", "reason": "...", "triage": "fixed", "label": "known CMP rule broken" }`.

## Run locally

```sh
npm install
echo 'ADMIN_TOKEN="local-dev-token"' > .dev.vars
npm run migrate:local
npx wrangler dev --port 8787
```

## Deploy

```sh
npx wrangler login
npx wrangler d1 create bearnocookies-reports          # paste the database_id into wrangler.toml
npx wrangler kv namespace create RULES_KV           # paste the id into wrangler.toml
npm run migrate:remote
npx wrangler secret put ADMIN_TOKEN                   # a long random string
npx wrangler deploy                                   # prints the workers.dev URL for bnc.config.json
```

Then upload a signed pack with `scripts/upload-pack-kv.sh` from the project root and set `apiBase` in `bnc.config.json`.

## Triage by hand

```sh
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://<worker>/v1/admin/reports
```
