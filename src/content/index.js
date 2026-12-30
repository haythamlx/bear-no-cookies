// Content script: runs at document_start in every frame.
//
// The decline ladder, in order, stopping at the first rung that works (none of them ever accepts):
//   1. The CMP's own API (autoconsent eval snippets, run in the page's main world by the service worker)
//   2. A one-click "Reject all" / "Only necessary" button (autoconsent CMP rules, then its reject heuristic,
//      then the Bear's own: "only necessary" words, banners named "cookies"/"consent" that autoconsent's text
//      patterns miss, and reject buttons it misreads because of hidden duplicate label text)
//   3. The settings layer: open "Manage", switch off optional toggles, save (autoconsent rules for known
//      CMPs; ./ladder.js for unknown banners)
// If every rung fails, the banner is left exactly as it is: no hiding, no toast, no badge.

import AutoConsent from '@ac/web';
import { getPotentialPopups } from '@ac/heuristics';
import {
  declineViaSettings,
  declineViaRejectWords,
  findConsentPopups,
  findRejectWordPopup,
  findOwnRejectPopup,
  findSettingsOnlyPopup,
  isSensitivePage,
} from './ladder.js';
import { showToast, snapshotBanner, shrinkToCorner, fadeInPlace, stillShown } from './visuals.js';
import { cleanupAfterDecline } from './cleanup.js';
import { hardenWaitForMutation, hideOnlyOnceAnswered, whenRootPresent } from './safe-dom.js';
import { watchForLateBanner } from './late-banner.js';
import { objectToLegitimateInterest } from './legit-interest.js';
import { mergeWords } from '../shared/words.js';

const IS_TOP = window === window.top;
const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);

let consent = null;
let hiding = null; // lets a rule hide a banner only after it has answered it
let settings = null; // init response from the service worker
let words = null;
let declined = false;
let laddering = false; // our own steps are at work on a banner
let sharedBanner = false; // autoconsent joined in on a banner our own steps were already answering
let confirming = false; // checking that autoconsent's click closed the banner
let answers = 0; // banners acted on, by autoconsent or by us
const MAX_ANSWERS = 4; // a page that keeps bringing banners back is left alone after this many
const pressed = new WeakSet(); // our own steps press a button once
let userClickedAfterDecline = false;
let snap = null;
let lastClosed = null; // the banner autoconsent answered last
let answering = false; // a button was pressed, and the banner isn't known to have closed yet
let lastLifecycle = '';
const diag = { cmp: null, step: null, lifecycle: null, ladder: null };

function reportDiag(extra = {}) {
  Object.assign(diag, extra);
  send({ type: 'BNC_DIAG', isTop: IS_TOP, diag: { ...diag, lang: document.documentElement?.lang || '' } });
}

