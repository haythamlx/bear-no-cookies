// Per-tab state, kept in chrome.storage.session so it survives the service worker sleeping.
// TabState = { status: "declined" | "nothing" | "paused", declinedOnPage, declinedAt, page, hostname, cmps: [], diag,
//   answering: { cmp, page, at } once a button was pressed, unconfirmed: cmp if the page reloaded before the banner closed }

const key = (tabId) => `tab:${tabId}`;

export async function getTab(tabId) {
  const k = key(tabId);
  return (await chrome.storage.session.get(k))[k] || null;
}

export async function setTab(tabId, state) {
  await chrome.storage.session.set({ [key(tabId)]: state });
}

export async function updateTab(tabId, fn) {
  const next = fn((await getTab(tabId)) || { status: 'nothing', declinedOnPage: 0, hostname: '', cmps: [], diag: {} });
  await setTab(tabId, next);
  return next;
}

export async function removeTab(tabId) {
  await chrome.storage.session.remove(key(tabId));
}

// Loop breaker: decline timestamps per hostname for this browser session.
export async function recordDecline(hostname, now = Date.now()) {
  const k = `loop:${hostname}`;
  const list = ((await chrome.storage.session.get(k))[k] || []).filter((t) => now - t < 10 * 60_000);
  list.push(now);
  await chrome.storage.session.set({ [k]: list });
  return list;
}

export async function recentDeclines(hostname, windowMs, now = Date.now()) {
  const k = `loop:${hostname}`;
  return ((await chrome.storage.session.get(k))[k] || []).filter((t) => now - t < windowMs).length;
}
