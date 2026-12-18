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
  findRejectWordPopup,
  findOwnRejectPopup,
  findSettingsOnlyPopup,
  isSensitivePage,
} from './ladder.js';
import { showToast, snapshotBanner, shrinkToCorner, fadeInPlace } from './visuals.js';
import { cleanupAfterDecline } from './cleanup.js';
import { hardenWaitForMutation, whenRootPresent } from './safe-dom.js';
import { mergeWords } from '../shared/words.js';

const IS_TOP = window === window.top;
const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);

let consent = null;
let settings = null; // init response from the service worker
let words = null;
let declined = false;
let ladderRan = false;
let snap = null;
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
    if (IS_TOP) {
      const popups = getPotentialPopups(100);
      return popups[0]?.element || null;
    }
  } catch {
    // diagnostics only
  }
  return null;
}

async function onDeclined(cmp, via) {
  if (declined) return;
  declined = true;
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

async function runSettingsRung(trigger) {
  if (!IS_TOP || declined || ladderRan || !settings) return;
  // The page has taken <html> out for a moment: look again once it is back.
  if (!document.documentElement) return whenRootPresent(() => runSettingsRung(trigger));
  try {
    await settingsRung(trigger);
  } catch (e) {
    // A page that changes under us mid-step: give up quietly, leaving the banner as it is.
    reportDiag({ ladder: `error: ${String(e?.message || e).slice(0, 80)}` });
  }
}

async function settingsRung(trigger) {
  if (settings.heuristicOff || isSensitivePage()) {
    reportDiag({ ladder: 'skipped-sensitive' });
    return;
  }
  // Leave anything autoconsent is still working on alone.
  const lc = consent?.state.lifecycle;
  if (['cmpDetected', 'openPopupDetected', 'runningOptOut', 'optOutSucceeded', 'done'].includes(lc) && trigger === 'probe') return;
  const byWords = findRejectWordPopup(words);
  if (byWords) {
    ladderRan = true;
    snap = snapshotBanner(byWords.popup.element);
    const result = await declineViaRejectWords(byWords);
    reportDiag({ ladder: result.step });
    if (result.ok) onDeclined('HEURISTIC-REJECT-WORDS', 'reject-words');
    return;
  }
  // Reject buttons autoconsent's heuristic won't press: home-made banners it doesn't read as a cookie notice
  // ('labelled'), and buttons whose label it misreads because of hidden duplicate text ('relabelled').
  const own = findOwnRejectPopup(words);
  if (own) {
    ladderRan = true;
    snap = snapshotBanner(own.popup.element);
    const result = await declineViaRejectWords(own);
    reportDiag({ ladder: result.step });
    if (result.ok) onDeclined(`HEURISTIC-${own.why.toUpperCase()}`, `reject-${own.why}`);
    return;
  }
  if (!findSettingsOnlyPopup(words)) return;
  ladderRan = true;
  snap = snapshotBanner(findSettingsOnlyPopup(words)?.element);
  const result = await declineViaSettings(words);
  reportDiag({ ladder: result.step });
  if (result.ok) onDeclined('HEURISTIC-SETTINGS', 'settings-layer');
}

function onAutoconsentMessage(msg) {
  switch (msg.type) {
    case 'init':
      return send({ type: 'BNC_INIT', url: location.href, isTop: IS_TOP }).then((resp) => {
        if (!resp || !resp.enabled) return;
        settings = resp;
        words = mergeWords(resp.wordLists);
        consent.receiveMessageCallback({ type: 'initResp', rules: resp.rules, config: resp.config });
        if (IS_TOP) {
          // Probe for banners with only Accept + Settings, which autoconsent's reject heuristic leaves alone.
          const probe = () => setTimeout(() => runSettingsRung('probe'), 2500);
          if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', probe, { once: true });
          else probe();
        }
      });
    case 'eval':
      // Only bundled snippets are ever run; the code string from the rule is never evaluated.
      return send({ type: 'BNC_EVAL', snippetId: msg.snippetId }).then((result) =>
        consent.receiveMessageCallback({ type: 'evalResp', id: msg.id, result: result?.ok ? result.value : false }),
      );
    case 'cmpDetected':
      diag.cmp = msg.cmp;
      return Promise.resolve();
    case 'popupFound':
      diag.cmp = msg.cmp;
      snap = snapshotBanner(findBannerElement(msg.cmp));
      reportDiag({ step: 'popup-found' });
      return send({ type: 'BNC_POPUP', cmp: msg.cmp, isTop: IS_TOP });
    case 'optOutResult':
      reportDiag({ step: msg.result ? 'opt-out-ok' : 'opt-out-failed' });
      if (!msg.result && IS_TOP) setTimeout(() => runSettingsRung('opt-out-failed'), 500);
      return Promise.resolve();
    case 'autoconsentDone':
      // Cosmetic rules only hide a banner; they are switched off, but never count one as a decline.
      if (!msg.isCosmetic) onDeclined(msg.cmp, 'autoconsent');
      return Promise.resolve();
    case 'report': {
      const lc = msg.state?.lifecycle;
      if (lc && lc !== lastLifecycle) {
        lastLifecycle = lc;
        diag.lifecycle = lc;
        if (lc === 'nothingDetected') {
          if (IS_TOP) runSettingsRung('nothing-detected');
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
}
