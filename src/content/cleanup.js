// After a confirmed decline, undo what the banner left behind: scroll locks and dimming overlays.
// Only runs after a decline, and only touches html/body scroll styles and overlays that cover the
// viewport with no content, so a page where no banner was found is never changed.

import { isElementVisible } from '@ac/utils';

function otherModalOpen(except) {
  for (const el of document.querySelectorAll('dialog[open], [aria-modal="true"]')) {
    if (except && (except === el || except.contains?.(el))) continue;
    if (isElementVisible(el)) return true;
  }
  return false;
}

function unlockScroll(el) {
  const cs = getComputedStyle(el);
  if (cs.overflowY === 'hidden' || cs.overflow === 'hidden') {
    el.style.setProperty('overflow', 'visible', 'important');
    el.style.setProperty('overflow-y', el === document.documentElement ? 'auto' : 'visible', 'important');
  }
  // the "position: fixed; top: -Npx" body lock
  if (el === document.body && cs.position === 'fixed') {
    const top = parseInt(el.style.top || cs.top, 10) || 0;
    el.style.setProperty('position', 'static', 'important');
    el.style.removeProperty('top');
    if (top < 0) window.scrollTo(0, -top);
  }
}

function removeDimmers() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  for (const el of document.querySelectorAll('body > div, body > section, body > aside')) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width < vw * 0.9 || r.height < vh * 0.9) continue;
    if ((el.innerText || '').trim().length > 0) continue; // has content: not a dimmer
    if (el.querySelector('img, video, canvas, iframe, input, button, a')) continue;
    const bg = cs.backgroundColor;
    const dim = /rgba?\(/.test(bg) && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
    if (!dim && !(cs.backdropFilter && cs.backdropFilter !== 'none')) continue;
    el.style.setProperty('display', 'none', 'important');
  }
}

export function cleanupAfterDecline(bannerEl) {
  if (window !== window.top) return;
  setTimeout(() => {
    if (otherModalOpen(bannerEl)) return;
    removeDimmers();
    // Only unlock when there is page content below the fold: app-like pages that scroll an inner
    // container keep their overflow: hidden on purpose.
    const contentHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
    if (contentHeight <= window.innerHeight + 50) return;
    unlockScroll(document.documentElement);
    if (document.body) unlockScroll(document.body);
  }, 600);
}
