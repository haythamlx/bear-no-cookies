// A second way to recognise a consent popup, for home-made banners whose body text autoconsent's
// patterns don't read as a cookie notice (mattered.com: "We'd like to use analytics and marketing
// tools…", titled "Cookies & Privacy", with Decline / Allow). DOM-free so it can be unit tested.
//
// A popup counts when all of these hold:
//   - its name says what it is: the aria-label / aria-labelledby / title, or its first line (the
//     banner's heading), names cookies or consent;
//   - it is short, like a banner, not a page section or a long form;
//   - its buttons are a plain choice: at least one reject button and one accept button, as
//     autoconsent's own classifier reads them, and only a handful of buttons in all.
// The Bear then presses the reject button, never anything else.

const CONSENT_NAME = /(cookie|consent|gdpr|einwilligung|zustimmung|consentement|consentimiento|consenso|toestemming|samtycke|samtykke|zgod)/i;
const MAX_TEXT = 1500;
const MAX_HEADING = 80;
const MAX_BUTTONS = 6;

/** The first non-empty line of a popup's text, if it is short enough to be a heading. */
export function headingLine(text) {
  const first = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean);
  return first && first.length <= MAX_HEADING ? first : '';
}

/**
 * @param {{ names?: string[], text: string, buttonKinds: string[] }} popup
 *   names: accessible names found on the popup element (aria-label, labelledby text, title)
 *   buttonKinds: autoconsent's classification of each button ('reject' | 'accept' | 'settings' | …)
 */
export function isLabelledConsentPopup({ names = [], text, buttonKinds }) {
  const body = String(text || '').trim();
  if (!body || body.length > MAX_TEXT) return false;
  if (!buttonKinds?.length || buttonKinds.length > MAX_BUTTONS) return false;
  if (!buttonKinds.includes('reject') || !buttonKinds.includes('accept')) return false;
  return [...names, headingLine(body)].some((n) => n && CONSENT_NAME.test(n));
}

/**
 * A label that is the same text twice ("No thanks No thanks", "No thanksNo thanks"), as roll-over
 * buttons render it, collapsed to one copy. Anything else is returned trimmed, as it was.
 */
export function collapseRepeat(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1 && lines.every((l) => l === lines[0])) return lines[0];
  for (const sep of [' ', '']) {
    const n = t.length - sep.length;
    if (n > 0 && n % 2 === 0) {
      const half = t.slice(0, n / 2);
      if (half.trim() && t === half + sep + half) return half.trim();
    }
  }
  return t;
}

const REJECT_NAME = /(^| )(reject|decline|deny|refuse)(all|cookies?|consent)?( |$)/;
const ACCEPT_NAME = /(^| )(accept|allow|agree|grant|approve)(all|cookies?|consent)?( |$)/;

/**
 * Whether a button's own names in the page's code (id, class, data attributes) call it the reject button, for
 * labels that don't say so (filfan.com: "Close", id "consent-reject-all").
 */
export function isNamedReject(names) {
  const words = names
    .filter(Boolean)
    .map((n) => String(n).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z]+/g, ' ').trim());
  return words.some((n) => REJECT_NAME.test(n)) && !words.some((n) => ACCEPT_NAME.test(n));
}
