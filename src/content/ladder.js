// Third rung of the decline ladder: the settings layer.
//
// autoconsent covers rungs one and two (the CMP's own API and a one-click "Reject all"), and opens
// the settings layer itself for the CMPs it has rules for. This module handles unknown banners that
// have no reject button but do have a "Manage / Settings" button: open it, switch off every optional
// toggle, and press a "Save / Confirm" button. It never presses anything that reads as Accept.
// If any step fails it stops; it never hides the banner.

import { getPotentialPopups, getButtonData } from '@ac/heuristics';
import { classifyButtonTextRegex, hasHeuristicPatterns } from '@ac/heuristic-classify';
import { isElementVisible } from '@ac/utils';
import { matchesExact, containsWord, normalizeText } from '../shared/words.js';
import { isLabelledConsentPopup, isNamedReject, collapseRepeat } from '../shared/consent-label.js';

const SENSITIVE_PATH = /(^|[/_.-])(log-?in|sign-?in|signin|auth|account|checkout|payment|pay|billing|bank|banking|wallet|password)([/_.-]|$)/i;

/** Pages where generic (non-rule) clicking is too risky: logins, payments, banking. */
export function isSensitivePage(doc = document, loc = location) {
  if (SENSITIVE_PATH.test(loc.pathname)) return true;
  return !!doc.querySelector(
    'input[type="password"], input[autocomplete~="cc-number"], input[autocomplete~="cc-csc"], input[name*="cardnumber" i], input[name*="card_number" i]',
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pageLang() {
  return (document.documentElement.lang || navigator.language || 'en').slice(0, 2).toLowerCase();
}

const ACCEPTISH = /(accept|allow|agree|consent|akzept|zulassen|erlauben|zustimm|accepter|autoriser|acept|permitir|accett|consenti|toestaan|accepteer|aceitar|zezw|akceptuj|godk|tillad|tillåt|godta)/i;
const ALLISH = /(^|\s)(all|alle|alles|tout|tous|toutes|todo|todos|todas|tutto|tutti|wszystk|allt)(\s|$)/i;

/** Never pressed: anything reading as "Accept all", or an exact match in the never list. */
function isNeverClick(text, words, lang) {
  const n = normalizeText(text, lang);
  return matchesExact(text, words, 'never', lang) || (ACCEPTISH.test(n) && ALLISH.test(n));
}

/**
 * A button's label as a person reads it. autoconsent takes innerText, which also holds text that is hidden
 * from people: "roll-over" buttons keep a second, aria-hidden copy of the label clipped out of view, so
 * "No thanks" reads as "No thanks\nNo thanks" and the button is not recognised. Drop aria-hidden parts
 * inside the button and collapse a label that is the same text twice.
 */
function buttonLabel(button) {
  const raw = button.text || '';
  const el = button.element;
  let text = raw;
  if (el?.querySelector?.('[aria-hidden="true"]')) {
    const parts = [];
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const host = n.parentElement;
      if (!host) continue;
      const hidden = host.closest('[aria-hidden="true"]');
      if (hidden && el.contains(hidden)) continue;
      if (typeof host.checkVisibility === 'function' && !host.checkVisibility({ visibilityProperty: true })) continue;
      if (n.nodeValue.trim()) parts.push(n.nodeValue.trim());
    }
    if (parts.length) text = parts.join(' ');
  }
  return collapseRepeat(text);
}

/**
 * The popup with its buttons read as people read them, and classified again where that changed the label.
 * With words, a button autoconsent reads as "other" whose label is in our own settings list (a bare
 * "Manage", "Gérer", "Verwalten") counts as a settings button.
 */
function relabel(popup, words) {
  const lang = pageLang();
  let changed = false;
  const buttons = popup.buttons.map((b) => {
    const text = buttonLabel(b);
    let kind = text === b.text ? b.regexClassification || classifyButtonTextRegex(text) : classifyButtonTextRegex(text);
    if (kind === 'other' && words && matchesExact(text, words, 'settings', lang) && !isNeverClick(text, words, lang)) kind = 'settings';
    if (text === b.text && kind === (b.regexClassification || classifyButtonTextRegex(b.text))) return b;
    changed = true;
    return { ...b, rawText: b.text, text, regexClassification: kind };
  });
  return changed ? { ...popup, buttons, relabelled: true } : popup;
}

/** Consent popups the heuristic can see, with their buttons classified (see relabel). */
export function findConsentPopups(words, candidates = getPotentialPopups(200, true)) {
  return candidates
    .filter((p) => p.text && hasHeuristicPatterns(p.text.trim(), 'popup'))
    .map((p) => relabel(p, words));
}

/** Accessible names on a popup: its own, its dialog ancestor's, or a dialog inside it. */
function popupNames(el) {
  const out = [];
  const add = (node) => {
    if (!node) return;
    for (const a of ['aria-label', 'title']) {
      const v = node.getAttribute(a);
      if (v) out.push(v);
    }
    const by = node.getAttribute('aria-labelledby');
    if (by) for (const id of by.split(/\s+/)) out.push(node.ownerDocument.getElementById(id)?.textContent || '');
  };
  add(el);
  add(el.parentElement?.closest('[role="dialog"], [role="alertdialog"], dialog'));
  add(el.querySelector('[role="dialog"], [role="alertdialog"], dialog'));
  return out;
}

/** What the page's code calls a button. */
const codeNames = (el) => [el.id, el.getAttribute('class'), el.getAttribute('name'), ...Object.values(el.dataset || {})];

const kindOf = (b) => b.regexClassification || classifyButtonTextRegex(b.text);

/**
 * A consent popup with a reject button that autoconsent's own heuristic will not press, as
 * { popup, button, why }, or null. Three cases:
 *   - 'relabelled': consent text, but the reject button's label only reads as reject once hidden
 *     duplicate text is dropped (roll-over buttons, habitat.cc);
 *   - 'labelled': text autoconsent's patterns miss, but the popup is named "cookies" / "consent" and
 *     offers a plain reject / accept choice (see shared/consent-label.js; mattered.com);
 *   - 'named': consent text and no reject label, but exactly one button with an unclear label is named reject in
 *     the page's code ("Close", id "consent-reject-all"; filfan.com).
 * Popups autoconsent can already act on (consent text and a reject button as it reads them) are left to it,
 * unless plain is set: once it has found a consent tool it no longer looks for other banners. skip: buttons
 * already pressed on this page.
 */
export function findOwnRejectPopup(words, candidates = getPotentialPopups(200, true), { skip = null, plain = false } = {}) {
  const lang = pageLang();
  for (const raw of candidates) {
    const text = raw.text?.trim();
    if (!text) continue;
    const consentText = hasHeuristicPatterns(text, 'popup');
    const isPlain = consentText && raw.buttons.some((b) => kindOf(b) === 'reject');
    if (isPlain && !plain) continue; // autoconsent handles it
    const p = relabel(raw);
    const kinds = p.buttons.map(kindOf);
    let why = null;
    if (isPlain) why = 'plain';
    else if (consentText && p.relabelled && kinds.includes('reject')) why = 'relabelled';
    else if (!consentText && isLabelledConsentPopup({ names: popupNames(p.element), text, buttonKinds: kinds })) why = 'labelled';
    if (!why && consentText && !kinds.includes('reject')) {
      const named = p.buttons.filter((b) => kindOf(b) === 'other' && !isNeverClick(b.text, words, lang) && isNamedReject(codeNames(b.element)));
      if (named.length === 1 && !skip?.has(named[0].element)) return { popup: p, button: named[0], why: 'named' };
    }
    if (!why) continue;
    const button = p.buttons.find((b) => kindOf(b) === 'reject' && !isNeverClick(b.text, words, lang));
    if (button && !skip?.has(button.element)) return { popup: p, button, why };
  }
  return null;
}

/** A consent popup with a settings button and no reject button, or null. */
export function findSettingsOnlyPopup(words, popups = findConsentPopups(words)) {
  return (
    popups.find((p) => {
      const kinds = p.buttons.map((b) => b.regexClassification || classifyButtonTextRegex(b.text));
      return !kinds.includes('reject') && kinds.includes('settings');
    }) || null
  );
}

/** A consent popup with an "only necessary" button from our own list, as { popup, button }, or null. */
export function findRejectWordPopup(words, popups = findConsentPopups(words)) {
  const lang = pageLang();
  for (const p of popups) {
    const button = p.buttons.find((b) => matchesExact(b.text, words, 'reject', lang) && !isNeverClick(b.text, words, lang));
    if (button) return { popup: p, button };
  }
  return null;
}

/** The Bear's own reject step: press that button and check the popup closes. */
export async function declineViaRejectWords(found) {
  click(found.button.element);
  return (await waitClosed([found.popup.element], 1500)) ? { ok: true, step: 'rejected-words' } : { ok: false, step: 'not-closed' };
}

const TOGGLE_SEL = 'input[type="checkbox"], [role="switch"], [role="checkbox"]';

// Switches that are plain buttons and say their state only in the label: Framer's cookie banner has
// "Toggle for Analytics is enabled", in English whatever the site's language (salla.com).
const LABEL_TOGGLE = /^(?:toggle|switch)\b.*\b(enabled|disabled|on|off)$/i;

function labelToggles(root) {
  return [...root.querySelectorAll('button[aria-label]')].filter((b) => !b.matches(TOGGLE_SEL) && LABEL_TOGGLE.test(b.getAttribute('aria-label').trim()));
}

const isLabelToggleOn = (b) => /^(enabled|on)$/i.test(b.getAttribute('aria-label').trim().match(LABEL_TOGGLE)[1]);

/** The text that names a toggle: its label, aria label, or the nearest row that holds only this toggle. */
function toggleLabel(el) {
  const doc = el.ownerDocument;
  const parts = [el.getAttribute('aria-label') || '', el.getAttribute('title') || ''];
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    for (const id of labelledBy.split(/\s+/)) parts.push(doc.getElementById(id)?.innerText || '');
  }
  if (el.id) {
    const lab = doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lab) parts.push(lab.innerText || '');
  }
  const wrap = el.closest('label');
  if (wrap && wrap.querySelectorAll(TOGGLE_SEL).length === 1) parts.push(wrap.innerText || '');
  if (!parts.join('').trim()) {
    let node = el.parentElement;
    for (let i = 0; node && i < 4; i++, node = node.parentElement) {
      if (node.querySelectorAll(TOGGLE_SEL).length > 1) break;
      const text = (node.innerText || '').trim();
      if (text) {
        if (text.length < 160) parts.push(text);
        break;
      }
    }
  }
  return parts.join(' ');
}

