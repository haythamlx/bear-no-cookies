// What the user sees after a decline: Minimize (shrink + toast, no badge) or Hide (fade in place, no sign).
// The toast lives in a closed shadow root so page CSS can't reach it and it can't reach the page.

import tickSvg from '../assets/icons/toast-tick.svg';
import closeSvg from '../assets/icons/close.svg';

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let fontPromise = null;
function loadToastFont() {
  if (!fontPromise) {
    try {
      // A private family name, so the page's own "Inter" is never touched.
      const face = new FontFace('BNC Inter', `url(${chrome.runtime.getURL('assets/fonts/inter.woff2')}) format("woff2")`, {
        weight: '100 900',
      });
      document.fonts.add(face);
      fontPromise = face.load().catch(() => null);
    } catch {
      fontPromise = Promise.resolve(null);
    }
  }
  return fontPromise;
}

const TOAST_CSS = `
:host { all: initial; }
.toast {
  position: fixed; right: 24px; bottom: 24px; z-index: 2147483647;
  display: flex; align-items: center; gap: 8px;
  height: 44px; box-sizing: border-box; padding: 0 10px 0 8px;
  border-radius: 999px; background: #E9F0E7; border: 1px solid #D9E2D5;
  box-shadow: 0 8px 24px rgba(36,51,43,.16);
  font-family: "BNC Inter", Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 13.5px; font-weight: 600; line-height: 1; color: #1F1A18;
  opacity: 1; transition: opacity 150ms ease-out;
  -webkit-font-smoothing: antialiased;
}
.toast.enter { opacity: 0; }
.toast.leaving { opacity: 0; }
.tick { width: 28px; height: 28px; color: #2F6B4F; display: flex; flex: none; }
.tick svg, .close svg { width: 100%; height: 100%; display: block; }
.close {
  all: unset; box-sizing: border-box; width: 28px; height: 28px; margin-left: 2px;
  display: flex; align-items: center; justify-content: center; border-radius: 999px;
  color: #46534A; cursor: pointer;
}
.close span { width: 14px; height: 14px; display: flex; }
.close:hover { background: rgba(36,51,43,.08); }
.close:focus-visible { outline: 2px solid #24332B; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .toast { transition: none; } }
`;

let currentToast = null;

/** Show the "Cookies declined" toast. Never takes focus. */
export async function showToast(text, closeLabel) {
  if (window !== window.top) return;
  await loadToastFont();
  currentToast?.remove();

  const host = document.createElement('bnc-toast');
  host.style.cssText = 'all: initial !important; position: fixed !important; z-index: 2147483647 !important;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>${TOAST_CSS}</style>
    <div class="toast enter" role="status" aria-live="polite">
      <span class="tick" aria-hidden="true">${tickSvg}</span>
      <span class="label"></span>
      <button class="close" type="button" tabindex="-1"><span aria-hidden="true">${closeSvg}</span></button>
    </div>`;
  const toast = root.querySelector('.toast');
  root.querySelector('.label').textContent = text;
  const closeBtn = root.querySelector('.close');
  closeBtn.setAttribute('aria-label', closeLabel);
  (document.body || document.documentElement).appendChild(host);
  currentToast = host;

  requestAnimationFrame(() => toast.classList.remove('enter'));

  let timer = null;
  let removed = false;
  const remove = (animate) => {
    if (removed) return;
    removed = true;
    clearTimeout(timer);
    if (!animate || reducedMotion()) {
      host.remove();
    } else {
      toast.classList.add('leaving');
      setTimeout(() => host.remove(), 160);
    }
    if (currentToast === host) currentToast = null;
  };
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => remove(true), 3000);
  };
  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', arm);
  closeBtn.addEventListener('click', () => remove(false));
  arm();
}

const STRIP = 'script, iframe, frame, object, embed, video, audio, link, meta, noscript, form';

/** Take a copy of the banner before the decline, so it can still be animated once the CMP removes it. */
export function snapshotBanner(el) {
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 20) return null;
  let clone = null;
  try {
    clone = el.cloneNode(true);
    clone.querySelectorAll(STRIP).forEach((n) => n.remove());
    clone.removeAttribute('id');
  } catch {
    clone = null;
  }
  return { el, rect, clone, parent: el.parentNode, style: getComputedStyle(el) };
}

export function stillShown(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05;
}

function hideForGood(el) {
  el.style.setProperty('visibility', 'hidden', 'important');
  el.style.setProperty('pointer-events', 'none', 'important');
}

/** Minimize mode: the banner shrinks toward the bottom-right corner (250 ms, ease-out). */
export function shrinkToCorner(snap) {
  return new Promise((resolve) => {
    if (!snap) return resolve();
    const reduce = reducedMotion();
    let target = null;
    let isClone = false;

    if (stillShown(snap.el)) {
      target = snap.el;
    } else if (snap.clone && !reduce) {
      const parent = snap.parent && snap.parent.isConnected ? snap.parent : document.body;
      if (!parent) return resolve();
      const c = snap.clone;
      c.setAttribute('aria-hidden', 'true');
      c.inert = true;
      const r = snap.rect;
      c.style.cssText += `;position:fixed !important;left:${r.left}px !important;top:${r.top}px !important;width:${r.width}px !important;height:${r.height}px !important;margin:0 !important;inset:auto !important;left:${r.left}px !important;top:${r.top}px !important;pointer-events:none !important;z-index:2147483646 !important;display:${snap.style.display === 'none' ? 'block' : snap.style.display} !important;visibility:visible !important;opacity:1 !important;transform:none !important;transition:none !important;`;
      parent.appendChild(c);
      target = c;
      isClone = true;
    }
    if (!target) return resolve();

    if (reduce) {
      if (isClone) target.remove();
      else hideForGood(target);
      return resolve();
    }

    const r = target.getBoundingClientRect();
    const dx = window.innerWidth - 24 - (r.left + r.width * 0.75);
    const dy = window.innerHeight - 24 - (r.top + r.height * 0.75);
    target.style.setProperty('transform-origin', 'center center', 'important');
    target.style.setProperty('transition', 'transform 250ms ease-out, opacity 250ms ease-out', 'important');
    // force a style flush before changing the transform
    void target.offsetWidth;
    target.style.setProperty('transform', `translate(${dx}px, ${dy}px) scale(0.5)`, 'important');
    target.style.setProperty('opacity', '0', 'important');
    setTimeout(() => {
      if (isClone) target.remove();
      else hideForGood(target);
      resolve();
    }, 260);
  });
}

/** Hide mode: a banner that was already visible fades out in place (150 ms, no movement). */
export function fadeInPlace(snap) {
  if (!snap || !stillShown(snap.el)) return;
  const el = snap.el;
  if (reducedMotion()) return hideForGood(el);
  el.style.setProperty('transition', 'opacity 150ms ease-out', 'important');
  void el.offsetWidth;
  el.style.setProperty('opacity', '0', 'important');
  setTimeout(() => hideForGood(el), 160);
}
