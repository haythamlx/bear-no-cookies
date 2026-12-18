// Bear No Cookies website: small progressive enhancements. Every page works without this file.
(() => {
  'use strict';
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // ---------- Add to Chrome button (spec 4.4) ----------
  // Chrome, Edge, Brave, Dia, Opera… (desktop Chromium) can install Chrome extensions.
  function canInstallChromeExtensions() {
    const uad = navigator.userAgentData;
    if (uad) return !uad.mobile && uad.brands.some((b) => /Chromium/i.test(b.brand));
    const ua = navigator.userAgent;
    if (/Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS|EdgiOS/i.test(ua)) return false;
    return /Chrome\/\d|Chromium\/\d|Edg\/\d/.test(ua) && !/Firefox\//.test(ua);
  }

  function setupInstallDialog(storeUrl) {
    const d = document.createElement('dialog');
    d.className = 'install-dialog';
    d.setAttribute('aria-labelledby', 'install-title');
    d.innerHTML = `
      <button class="install-dialog__close" type="button" aria-label="Close"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button>
      <h2 id="install-title">Install on your computer</h2>
      <p>Bear No Cookies works in Chrome, Edge, Brave and Dia on a computer. Copy the link or email it to yourself, then open it there.</p>
      <div class="install-dialog__btns">
        <button class="btn" type="button" data-copy>Copy link</button>
        <a class="btn btn--outline" data-mail>Email it to me</a>
      </div>
      <p class="install-dialog__status" role="status"></p>`;
    document.body.appendChild(d);
    const status = d.querySelector('[role=status]');
    d.querySelector('[data-mail]').href =
      'mailto:?subject=' + encodeURIComponent('Bear No Cookies for Chrome') + '&body=' + encodeURIComponent(storeUrl);
    d.querySelector('.install-dialog__close').addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.querySelector('[data-copy]').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(storeUrl);
        status.textContent = 'Link copied.';
      } catch {
        status.textContent = storeUrl;
      }
    });
    d.addEventListener('close', () => { status.textContent = ''; });
    return d;
  }

  const storeLinks = $$('a[data-store]');
  if (storeLinks.length && !canInstallChromeExtensions() && typeof HTMLDialogElement === 'function') {
    const dialog = setupInstallDialog(storeLinks[0].href);
    for (const a of storeLinks) {
      const label = a.querySelector('[data-store-label]');
      if (label) label.textContent = 'Install on your computer';
      a.setAttribute('aria-haspopup', 'dialog');
      a.addEventListener('click', (e) => { e.preventDefault(); dialog.showModal(); });
    }
  }

  // ---------- How it works stepper (spec 5.3) ----------
  for (const grid of $$('[data-stepper]')) {
    const steps = $$('.step', grid);
    const label = grid.querySelector('[data-stage-label]');
    const scenes = $$('[data-scene]', grid);
    const activate = (n) => {
      for (const s of steps) {
        const on = s.dataset.step === n;
        s.toggleAttribute('data-active', on);
        const btn = s.querySelector('button');
        if (on) btn.setAttribute('aria-current', 'step'); else btn.removeAttribute('aria-current');
      }
      for (const sc of scenes) sc.hidden = sc.dataset.scene !== n;
      if (label) label.textContent = `STEP ${n} OF ${steps.length}`;
    };
    for (const s of steps) {
      const btn = s.querySelector('button');
      s.addEventListener('click', () => activate(s.dataset.step));
      btn.addEventListener('focus', () => activate(s.dataset.step));
    }
  }

  // ---------- Privacy: highlight the current section in the table of contents ----------
  const toc = document.querySelector('[data-toc]');
  if (toc && 'IntersectionObserver' in window) {
    const links = $$('a[href^="#"]', toc);
    const sections = links.map((a) => document.getElementById(a.getAttribute('href').slice(1))).filter(Boolean);
    const setCurrent = (id) => links.forEach((a) => a.setAttribute('aria-current', String(a.getAttribute('href') === '#' + id)));
    setCurrent(sections[0].id);
    const visible = new Set();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? visible.add(e.target) : visible.delete(e.target);
      const first = sections.find((s) => visible.has(s));
      if (first) setCurrent(first.id);
    }, { rootMargin: '0px 0px -60% 0px' });
    sections.forEach((s) => io.observe(s));
  }

  // ---------- Support: open the item the URL points to (e.g. /support#report) ----------
  const openFromHash = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    const el = id && document.getElementById(id);
    if (el && el.tagName === 'DETAILS') el.open = true;
  };
  openFromHash();
  window.addEventListener('hashchange', openFromHash);

  // ---------- Bye: send the answer without leaving the page ----------
  const card = document.querySelector('[data-bye]');
  if (card) {
    const form = card.querySelector('form');
    const thanks = card.querySelector('.bye-thanks');
    const error = card.querySelector('.bye-error');
    const showThanks = () => { card.classList.add('is-sent'); thanks.focus(); };
    if (new URLSearchParams(location.search).has('sent')) card.classList.add('is-sent');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      error.hidden = true;
      const data = new FormData(form);
      const body = new URLSearchParams();
      body.set('reason', data.get('reason') || '');
      body.set('note', data.get('note') || '');
      if (data.get('website')) body.set('website', data.get('website')); // honeypot, only bots fill it
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      try {
        const res = await fetch(form.action, { method: 'POST', body, headers: { Accept: 'application/json' }, credentials: 'omit' });
        if (!res.ok) throw new Error(String(res.status));
        showThanks();
      } catch {
        error.hidden = false;
      } finally {
        button.disabled = false;
      }
    });
  }
})();
