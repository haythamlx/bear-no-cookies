// Rule store: bundled autoconsent rules, optionally replaced or extended by a signed pack from the CDN.

import { filterCompactRules } from '@ac/encoding';
import { API_BASE, RULE_PACK_URL, RULE_PACK_PUBLIC_KEY } from '../shared/config.js';
import { verifyEnvelope, compareVersions, inRollout } from '../shared/rulepack.js';

const BUNDLED_VERSION = 'bundled';
let bundled = null; // compact rules shipped in the package
let bundledExtra = null; // our own JSON rules shipped in the package
let pack = null; // verified pack from chrome.storage.local, or null

async function loadBundled() {
  if (!bundled) {
    const res = await fetch(chrome.runtime.getURL('rules/compact-rules.json'));
    bundled = await res.json();
  }
  return bundled;
}

async function loadBundledExtra() {
  if (!bundledExtra) {
    try {
      const res = await fetch(chrome.runtime.getURL('rules/extra-rules.json'));
      bundledExtra = await res.json();
    } catch {
      bundledExtra = [];
    }
  }
  return bundledExtra;
}

/** Bundled extra rules, with any rule of the same name replaced by the pack's version. */
async function extraRules(p) {
  const fromPack = Array.isArray(p?.extraRules) ? p.extraRules : [];
  const names = new Set(fromPack.map((r) => r.name));
  return [...(await loadBundledExtra()).filter((r) => !names.has(r.name)), ...fromPack];
}

async function loadPack() {
  if (pack === null) {
    const { rulePack } = await chrome.storage.local.get('rulePack');
    pack = rulePack || false;
  }
  return pack || null;
}

export async function rulesVersion() {
  const p = await loadPack();
  return p ? p.version : BUNDLED_VERSION;
}

/** Everything the content script needs for one frame. */
export async function rulesFor(url, mainFrame) {
  const p = await loadPack();
  const compact = p?.compact || (await loadBundled());
  let filtered;
  try {
    filtered = filterCompactRules(compact, { url, mainFrame });
  } catch {
    filtered = filterCompactRules(await loadBundled(), { url, mainFrame });
  }
  return {
    rules: { autoconsent: await extraRules(p), compact: filtered },
    killList: p?.killList || [],
    siteOverrides: p?.siteOverrides || {},
    wordLists: p?.wordLists || null,
  };
}

async function rolloutBucket() {
  let { rolloutBucket: b } = await chrome.storage.local.get('rolloutBucket');
  if (typeof b !== 'number') {
    b = crypto.getRandomValues(new Uint8Array(1))[0] % 100;
    await chrome.storage.local.set({ rolloutBucket: b });
  }
  return b;
}

/**
 * Fetch the latest pack. No user data is sent; an ETag keeps an unchanged pack to one small request.
 * Keeps the last good pack when anything fails.
 */
export async function checkForPack() {
  if (!RULE_PACK_PUBLIC_KEY || !API_BASE) return { status: 'disabled' };
  const { rulePackEtag } = await chrome.storage.local.get('rulePackEtag');
  let res;
  try {
    res = await fetch(RULE_PACK_URL, {
      cache: 'no-store',
      credentials: 'omit',
      headers: rulePackEtag ? { 'If-None-Match': rulePackEtag } : {},
    });
  } catch (e) {
    return { status: 'network-error' };
  }
  if (res.status === 304) return { status: 'unchanged' };
  if (!res.ok) return { status: `http-${res.status}` };
  try {
    const envelope = await res.json();
    const next = await verifyEnvelope(envelope, RULE_PACK_PUBLIC_KEY);
    const current = await loadPack();
    if (current && compareVersions(next.version, current.version) <= 0) return { status: 'not-newer' };
    if (compareVersions(chrome.runtime.getManifest().version, next.minExtensionVersion || '0') < 0) return { status: 'needs-update' };
    if (!inRollout(next, await rolloutBucket())) return { status: 'not-in-rollout' };
    await chrome.storage.local.set({ rulePack: next, rulePackEtag: res.headers.get('ETag') || null });
    pack = next;
    return { status: 'updated', version: next.version };
  } catch (e) {
    return { status: 'rejected', error: String(e?.message || e) };
  }
}
