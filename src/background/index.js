// Service worker: owns settings, per-tab state, the counter, rule packs and reports.

import { snippets } from '@ac/eval-snippets';
import { tcfSnippets } from './tcf.js';
import { hostnameFromUrl, isAllowed, isRestrictedUrl, normalizeHostname } from '../shared/hostname.js';
import { LOOP_LIMIT, LOOP_WINDOW_MS, RULE_CHECK_PERIOD_MINUTES } from '../shared/config.js';
import { rulesFor, rulesVersion, checkForPack } from './rules.js';
import { getTab, setTab, updateTab, removeTab, recordDecline, recentDeclines } from './tabs.js';
import { buildReport, sendReport, retryPendingReports } from './reports.js';

const t = (key) => chrome.i18n.getMessage(key);

// ---------- settings and stats ----------

const DEFAULT_SETTINGS = { mode: 'minimize', allowedSites: [] };

export async function getSettings() {
  const s = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return {
    mode: s.mode === 'hide' ? 'hide' : 'minimize',
    allowedSites: Array.isArray(s.allowedSites) ? s.allowedSites : [],
  };
}

async function addAllowedSite(host) {
  const h = normalizeHostname(host);
  if (!h) return null;
  const s = await getSettings();
  if (!s.allowedSites.includes(h)) await chrome.storage.sync.set({ allowedSites: [...s.allowedSites, h] });
  return h;
}

async function removeAllowedSite(host) {
  const s = await getSettings();
  // Removing a site also removes any parent entry that covers it, so the site really is "on" again.
  const next = s.allowedSites.filter((site) => !(host === site || host.endsWith(`.${site}`)));
  await chrome.storage.sync.set({ allowedSites: next });
}

// Serialise counter updates so concurrent declines are never lost.
let statsQueue = Promise.resolve();
function bumpDeclined() {
  statsQueue = statsQueue.then(async () => {
    const { declinedTotal = 0 } = await chrome.storage.local.get('declinedTotal');
    await chrome.storage.local.set({ declinedTotal: declinedTotal + 1 });
  });
  return statsQueue;
}

// Serialise per-tab updates too: several frames report at once.
const tabQueues = new Map();
function withTab(tabId, fn) {
  const prev = tabQueues.get(tabId) || Promise.resolve();
  const next = prev.then(fn, fn);
  tabQueues.set(tabId, next.catch(() => {}));
  return next;
}

// ---------- lifecycle ----------

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') {
    await chrome.storage.local.set({ declinedTotal: 0, installedAt: Date.now() });
  }
  chrome.alarms.create('rule-check', {
    delayInMinutes: 1 + Math.random() * 30,
    periodInMinutes: RULE_CHECK_PERIOD_MINUTES,
  });
});

chrome.runtime.onStartup.addListener(() => {
  retryPendingReports();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'rule-check') {
    // jitter within the hour so installs don't all fetch at once
    setTimeout(() => checkForPack(), Math.random() * 60_000);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  removeTab(tabId);
  tabQueues.delete(tabId);
});

// ---------- messages ----------