/** Optional toggles that are on, inside root. */
export function findOnToggles(root, words, lang) {
  const out = [];
  const isLocked = (el) =>
    el.disabled || el.required || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-readonly') === 'true';
  for (const el of root.querySelectorAll('input[type="checkbox"]')) {
    if (!el.checked || isLocked(el)) continue;
    if (containsWord(toggleLabel(el), words, 'required', lang)) continue;
    out.push(el);
  }
  for (const el of root.querySelectorAll('[role="switch"][aria-checked="true"], [role="checkbox"][aria-checked="true"]')) {
    if (el instanceof HTMLInputElement) continue; // handled above
    if (isLocked(el)) continue;
    if (containsWord(toggleLabel(el), words, 'required', lang)) continue;
    out.push(el);
  }
  for (const el of labelToggles(root)) {
    if (!isLabelToggleOn(el) || isLocked(el)) continue;
    if (containsWord(toggleLabel(el), words, 'required', lang)) continue;
    out.push(el);
  }
  return out;
}

function countToggles(root) {
  return root.querySelectorAll(TOGGLE_SEL).length + labelToggles(root).length;
}

/** The settings layer after "Manage" was pressed: a dialog with toggles. */
function findSettingsLayer(original) {
  const candidates = [];
  if (original?.isConnected) candidates.push(original);
  for (const p of findConsentPopups()) candidates.push(p.element);
  for (const el of document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')) candidates.push(el);
  return candidates.filter((el) => isElementVisible(el) && countToggles(el) > 0).sort((a, b) => countToggles(b) - countToggles(a))[0] || null;
}

function click(el) {
  try {
    el.click();
    return true;
  } catch {
    return false;
  }
}

/**
 * Run the settings-layer step. Resolves to { ok, step } where step is the last step reached,
 * for diagnostics: 'no-popup' | 'no-settings' | 'no-layer' | 'no-save' | 'not-closed' | 'rejected' | 'saved'.
 */
export async function declineViaSettings(words, { timeout = 4000 } = {}) {
  const lang = pageLang();
  const popup = findSettingsOnlyPopup(words);
  if (!popup) return { ok: false, step: 'no-popup' };

  const settingsBtn = popup.buttons.find(
    (b) => (b.regexClassification || classifyButtonTextRegex(b.text)) === 'settings' && !isNeverClick(b.text, words, lang),
  );
  if (!settingsBtn) return { ok: false, step: 'no-settings' };

  click(settingsBtn.element);

  // wait for the settings layer to render
  let layer = null;
  const until = Date.now() + Math.min(timeout, 2500);
  while (!layer && Date.now() < until) {
    await sleep(150);
    layer = findSettingsLayer(popup.element);
  }
  if (!layer) return { ok: false, step: 'no-layer' };

  const buttons = getButtonData(layer).map((b) => ({ ...b, text: buttonLabel(b) }));
  // some layers have a real "Reject all" once opened
  const reject = buttons.find((b) => classifyButtonTextRegex(b.text) === 'reject' && !isNeverClick(b.text, words, lang));
  if (reject) {
    click(reject.element);
    return (await waitClosed([layer, popup.element], 1500)) ? { ok: true, step: 'rejected' } : { ok: false, step: 'not-closed' };
  }

  // autoconsent reads "Save my choices" as accept, so the save button is found with our own word list.
  const save = buttons.find((b) => matchesExact(b.text, words, 'save', lang) && !isNeverClick(b.text, words, lang));
  if (!save) return { ok: false, step: 'no-save' };

  for (const t of findOnToggles(layer, words, lang)) {
    click(t);
    await sleep(30);
  }
  // a toggle that is still on after a click (custom widgets) gets one more try through its label
  for (const t of findOnToggles(layer, words, lang)) {
    const lab = t.closest('label') || (t.id && document.querySelector(`label[for="${CSS.escape(t.id)}"]`));
    if (lab) click(lab);
  }
  // frameworks may redraw a switch a moment after the click
  for (let i = 0; i < 5 && findOnToggles(layer, words, lang).length > 0; i++) await sleep(100);
  if (findOnToggles(layer, words, lang).length > 0) return { ok: false, step: 'toggles-stuck' };

  click(save.element);
  return (await waitClosed([layer, popup.element], 1500)) ? { ok: true, step: 'saved' } : { ok: false, step: 'not-closed' };
}

async function waitClosed(elements, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await sleep(150);
    if (elements.every((el) => !el || !el.isConnected || !isElementVisible(el))) return true;
  }
  return false;
}