/** Find the banner element autoconsent just detected, before anything is clicked. */
function findBannerElement(cmpName) {
  try {
    const rule = consent?.rules.find((r) => r.name === cmpName);
    const selectors = rule?.prehideSelectors || [];
    let best = null;
    let bestArea = 0;
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        const area = r.width * r.height;
        if (area > bestArea && getComputedStyle(el).visibility !== 'hidden') {
          best = el;
          bestArea = area;
        }
      }
    }
    if (best) return best;
    // Only something that reads as a cookie notice: the first popup on a page can be its fixed header.
    if (IS_TOP) return findConsentPopups()[0]?.element || null;
  } catch {
    // diagnostics only
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** autoconsent counts a click as done; see that the banner it was for has really gone (or changed) before saying so. */
async function bannerClosed(s, text, ms = 3000) {
  const open = () => s && stillShown(s.el) && (s.el.innerText || '').trim() === text;
  for (const until = Date.now() + ms; open() && Date.now() < until; ) await sleep(100);
  return !open();
}

/**
 * Some sites reload themselves as soon as a banner is answered, before it can be seen to close (adyen.com does
 * after 1 s). So say that an answer is being given; if the page reloads now, the next one checks that the banner
 * stays away, and then reports the decline.
 */
function setAnswering(on, cmp = diag.cmp) {
  if (!on && !answering) return;
  answering = on;
  send({ type: 'BNC_ANSWERING', cmp: on ? cmp : null });
}

/** This page was loaded again by an answer that nobody saw the end of: it counts if the banner stays away. */
async function confirmAfterReload(cmp) {
  if (document.readyState !== 'complete') await Promise.race([new Promise((r) => addEventListener('load', r, { once: true })), sleep(8000)]);
  await sleep(2500);
  if (answers || isWorking()) return;
  declined = true;
  const resp = await send({ type: 'BANNER_DECLINED', cmp, via: 'reloaded', isTop: IS_TOP, hostname: location.hostname });
  if (resp?.showToast) showToast(resp.toastText, resp.closeLabel);
}

/** The first words of a banner, letters only: enough to know it again. */
const opening = (text) => (text || '').replace(/[^\p{L}]/gu, '').slice(0, 80);

async function onAutoconsentDone(cmp) {
  if (sharedBanner) return; // our own steps report this one
  answers++;
  // A second look must not take what this rule leaves in the page for a new banner.
  consent.rules = consent.rules.filter((r) => r.name !== cmp);
  const s = snap;
  confirming = true;
  const closed = !IS_TOP || !s?.text || (await bannerClosed(s, s.text));
  confirming = false;
  if (!closed) {
    answers++; // one more try at most, in case the page wasn't ready for the click
    setAnswering(false);
    reportDiag({ step: 'not-closed' }); // leave the banner as it is
    return;
  }
  snap = s;
  // A banner that fades out slowly, or is redrawn as it closes, can be answered a second time: still one decline.
  const start = opening(s?.text);
  const again = lastClosed && Date.now() - lastClosed.at < 5000 && (!start || !lastClosed.start || start === lastClosed.start);
  lastClosed = { start, at: Date.now() };
  if (!again) await onDeclined(cmp, 'autoconsent');
}

async function onDeclined(cmp, via) {
  declined = true;
  answering = false;
  diag.step = via;
  const resp = await send({ type: 'BANNER_DECLINED', cmp, via, isTop: IS_TOP, hostname: location.hostname });
  // The service worker answers with what to show; subframe declines show their toast in the top frame.
  if (!resp || !IS_TOP) return;
  if (resp.mode === 'minimize') {
    await shrinkToCorner(snap);
    if (resp.showToast) showToast(resp.toastText, resp.closeLabel);
  } else {
    fadeInPlace(snap);
  }
  cleanupAfterDecline(snap?.el);
}

/** Take a copy of the banner for the animation, and its text to tell whether it has gone. */
function takeSnapshot(el) {
  const s = snapshotBanner(el);
  if (s) s.text = (el.innerText || '').trim();
  return s;
}

const RUNNING = ['openPopupDetected', 'runningOptOut'];
const isWorking = () => laddering || confirming || RUNNING.includes(consent?.state.lifecycle);

async function runSettingsRung(trigger) {
  if (!IS_TOP || isWorking() || answers >= MAX_ANSWERS || !settings) return;
  // The page has taken <html> out for a moment: look again once it is back.
  if (!document.documentElement) return whenRootPresent(() => runSettingsRung(trigger));
  laddering = true;
  try {
    await settingsRung(trigger);
  } catch (e) {
    // A page that changes under us mid-step: give up quietly, leaving the banner as it is.
    reportDiag({ ladder: `error: ${String(e?.message || e).slice(0, 80)}` });
  } finally {
    laddering = false;
  }
}

async function settingsRung(trigger) {
  if (settings.heuristicOff || isSensitivePage()) {
    reportDiag({ ladder: 'skipped-sensitive' });
    return;
  }
  // Leave anything autoconsent is still working on alone.
  const lc = consent?.state.lifecycle;
  if (['cmpDetected', 'openPopupDetected', 'runningOptOut', 'optOutSucceeded', 'done'].includes(lc) && ['probe', 'spotted'].includes(trigger)) return;
  // Searching the page is the slow part, so search once for all three steps.
  const candidates = getPotentialPopups(200, true);
  const consentPopups = findConsentPopups(words, candidates);
  const byWords = findRejectWordPopup(words, consentPopups);
  if (byWords && !pressed.has(byWords.button.element)) {
    answers++;
    pressed.add(byWords.button.element);
    snap = takeSnapshot(byWords.popup.element);
    setAnswering(true, 'HEURISTIC-REJECT-WORDS');
    const result = await declineViaRejectWords(byWords);
    reportDiag({ ladder: result.step });
    if (!result.ok) setAnswering(false);
    if (result.ok) await onDeclined('HEURISTIC-REJECT-WORDS', 'reject-words');
    return;
  }
  // Reject buttons autoconsent's heuristic won't press: home-made banners it doesn't read as a cookie notice
  // ('labelled'), and buttons whose label it misreads because of hidden duplicate text ('relabelled').
  const own = findOwnRejectPopup(words, candidates, { skip: pressed, plain: trigger === 'late' });
  if (own) {
    answers++;
    pressed.add(own.button.element);
    snap = takeSnapshot(own.popup.element);
    setAnswering(true, `HEURISTIC-${own.why.toUpperCase()}`);
    const result = await declineViaRejectWords(own);
    reportDiag({ ladder: result.step });
    if (!result.ok) setAnswering(false);
    if (result.ok) await onDeclined(`HEURISTIC-${own.why.toUpperCase()}`, `reject-${own.why}`);
    return;
  }
  const settingsOnly = findSettingsOnlyPopup(words, consentPopups);
  if (!settingsOnly || pressed.has(settingsOnly.element)) return;
  answers++;
  pressed.add(settingsOnly.element);
  snap = takeSnapshot(settingsOnly.element);
  setAnswering(true, 'HEURISTIC-SETTINGS');
  const result = await declineViaSettings(words);
  reportDiag({ ladder: result.step });
  if (!result.ok) setAnswering(false);
  if (result.ok) await onDeclined('HEURISTIC-SETTINGS', 'settings-layer');
}

function onAutoconsentMessage(msg) {
  switch (msg.type) {
    case 'init':
      return send({ type: 'BNC_INIT', url: location.href, isTop: IS_TOP }).then((resp) => {
        if (!resp || !resp.enabled) return;
        settings = resp;
        if (IS_TOP && resp.confirm) confirmAfterReload(resp.confirm);
        words = mergeWords(resp.wordLists);
        consent.receiveMessageCallback({ type: 'initResp', rules: resp.rules, config: resp.config });
        objectToLegitimateInterest(consent.rules, (snippetId) => send({ type: 'BNC_EVAL', snippetId }).then((r) => (r?.ok ? r.value : null)));
        if (IS_TOP) {
          // Probe for banners with only Accept + Settings, which autoconsent's reject heuristic leaves alone.
          const probe = () => setTimeout(() => runSettingsRung('probe'), 2500);
          if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', probe, { once: true });
          else probe();
        }
      });
    case 'eval':
      // Only bundled snippets are ever run; the code string from the rule is never evaluated.
      return send({ type: 'BNC_EVAL', snippetId: msg.snippetId }).then((result) => {
        const value = result?.ok ? result.value : false;
        if (value && consent.state.lifecycle === 'runningOptOut') hiding.acted();
        return consent.receiveMessageCallback({ type: 'evalResp', id: msg.id, result: value });
      });
    case 'cmpDetected':
      diag.cmp = msg.cmp;
      return Promise.resolve();
    case 'popupFound':
      diag.cmp = msg.cmp;
      hiding.begin();
      sharedBanner = laddering;
      if (sharedBanner) return Promise.resolve();
      snap = takeSnapshot(findBannerElement(msg.cmp));
      reportDiag({ step: 'popup-found' });
      return send({ type: 'BNC_POPUP', cmp: msg.cmp, isTop: IS_TOP });
    case 'optOutResult':
      reportDiag({ step: msg.result ? 'opt-out-ok' : 'opt-out-failed' });
      if (!msg.result) setAnswering(false);
      if (!msg.result && IS_TOP) setTimeout(() => runSettingsRung('opt-out-failed'), 500);
      return Promise.resolve();
    case 'autoconsentDone':
      // Cosmetic rules only hide a banner; they are switched off, but never count one as a decline.
      if (!msg.isCosmetic) onAutoconsentDone(msg.cmp);
      return Promise.resolve();
    case 'report': {
      const lc = msg.state?.lifecycle;
      if (lc && lc !== lastLifecycle) {
        lastLifecycle = lc;
        diag.lifecycle = lc;
        if (lc === 'nothingDetected') {
          // a moment later, so the page gets to breathe between autoconsent's search and ours
          if (IS_TOP) setTimeout(() => runSettingsRung('nothing-detected'), 50);
          if (!declined) send({ type: 'NO_BANNER', isTop: IS_TOP, hostname: location.hostname });
        }
      }
      return Promise.resolve();
    }
    default:
      return Promise.resolve();
  }
}

// Messages from the service worker (e.g. "show the toast for a decline that happened in an iframe").
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'BNC_SHOW_TOAST' && IS_TOP) showToast(msg.toastText, msg.closeLabel);
  return false;
});

// Skip about:blank-like documents without a real location.
if (/^https?:$/.test(location.protocol)) {
  consent = new AutoConsent(onAutoconsentMessage);
  hardenWaitForMutation(consent.domActions);
  hiding = hideOnlyOnceAnswered(consent.domActions, () => setAnswering(true));
  // The person's own click on a banner is their answer, not ours.
  document.addEventListener('click', (e) => e.isTrusted && setAnswering(false), true);
  if (IS_TOP) {
    // Once a person clicks after a decline, a banner that opens may be one they asked for: stop looking.
    document.addEventListener('click', (e) => (userClickedAfterDecline ||= e.isTrusted && declined), true);
    watchForLateBanner(consent, {
      isWorking,
      isOver: () => answers >= MAX_ANSWERS || userClickedAfterDecline,
      answers: () => answers,
      lookOurselves: (firstRun) => runSettingsRung(firstRun ? 'spotted' : 'late'),
    });
  }
}
