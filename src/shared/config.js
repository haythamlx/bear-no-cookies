// Build-time settings, filled in by scripts/build.mjs from bnc.config.json (or BNC_* environment
// variables). Nothing is deployed yet: until the Worker is live, rule updates and reports fail
// quietly, the bundled rules are used, and failed reports are retried once on the next start.

/* global __BNC_API_BASE__, __BNC_RULE_PACK_PUBLIC_KEY__, __BNC_FEEDBACK_URL__ */
export const API_BASE = typeof __BNC_API_BASE__ === 'string' ? __BNC_API_BASE__ : 'http://localhost:8787';
export const RULE_PACK_URL = `${API_BASE}/v1/rules/pack.json`;
export const REPORT_URL = `${API_BASE}/v1/reports`;

// Where "Report a problem" in Settings goes.
export const FEEDBACK_URL = typeof __BNC_FEEDBACK_URL__ === 'string' ? __BNC_FEEDBACK_URL__ : '';

// Ed25519 public key (raw, base64) that signs rule packs; from scripts/keygen.mjs.
// The private key never leaves the signing machine. Empty disables remote rule packs.
export const RULE_PACK_PUBLIC_KEY = typeof __BNC_RULE_PACK_PUBLIC_KEY__ === 'string' ? __BNC_RULE_PACK_PUBLIC_KEY__ : '';

export const RULE_CHECK_PERIOD_MINUTES = 24 * 60;

// Loop breaker: the same site declined this many times in this window stops the Bear for that tab.
export const LOOP_LIMIT = 3;
export const LOOP_WINDOW_MS = 60_000;
