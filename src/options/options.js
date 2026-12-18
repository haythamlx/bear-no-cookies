import { t, localize } from '../shared/i18n.js';
import { normalizeHostname } from '../shared/hostname.js';
import bearContent from '../assets/bear/bear-content.svg';
import bearHappy from '../assets/bear/bear-happy.svg';
import tick from '../assets/icons/toast-tick.svg';
import eyeOff from '../assets/icons/eye-off.svg';

const $ = (id) => document.getElementById(id);

localize();
$('lockup-bear').innerHTML = bearContent;
$('counter-bear').innerHTML = bearHappy;
$('mini-tick').innerHTML = tick;
$('eye-off').innerHTML = eyeOff;
// ---- counter ----
async function renderCounter() {
  const { declinedTotal = 0 } = await chrome.storage.local.get('declinedTotal');
  $('counter').textContent = declinedTotal.toLocaleString();
}

// ---- mode ----
const radios = [...document.querySelectorAll('input[name="mode"]')];
function renderMode(mode) {
  for (const r of radios) {
    r.checked = r.value === mode;
    r.closest('.mode').classList.toggle('selected', r.checked);
  }
}
for (const r of radios) {
  r.addEventListener('change', () => {
    if (!r.checked) return;
    renderMode(r.value);
    chrome.storage.sync.set({ mode: r.value }); // saves at once, no Save button
  });
}

// ---- allowed sites ----
function renderSites(sites) {
  const list = $('site-list');
  list.textContent = '';
  if (!sites.length) {
    const li = document.createElement('li');
    li.innerHTML = '<span class="empty"></span>';
    li.firstChild.textContent = t('noSites');
    list.append(li);
    return;
  }
  for (const host of sites) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.className = 'host';
    span.textContent = host;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.textContent = t('declineAgain');
    btn.setAttribute('aria-label', `${t('declineAgain')}: ${host}`);
    btn.addEventListener('click', async () => {
      const { allowedSites = [] } = await chrome.storage.sync.get('allowedSites');
      await chrome.storage.sync.set({ allowedSites: allowedSites.filter((s) => s !== host) });
      $('add-input').focus();
    });
    li.append(span, btn);
    list.append(li);
  }
}

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('add-input');
  const host = normalizeHostname(input.value);
  if (!host) {
    $('add-error').textContent = t('addSiteError');
    input.setAttribute('aria-invalid', 'true');
    return;
  }
  $('add-error').textContent = '';
  input.removeAttribute('aria-invalid');
  const { allowedSites = [] } = await chrome.storage.sync.get('allowedSites');
  if (!allowedSites.includes(host)) await chrome.storage.sync.set({ allowedSites: [...allowedSites, host] });
  input.value = '';
});
$('add-input').addEventListener('input', () => {
  $('add-error').textContent = '';
  $('add-input').removeAttribute('aria-invalid');
});

// ---- live updates ----
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.allowedSites) renderSites(changes.allowedSites.newValue || []);
  if (area === 'sync' && changes.mode) renderMode(changes.mode.newValue === 'hide' ? 'hide' : 'minimize');
  if (area === 'local' && changes.declinedTotal) renderCounter();
});

(async () => {
  const { mode = 'minimize', allowedSites = [] } = await chrome.storage.sync.get({ mode: 'minimize', allowedSites: [] });
  renderMode(mode === 'hide' ? 'hide' : 'minimize');
  renderSites(allowedSites);
  renderCounter();
})();
