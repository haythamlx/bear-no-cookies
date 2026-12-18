// Signed rule packs.
//
// A pack on the CDN is an envelope:
//   { "keyId": "k1", "payload": "<the pack as a JSON string>", "sig": "<base64 Ed25519 signature of payload's UTF-8 bytes>" }
// The payload, once verified and parsed:
//   {
//     "format": 1,
//     "version": "2026.12.16.1",        // sortable string
//     "minExtensionVersion": "0.1.0",
//     "rolloutPercent": 100,            // 0-100, compared against a random number stored per install
//     "compact": { v, s, r, index },    // optional: replaces the bundled autoconsent compact rules
//     "extraRules": [ ...autoconsent JSON rules ],   // our own CMP rules and site fixes
//     "killList": [ "cmp name", ... ],  // CMP rules to switch off
//     "siteOverrides": { "example.com": { "heuristic": false, "disabled": false } },
//     "wordLists": { "save": { "en": ["save my choices", ...] }, "settings": {...}, "never": {...} }
//   }
// Packs are data only: no code is ever run from a pack.

export const PACK_FORMAT = 1;

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Compare dotted versions numerically. Returns -1, 0 or 1. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Shape checks for a parsed payload. Returns an error string or null. */
export function validatePack(pack) {
  if (!pack || typeof pack !== 'object') return 'not an object';
  if (pack.format !== PACK_FORMAT) return `unsupported format ${pack.format}`;
  if (typeof pack.version !== 'string' || !pack.version) return 'missing version';
  if (pack.compact != null) {
    const c = pack.compact;
    if (typeof c !== 'object' || !Array.isArray(c.s) || !Array.isArray(c.r) || !c.index) return 'bad compact rules';
  }
  if (pack.extraRules != null && !Array.isArray(pack.extraRules)) return 'bad extraRules';
  if (pack.killList != null && !(Array.isArray(pack.killList) && pack.killList.every((x) => typeof x === 'string'))) return 'bad killList';
  if (pack.siteOverrides != null && typeof pack.siteOverrides !== 'object') return 'bad siteOverrides';
  if (pack.wordLists != null && typeof pack.wordLists !== 'object') return 'bad wordLists';
  const pct = pack.rolloutPercent ?? 100;
  if (typeof pct !== 'number' || pct < 0 || pct > 100) return 'bad rolloutPercent';
  return null;
}

/**
 * Verify an envelope with the given raw Ed25519 public key (base64).
 * Resolves to the parsed pack, or throws.
 */
export async function verifyEnvelope(envelope, publicKeyB64, subtle = globalThis.crypto.subtle) {
  if (!publicKeyB64) throw new Error('no public key configured');
  if (!envelope || typeof envelope.payload !== 'string' || typeof envelope.sig !== 'string') {
    throw new Error('malformed envelope');
  }
  const key = await subtle.importKey('raw', b64ToBytes(publicKeyB64), { name: 'Ed25519' }, false, ['verify']);
  const ok = await subtle.verify({ name: 'Ed25519' }, key, b64ToBytes(envelope.sig), new TextEncoder().encode(envelope.payload));
  if (!ok) throw new Error('bad signature');
  const pack = JSON.parse(envelope.payload);
  const err = validatePack(pack);
  if (err) throw new Error(`invalid pack: ${err}`);
  return pack;
}

/** Should this install take the pack, given its rollout bucket (0-99)? */
export function inRollout(pack, bucket) {
  const pct = pack.rolloutPercent ?? 100;
  return bucket < pct;
}
