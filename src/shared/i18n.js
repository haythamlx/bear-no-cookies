// All UI text goes through chrome.i18n (English only for now; add _locales/<lang>/ to translate).
export const t = (key, subs) => chrome.i18n.getMessage(key, subs) || key;

/** Fill elements marked data-i18n / data-i18n-placeholder / data-i18n-aria-label. */
export function localize(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of root.querySelectorAll('[data-i18n-aria-label]')) el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel));
  document.documentElement.lang = chrome.i18n.getUILanguage?.() || 'en';
}
