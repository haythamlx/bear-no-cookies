// POST /api/bye: the optional answer from the goodbye page (/bye), as a Cloudflare Pages Function.
//
// Stores only { reason, note }, the day it arrived and source = 'website-bye'. No cookies, no IP address, no identifiers.
// Needs a D1 binding called DB (see README.md and migrations/). Without one, answers are accepted and dropped.
//
// Called two ways:
//   - by /js/site.js with `Accept: application/json`: answers { ok: true }
//   - by a plain HTML form post (no JavaScript): redirects to /bye?sent=1#thanks

const REASONS = new Set(['banners_still_showed', 'site_broke', 'dont_need', 'something_else']);
const MAX_BODY = 2048;
const SOURCE = 'website-bye'; // stored with every row: which form the answer came from

export async function onRequestPost({ request, env }) {
  const wantsJson = (request.headers.get('Accept') || '').includes('application/json');
  const done = (status = 200) =>
    wantsJson
      ? new Response(JSON.stringify(status < 400 ? { ok: true } : { ok: false }), {
          status,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        })
      : new Response(null, { status: status < 400 ? 303 : status, headers: { Location: '/bye?sent=1#thanks', 'Cache-Control': 'no-store' } });

  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return done(413);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return done(413);

  let fields;
  const type = request.headers.get('Content-Type') || '';
  try {
    fields = type.includes('application/json') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
  } catch {
    return done(400);
  }
  if (!fields || typeof fields !== 'object') return done(400);

  // Honeypot: people never see this field, bots fill it in. Pretend it worked.
  if (fields.website) return done();

  const reason = REASONS.has(fields.reason) ? fields.reason : null;
  const note = typeof fields.note === 'string' ? fields.note.trim().slice(0, 280) : '';
  if (!reason && !note) return done(); // nothing to keep

  if (env.DB) {
    await env.DB.prepare('INSERT INTO uninstall_feedback (source, reason, note) VALUES (?, ?, ?)').bind(SOURCE, reason, note).run();
  }
  return done();
}

export const onRequest = () => new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
