// Bear No Cookies API, on Cloudflare Workers.
//
//   POST /v1/reports            a site report from the extension (rate-limited, no IPs stored)
//   GET  /v1/rules/pack.json    the current signed rule pack, from Workers KV or R2, with ETag
//   GET  /v1/admin/reports      reports grouped by hostname and reason (Bearer ADMIN_TOKEN)
//   POST /v1/admin/triage       { hostname, reason?, triage, label? } marks a group (Bearer ADMIN_TOKEN)
//   GET  /health

const REASONS = new Set(['banner_still_showing', 'page_broken', 'other']);
const MODES = new Set(['minimize', 'hide']);
const TRIAGE = new Set(['new', 'fixed', 'known', 'wontfix', 'duplicate']);
const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const MAX_BODY = 4096;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);

/** Validate and trim a report. Returns [row, error]. */
export function parseReport(body) {
  if (!body || typeof body !== 'object') return [null, 'body must be an object'];
  const hostname = typeof body.hostname === 'string' ? body.hostname.toLowerCase() : '';
  if (!HOST_RE.test(hostname) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return [null, 'bad hostname'];
  if (!REASONS.has(body.reason)) return [null, 'bad reason'];
  if (!MODES.has(body.mode)) return [null, 'bad mode'];
  const extensionVersion = str(body.extensionVersion, 32);
  if (!extensionVersion || !/^\d+(\.\d+){0,3}$/.test(extensionVersion)) return [null, 'bad extensionVersion'];
  const d = body.diagnostics && typeof body.diagnostics === 'object' ? body.diagnostics : {};
  return [
    {
      hostname,
      reason: body.reason,
      note: str(body.note, 280) || '',
      extension_version: extensionVersion,
      mode: body.mode,
      rules_version: str(d.rulesVersion, 64),
      cmp: str(d.cmp, 128),
      step: str(d.step, 64),
      lifecycle: str(d.lifecycle, 64),
      ladder: str(d.ladder, 64),
      in_frame: d.inFrame ? 1 : 0,
      lang: str(d.lang, 16),
      status_seen: str(d.status, 16),
    },
    null,
  ];
}

async function handleReport(request, env) {
  // Rate limit by client IP at the edge. The IP is only used as the limiter key and never stored.
  if (env.REPORT_LIMITER) {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const { success } = await env.REPORT_LIMITER.limit({ key: ip });
    if (!success) return json({ error: 'rate limited' }, 429);
  }
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) return json({ error: 'too large' }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'too large' }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const [row, err] = parseReport(body);
  if (err) return json({ error: err }, 400);
  const cols = Object.keys(row);
  await env.DB.prepare(`INSERT INTO reports (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .bind(...cols.map((c) => row[c]))
    .run();
  return json({ ok: true }, 201);
}

async function handleRulePack(request, env) {
  const key = env.RULE_PACK_KEY || 'pack.json';
  // Workers KV (RULES_KV) when bound, otherwise R2 (RULES).
  if (env.RULES_KV) {
    const { value, metadata } = await env.RULES_KV.getWithMetadata(key, { type: 'stream' });
    if (!value) return json({ error: 'no pack' }, 404);
    const etag = `"${metadata?.etag || 'v1'}"`;
    const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', ETag: etag });
    const inm = request.headers.get('If-None-Match');
    if (inm && inm.split(',').map((t) => t.trim().replace(/^W\//, '')).includes(etag)) {
      value.cancel();
      return new Response(null, { status: 304, headers });
    }
    return new Response(value, { headers });
  }
  const obj = await env.RULES.get(key, { onlyIf: request.headers });
  if (!obj) return json({ error: 'no pack' }, 404);
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', ETag: obj.httpEtag });
  if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers });
  return new Response(obj.body, { headers });
}

function isAdmin(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!env.ADMIN_TOKEN || !token || token.length !== env.ADMIN_TOKEN.length) return false;
  // constant-time compare
  let diff = 0;
  for (let i = 0; i < token.length; i++) diff |= token.charCodeAt(i) ^ env.ADMIN_TOKEN.charCodeAt(i);
  return diff === 0;
}

async function handleAdminList(url, env) {
  const triage = url.searchParams.get('triage') || 'new';
  if (!TRIAGE.has(triage) && triage !== 'all') return json({ error: 'bad triage' }, 400);
  const where = triage === 'all' ? '' : 'WHERE triage = ?';
  const stmt = env.DB.prepare(
    `SELECT hostname, reason, COUNT(*) AS reports, MAX(created_at) AS last_seen,
            GROUP_CONCAT(DISTINCT cmp) AS cmps, GROUP_CONCAT(DISTINCT ladder) AS ladder_steps,
            GROUP_CONCAT(DISTINCT lang) AS langs, MAX(extension_version) AS latest_version,
            GROUP_CONCAT(CASE WHEN note != '' THEN note END, ' | ') AS notes, MIN(triage) AS triage
     FROM reports ${where}
     GROUP BY hostname, reason
     ORDER BY reports DESC, last_seen DESC
     LIMIT 200`,
  );
  const { results } = triage === 'all' ? await stmt.all() : await stmt.bind(triage).all();
  return json({ groups: results });
}

async function handleAdminTriage(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  if (!body?.hostname || !TRIAGE.has(body.triage)) return json({ error: 'need hostname and triage' }, 400);
  const label = str(body.label, 64);
  const stmt = body.reason
    ? env.DB.prepare('UPDATE reports SET triage = ?, triage_label = ? WHERE hostname = ? AND reason = ?').bind(body.triage, label, body.hostname, body.reason)
    : env.DB.prepare('UPDATE reports SET triage = ?, triage_label = ? WHERE hostname = ?').bind(body.triage, label, body.hostname);
  const { meta } = await stmt.run();
  return json({ ok: true, updated: meta.changes });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    try {
      if (pathname === '/health') return json({ ok: true });
      if (pathname === '/v1/reports' && request.method === 'POST') return await handleReport(request, env);
      if (pathname === '/v1/rules/pack.json' && (request.method === 'GET' || request.method === 'HEAD')) return await handleRulePack(request, env);
      if (pathname.startsWith('/v1/admin/')) {
        if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
        if (pathname === '/v1/admin/reports' && request.method === 'GET') return await handleAdminList(url, env);
        if (pathname === '/v1/admin/triage' && request.method === 'POST') return await handleAdminTriage(request, env);
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: 'server error' }, 500);
    }
  },
};
