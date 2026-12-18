// Site reports. Only the hostname, the reason, the note and banner details are sent; never the URL.
// A failed report is kept and retried once on the next browser start, then dropped.

import { API_BASE, REPORT_URL } from '../shared/config.js';

const REASONS = new Set(['banner_still_showing', 'page_broken', 'other']);

export function buildReport({ hostname, reason, note, mode, rulesVersion, diag }) {
  return {
    hostname,
    reason: REASONS.has(reason) ? reason : 'other',
    note: String(note || '').slice(0, 280),
    extensionVersion: chrome.runtime.getManifest().version,
    mode,
    diagnostics: {
      rulesVersion,
      cmp: diag?.cmp || null,
      step: diag?.step || null,
      lifecycle: diag?.lifecycle || null,
      ladder: diag?.ladder || null,
      inFrame: !!diag?.inFrame,
      lang: String(diag?.lang || '').slice(0, 16),
      status: diag?.status || null,
    },
  };
}

async function post(report) {
  if (!API_BASE) throw new Error('no report endpoint configured');
  const res = await fetch(REPORT_URL, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export async function sendReport(report) {
  try {
    await post(report);
    return true;
  } catch {
    const { pendingReports = [] } = await chrome.storage.local.get('pendingReports');
    pendingReports.push(report);
    await chrome.storage.local.set({ pendingReports: pendingReports.slice(-20) });
    return false;
  }
}

export async function retryPendingReports() {
  const { pendingReports = [] } = await chrome.storage.local.get('pendingReports');
  if (!pendingReports.length) return;
  await chrome.storage.local.remove('pendingReports'); // one retry only
  await Promise.allSettled(pendingReports.map(post));
}