const RELOAD_MS = 15_000; // a page that loads again this soon after a decline did so because of it
const pageOf = (url) => (url || '').split(/[?#]/)[0];

async function handleInit(msg, sender) {
  const tabId = sender.tab?.id;
  const url = sender.url || msg.url;
  const host = hostnameFromUrl(sender.tab?.url || url);
  const settings = await getSettings();

  let confirm = null;

  if (msg.isTop && tabId != null) {
    // A new page load in this tab: reset its state. Some sites reload themselves once a banner is answered
    // (e.g. news.sky.com); the decline still stands then, so the popup should still say so.
    const paused = isAllowed(host, settings.allowedSites);
    confirm = await withTab(tabId, async () => {
      const last = await getTab(tabId);
      const reloaded = last?.status === 'declined' && last.page === pageOf(url) && Date.now() - last.declinedAt < RELOAD_MS;
      // It can even do so before the banner was seen to close (e.g. adyen.com). Then the page itself checks.
      const a = last?.answering;
      const unconfirmed = !paused && !reloaded && a?.page === pageOf(url) && Date.now() - a.at < RELOAD_MS ? a.cmp : null;
      const fresh = { status: 'nothing', declinedOnPage: 0, hostname: host || '', diag: {} };
      await setTab(tabId, { ...(reloaded ? last : fresh), ...(paused && { status: 'paused' }), cmps: [], answering: null, unconfirmed });
      return unconfirmed;
    });
    if (confirm) await recordDecline(host); // now rather than once confirmed, so that a site that never stops can't loop
  }

  if (!host || isAllowed(host, settings.allowedSites)) return { enabled: false };

  // Loop breaker: the same banner came back too many times in a short window.
  if ((await recentDeclines(host, LOOP_WINDOW_MS)) >= LOOP_LIMIT) {
    if (tabId != null) await withTab(tabId, () => updateTab(tabId, (s) => ({ ...s, diag: { ...s.diag, loop: true } })));
    return { enabled: false };
  }

  const { rules, killList, siteOverrides, wordLists } = await rulesFor(url, !!msg.isTop);
  const override = Object.entries(siteOverrides).find(([site]) => host === site || host.endsWith(`.${site}`))?.[1] || {};
  if (override.disabled) return { enabled: false };
  const heuristicOff = override.heuristic === false;
  const hide = settings.mode === 'hide';

  return {
    enabled: true,
    confirm,
    mode: settings.mode,
    heuristicOff,
    wordLists,
    rules,
    config: {
      enabled: true,
      autoAction: 'optOut', // never optIn
      disabledCmps: killList,
      enablePrehide: hide,
      prehideTimeout: 3000,
      enableCosmeticRules: false, // cosmetic rules hide a banner without answering it
      enableGeneratedRules: true,
      enableHeuristicDetection: true,
      heuristicMode: heuristicOff ? 'off' : 'reject', // 'reject' only: tier1/tier2 would click Accept
      enableHeuristicHitTest: true,
      detectRetries: 20,
      logs: { lifecycle: false, rulesteps: false, detectionsteps: false, evals: false, errors: false, messages: false, waits: false },
    },
  };
}

async function handleEval(msg, sender) {
  const own = Object.hasOwn(tcfSnippets, msg.snippetId);
  const fn = own ? tcfSnippets[msg.snippetId] : Object.hasOwn(snippets, msg.snippetId) ? snippets[msg.snippetId] : null;
  if (!fn || sender.tab?.id == null) return { ok: false };
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, frameIds: [own ? 0 : (sender.frameId ?? 0)] },
      world: 'MAIN',
      func: fn,
    });
    return { ok: true, value: res?.result };
  } catch {
    return { ok: false };
  }
}

async function handleDeclined(msg, sender) {
  const tabId = sender.tab?.id;
  if (tabId == null) return null;
  const settings = await getSettings();
  const host = hostnameFromUrl(sender.tab.url) || '';

  // One decline per banner per page load, even when several frames or steps report it.
  const counted = await withTab(tabId, async () => {
    const s = (await getTab(tabId)) || { status: 'nothing', declinedOnPage: 0, hostname: host, cmps: [], diag: {} };
    if (s.status === 'paused') return null;
    if (s.cmps.includes(msg.cmp)) return null;
    if (msg.via === 'reloaded' && !s.unconfirmed) return null; // the banner came back
    const next = {
      ...s,
      status: 'declined',
      declinedOnPage: s.declinedOnPage + 1,
      declinedAt: Date.now(),
      page: pageOf(sender.tab.url),
      answering: null,
      unconfirmed: null,
      cmps: [...s.cmps, msg.cmp],
      diag: { ...s.diag, status: 'declined', cmp: msg.cmp, step: msg.via },
    };
    await setTab(tabId, next);
    return next;
  });
  if (!counted) return null;

  await bumpDeclined();
  if (msg.via !== 'reloaded') await recordDecline(host);

  const minimize = settings.mode === 'minimize';
  // No badge on the toolbar icon after a decline (Haytham, Dec 16): the toast is the only sign.

  const toast = { toastText: t('toastDeclined'), closeLabel: t('toastClose') };
  if (!msg.isTop && minimize) {
    // The banner lived in an iframe: show the toast in the top frame.
    chrome.tabs.sendMessage(tabId, { type: 'BNC_SHOW_TOAST', ...toast }, { frameId: 0 }).catch(() => {});
  }
  return { mode: settings.mode, showToast: minimize, ...toast };
}

// A banner is there: if this page was loaded again by an answer, that answer didn't take.
async function handlePopupFound(msg, sender) {
  await withTab(sender.tab.id, () => updateTab(sender.tab.id, (s) => ({ ...s, unconfirmed: null })));
}

// A button on a banner was pressed (or, without a cmp, that came to nothing).
async function handleAnswering(msg, sender) {
  const answering = msg.cmp ? { cmp: msg.cmp, page: pageOf(sender.tab.url), at: Date.now() } : null;
  await withTab(sender.tab.id, () => updateTab(sender.tab.id, (s) => ({ ...s, answering, unconfirmed: null })));
}

