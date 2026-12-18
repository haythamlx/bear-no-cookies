// Hostname helpers shared by the popup, options page and service worker.

const HOST_RE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/;

/**
 * Normalise what a user typed into a bare hostname.
 * Lower-cases, strips scheme, path, port and a leading "www.", converts IDNs to punycode.
 * Returns null when the input is not a hostname.
 */
export function normalizeHostname(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = `http://${s}`;
  let host;
  try {
    const u = new URL(s);
    if (u.username || u.password) return null;
    host = u.hostname;
  } catch {
    return null;
  }
  host = host.replace(/\.$/, '').replace(/^www\./, '');
  if (!host.includes('.') && host !== 'localhost') return null;
  if (/^\d+(\.\d+){3}$/.test(host)) return host; // IPv4
  return HOST_RE.test(host) ? host : null;
}

/** Hostname of a page URL, without "www.", or null for non-web URLs. */
export function hostnameFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.replace(/\.$/, '').replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** True when host is an allowed site or one of its subdomains. */
export function isAllowed(host, allowedSites) {
  if (!host || !Array.isArray(allowedSites)) return false;
  return allowedSites.some((site) => host === site || host.endsWith(`.${site}`));
}

/** True for URLs where extensions cannot run (chrome://, the Web Store, PDFs...). */
export function isRestrictedUrl(url) {
  if (!url) return true;
  let u;
  try {
    u = new URL(url);
  } catch {
    return true;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return true;
  if (u.hostname === 'chromewebstore.google.com') return true;
  if (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) return true;
  if (u.hostname === 'microsoftedge.microsoft.com' && u.pathname.startsWith('/addons')) return true;
  return false;
}
