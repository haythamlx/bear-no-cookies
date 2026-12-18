import { t, localize } from '../shared/i18n.js';
import tickIcon from '../assets/icons/status-declined-tick.svg';
import sparkleIcon from '../assets/icons/status-nothing-sparkle.svg';
import pausedIcon from '../assets/icons/status-paused.svg';
import flagIcon from '../assets/icons/flag.svg';
import slidersIcon from '../assets/icons/sliders.svg';
import backIcon from '../assets/icons/back.svg';
import bearHappy from '../assets/bear/bear-happy.svg';
import bearPeek from '../assets/bear/bear-peek.svg';
import bearContent from '../assets/bear/bear-content.svg';

const STATES = {
  declined: { icon: tickIcon, title: 'stateDeclined', bear: bearHappy },
  nothing: { icon: sparkleIcon, title: 'stateNothing', bear: bearPeek },
  paused: { icon: pausedIcon, title: 'statePaused', bear: bearContent },
};

const app = document.getElementById('app');
let tabId = null;
let info = null;

const send = (msg) => chrome.runtime.sendMessage(msg);

function topArea(stateKey, titleKey = STATES[stateKey].title) {
  const s = STATES[stateKey];
  return `
    <section class="top">
      <p class="wordmark" data-i18n="wordmark"></p>
      <div class="status">
        <span class="icon status-icon" aria-hidden="true">${s.icon}</span>
        <h1 class="title" data-i18n="${titleKey}"></h1>
      </div>
      <span class="icon bear" aria-hidden="true">${s.bear}</span>
    </section>`;
}

function renderMain() {
  const on = info.state !== 'paused';
  app.innerHTML = `
    ${topArea(info.state)}
    <section class="bottom">
      <label class="site${info.canToggle ? '' : ' disabled'}">
        <span class="site-text">
          <span class="site-label" id="site-label" data-i18n="${on ? 'siteOn' : 'siteOff'}"></span>
          <span class="site-host"></span>
        </span>
        <span class="switch">
          <input type="checkbox" role="switch" id="site-switch" aria-labelledby="site-label" ${on ? 'checked' : ''} ${info.canToggle ? '' : 'disabled'}>
          <span class="track" aria-hidden="true"><span class="knob"></span></span>
        </span>
      </label>
      <div class="actions">
        <button type="button" class="btn" id="report-btn" ${info.canReport ? '' : 'disabled'}>
          <span class="icon" aria-hidden="true">${flagIcon}</span><span data-i18n="reportSite"></span>
        </button>
        <button type="button" class="btn" id="settings-btn">
          <span class="icon" aria-hidden="true">${slidersIcon}</span><span data-i18n="settings"></span>
        </button>
      </div>
    </section>`;
  localize(app);
  app.querySelector('.site-host').textContent = info.hostname || '';

  const sw = app.querySelector('#site-switch');
  sw.addEventListener('change', async () => {
    const enabled = sw.checked;
    await send({ type: 'SET_SITE_ENABLED', tabId, enabled });
    // On → "Nothing to decline" until the next load; Off → "Paused".
    info = { ...info, state: enabled ? 'nothing' : 'paused' };
    renderMain();
    app.querySelector('#site-switch').focus();
  });
  app.querySelector('#report-btn').addEventListener('click', renderReport);
  app.querySelector('#settings-btn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });
}

function renderReport() {
  app.innerHTML = `
    <section class="top report">
      <div class="report-head">
        <button type="button" class="back" id="back-btn" data-i18n-aria-label="back">
          <span class="icon" aria-hidden="true">${backIcon}</span>
        </button>
        <h1 class="report-title" data-i18n="reportTitle"></h1>
      </div>
      <fieldset class="reasons">
        <legend class="question" data-i18n="reportQuestion"></legend>
        <div class="chips" role="radiogroup">
          <label class="chip"><input type="radio" name="reason" value="banner_still_showing" checked><span data-i18n="reasonBanner"></span></label>
          <label class="chip"><input type="radio" name="reason" value="page_broken"><span data-i18n="reasonBroken"></span></label>
          <label class="chip"><input type="radio" name="reason" value="other"><span data-i18n="reasonOther"></span></label>
        </div>
      </fieldset>
    </section>
    <form class="bottom" id="report-form">
      <label class="visually-hidden" for="note" data-i18n="notePlaceholder"></label>
      <textarea class="note" id="note" rows="1" maxlength="280" autocomplete="off" data-i18n-placeholder="notePlaceholder"></textarea>
      <button type="submit" class="btn btn-primary btn-block" id="send-btn" data-i18n="sendReport"></button>
      <p class="footnote" data-i18n="reportFootnote"></p>
    </form>`;
  localize(app);
  app.querySelector('#back-btn').addEventListener('click', () => {
    renderMain();
    app.querySelector('#report-btn')?.focus();
  });
  app.querySelector('#report-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = app.querySelector('#send-btn');
    btn.disabled = true;
    const reason = app.querySelector('input[name="reason"]:checked')?.value || 'other';
    const note = app.querySelector('#note').value.trim().slice(0, 280);
    // Whatever happens on the network, the user sees "Report sent"; a failed report is retried once later.
    await send({ type: 'SEND_REPORT', tabId, reason, note }).catch(() => null);
    renderSent();
  });
  app.querySelector('input[name="reason"]:checked').focus();
}

function renderSent() {
  app.innerHTML = `
    ${topArea('nothing', 'reportSent')}
    <section class="bottom">
      <div>
        <p class="sent-head" data-i18n="reportThanks"></p>
        <p class="sent-body" data-i18n="reportBody"></p>
      </div>
      <button type="button" class="btn btn-primary btn-block" id="done-btn" data-i18n="done"></button>
    </section>`;
  localize(app);
  const done = app.querySelector('#done-btn');
  done.addEventListener('click', () => window.close());
  done.focus();
}

async function init() {
  localize();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id ?? null;
  info = tabId == null ? { state: 'nothing', hostname: '', canToggle: false, canReport: false } : await send({ type: 'POPUP_STATE', tabId });
  info ||= { state: 'nothing', hostname: '', canToggle: false, canReport: false };
  renderMain();
}

init();