async function handleNoBanner(msg, sender) {
  const tabId = sender.tab?.id;
  if (tabId == null || !msg.isTop) return;
  await withTab(tabId, () =>
    updateTab(tabId, (s) => (s.status === 'declined' || s.status === 'paused' ? s : { ...s, status: 'nothing' })),
  );
}

async function handleDiag(msg, sender) {
  const tabId = sender.tab?.id;
  if (tabId == null) return;
  await withTab(tabId, () =>
    updateTab(tabId, (s) => {
      // the top frame's diagnostics win unless a frame found the CMP
      if (!msg.isTop && !msg.diag.cmp) return s;
      return { ...s, diag: { ...s.diag, ...msg.diag, inFrame: !msg.isTop } };
    }),
  );
}

// Popup and options page.
async function handlePopupState(msg) {
  const tab = await chrome.tabs.get(msg.tabId).catch(() => null);
  const url = tab?.url || '';
  const settings = await getSettings();
  if (!tab || isRestrictedUrl(url)) {
    return { state: 'nothing', hostname: hostnameFromUrl(url) || '', canToggle: false, canReport: false };
  }
  const host = hostnameFromUrl(url);
  if (isAllowed(host, settings.allowedSites)) return { state: 'paused', hostname: host, canToggle: true, canReport: true };
  const s = await getTab(msg.tabId);
  return { state: s?.status === 'declined' ? 'declined' : 'nothing', hostname: host, canToggle: true, canReport: true };
}

async function handleSetSiteEnabled(msg) {
  const tab = await chrome.tabs.get(msg.tabId).catch(() => null);
  const host = hostnameFromUrl(tab?.url || '');
  if (!host) return { ok: false };
  if (msg.enabled) {
    await removeAllowedSite(host);
    await withTab(msg.tabId, () => updateTab(msg.tabId, (s) => ({ ...s, status: 'nothing' })));
  } else {
    await addAllowedSite(host);
    await withTab(msg.tabId, () => updateTab(msg.tabId, (s) => ({ ...s, status: 'paused' })));
  }
  // takes effect on the next page load; the tab is not reloaded
  return { ok: true };
}

async function handleSendReport(msg) {
  const tab = await chrome.tabs.get(msg.tabId).catch(() => null);
  const host = hostnameFromUrl(tab?.url || '');
  if (!host) return { ok: true };
  const settings = await getSettings();
  const s = await getTab(msg.tabId);
  const report = buildReport({
    hostname: host,
    reason: msg.reason,
    note: msg.note,
    mode: settings.mode,
    rulesVersion: await rulesVersion(),
    diag: { ...(s?.diag || {}), status: s?.status || null },
  });
  const sent = await sendReport(report);
  return { ok: true, sent };
}

const handlers = {
  BNC_INIT: handleInit,
  BNC_EVAL: handleEval,
  BANNER_DECLINED: handleDeclined,
  NO_BANNER: handleNoBanner,
  BNC_DIAG: handleDiag,
  BNC_POPUP: handlePopupFound,
  BNC_ANSWERING: handleAnswering,
  POPUP_STATE: handlePopupState,
  SET_SITE_ENABLED: handleSetSiteEnabled,
  SEND_REPORT: handleSendReport,
  ADD_ALLOWED_SITE: async (msg) => ({ hostname: await addAllowedSite(msg.hostname) }),
  REMOVE_ALLOWED_SITE: async (msg) => (await removeAllowedSite(msg.hostname), { ok: true }),
  CHECK_RULES_NOW: async () => checkForPack(),
};

// For testing from the service worker console: await bnc.checkRules()
globalThis.bnc = { checkRules: checkForPack };

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = msg && handlers[msg.type];
  if (!handler) return false;
  // Popup and Settings messages are only accepted from the extension's own pages.
  const fromExtensionPage = sender.id === chrome.runtime.id && (sender.url || '').startsWith(chrome.runtime.getURL(''));
  const contentOnly = ['BNC_INIT', 'BNC_EVAL', 'BANNER_DECLINED', 'NO_BANNER', 'BNC_DIAG', 'BNC_POPUP', 'BNC_ANSWERING'];
  if (contentOnly.includes(msg.type) ? fromExtensionPage || !sender.tab : !fromExtensionPage) return false;
  handler(msg, sender).then(sendResponse, () => sendResponse(null));
  return true;
});
