import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { normalizeHostname, hostnameFromUrl, isAllowed, isRestrictedUrl } from '../src/shared/hostname.js';
import { verifyEnvelope, compareVersions, validatePack, inRollout } from '../src/shared/rulepack.js';
import { mergeWords, matchesExact, containsWord, normalizeText, DEFAULT_WORDS } from '../src/shared/words.js';

test('normalizeHostname', () => {
  assert.equal(normalizeHostname('Example.com'), 'example.com');
  assert.equal(normalizeHostname('https://www.example.com/path?q=1'), 'example.com');
  assert.equal(normalizeHostname('news.example.co.uk:8080'), 'news.example.co.uk');
  assert.equal(normalizeHostname('bücher.example'), 'xn--bcher-kva.example');
  assert.equal(normalizeHostname('  www.EXAMPLE.org.  '), 'example.org');
  assert.equal(normalizeHostname('not a site'), null);
  assert.equal(normalizeHostname('example'), null);
  assert.equal(normalizeHostname(''), null);
  assert.equal(normalizeHostname('javascript:alert(1)'), null);
  assert.equal(normalizeHostname('user:pw@example.com'), null);
});

test('hostnameFromUrl and isRestrictedUrl', () => {
  assert.equal(hostnameFromUrl('https://www.example.com/a'), 'example.com');
  assert.equal(hostnameFromUrl('chrome://extensions'), null);
  assert.ok(isRestrictedUrl('chrome://settings'));
  assert.ok(isRestrictedUrl('https://chromewebstore.google.com/detail/x'));
  assert.ok(!isRestrictedUrl('https://example.com'));
});

test('isAllowed matches subdomains, not look-alikes', () => {
  const sites = ['example.com'];
  assert.ok(isAllowed('example.com', sites));
  assert.ok(isAllowed('news.example.com', sites));
  assert.ok(!isAllowed('badexample.com', sites));
  assert.ok(!isAllowed('example.com.evil.net', sites));
});

test('compareVersions', () => {
  assert.equal(compareVersions('2026.12.16.905', '2026.12.16.1343'), -1);
  assert.equal(compareVersions('0.1.0', '0.1'), 0);
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
});

function makeEnvelope(pack, privateKey) {
  const payload = JSON.stringify(pack);
  return { keyId: 'k1', payload, sig: sign(null, Buffer.from(payload), privateKey).toString('base64') };
}

test('verifyEnvelope accepts a good pack and rejects tampering', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
  const pack = { format: 1, version: '2026.12.16.1', rolloutPercent: 50, extraRules: [], killList: ['x'] };
  const env = makeEnvelope(pack, privateKey);
  assert.deepEqual(await verifyEnvelope(env, pub), pack);

  const tampered = { ...env, payload: env.payload.replace('"x"', '"y"') };
  await assert.rejects(verifyEnvelope(tampered, pub), /bad signature/);

  const other = generateKeyPairSync('ed25519');
  const otherPub = Buffer.from(other.publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
  await assert.rejects(verifyEnvelope(env, otherPub), /bad signature/);
  await assert.rejects(verifyEnvelope(env, ''), /no public key/);

  const bad = makeEnvelope({ format: 2, version: '1' }, privateKey);
  await assert.rejects(verifyEnvelope(bad, pub), /unsupported format/);
});

test('validatePack and rollout', () => {
  assert.equal(validatePack({ format: 1, version: '1', rolloutPercent: 101 }), 'bad rolloutPercent');
  assert.equal(validatePack({ format: 1, version: '1', killList: [1] }), 'bad killList');
  assert.equal(validatePack({ format: 1, version: '1' }), null);
  assert.ok(inRollout({ rolloutPercent: 10 }, 9));
  assert.ok(!inRollout({ rolloutPercent: 10 }, 10));
  assert.ok(inRollout({}, 99));
});

test('word matching', () => {
  const words = mergeWords({ save: { fi: ['Tallenna valinnat'] }, bogus: { en: ['x'] } });
  assert.ok(matchesExact('Save my choices', words, 'save', 'en'));
  assert.ok(matchesExact('  SAVE MY CHOICES ✓ ', words, 'save', 'en'));
  assert.ok(matchesExact('Tallenna valinnat', words, 'save', 'fi'));
  assert.ok(!matchesExact('Accept all', words, 'save', 'en'));
  assert.ok(containsWord('Strictly necessary cookies', words, 'required', 'en'));
  assert.ok(!containsWord('Advertising cookies', words, 'required', 'en'));
  assert.equal(normalizeText('İSTANBUL', 'tr'), 'istanbul');
  assert.ok(!('bogus' in words));
  // defaults are not mutated by merging
  assert.ok(!DEFAULT_WORDS.save.fi);
});

test('no save word is an accept-all phrase', () => {
  const never = Object.values(DEFAULT_WORDS.never).flat().map((w) => normalizeText(w));
  for (const w of Object.values(DEFAULT_WORDS.save).flat()) assert.ok(!never.includes(normalizeText(w)), w);
});

test('isLabelledConsentPopup: home-made banners named "cookies" or "consent"', async () => {
  const { isLabelledConsentPopup, headingLine } = await import('../src/shared/consent-label.js');
  const mattered = {
    names: ['Cookie consent'],
    text: 'Cookies & Privacy\nWe’d like to use analytics and marketing tools (Google Analytics, HubSpot) to understand how visitors use our site.\nDecline\nAllow',
    buttonKinds: ['reject', 'accept'],
  };
  assert.ok(isLabelledConsentPopup(mattered));
  assert.ok(isLabelledConsentPopup({ ...mattered, names: [] }), 'the heading line alone names it');
  assert.ok(isLabelledConsentPopup({ ...mattered, text: mattered.text.replace('Cookies & Privacy', 'Privacy') }), 'the aria-label alone names it');
  assert.equal(headingLine('\n  Cookies & Privacy \nbody'), 'Cookies & Privacy');
  // not about cookies
  assert.ok(!isLabelledConsentPopup({ names: ['Newsletter'], text: 'Stay in the loop\nWeekly deals.\nDecline\nAccept', buttonKinds: ['reject', 'accept'] }));
  // no reject button, or no accept button: not a plain choice
  assert.ok(!isLabelledConsentPopup({ ...mattered, buttonKinds: ['accept', 'settings'] }));
  assert.ok(!isLabelledConsentPopup({ ...mattered, buttonKinds: ['reject', 'other'] }));
  // too many buttons, or too much text, to be a banner
  assert.ok(!isLabelledConsentPopup({ ...mattered, buttonKinds: ['reject', 'accept', 'other', 'other', 'other', 'other', 'other'] }));
  assert.ok(!isLabelledConsentPopup({ ...mattered, text: mattered.text + ' x'.repeat(1000) }));
  // a long first line is body copy, not a heading
  assert.ok(!isLabelledConsentPopup({ names: [], text: 'We use a few cookies-free analytics tools to understand how visitors use our site and improve it.\nDecline\nAllow', buttonKinds: ['reject', 'accept'] }));
});

test('collapseRepeat: roll-over button labels read once', async () => {
  const { collapseRepeat } = await import('../src/shared/consent-label.js');
  assert.equal(collapseRepeat('No thanks\nNo thanks'), 'No thanks');
  assert.equal(collapseRepeat('No thanksNo thanks'), 'No thanks');
  assert.equal(collapseRepeat('Reject all Reject all'), 'Reject all');
  assert.equal(collapseRepeat('  Reject  all '), 'Reject all');
  assert.equal(collapseRepeat('Reject\nall'), 'Reject all');
  assert.equal(collapseRepeat('Bye bye'), 'Bye bye', 'only an exact repeat collapses');
  assert.equal(collapseRepeat('No'), 'No');
  assert.equal(collapseRepeat(''), '');
});

test('settings words: bare "Manage" buttons', () => {
  const words = mergeWords();
  assert.ok(matchesExact('Manage', words, 'settings', 'en'));
  assert.ok(matchesExact('Gérer', words, 'settings', 'fr'));
  assert.ok(matchesExact('Verwalten', words, 'settings', 'de'));
  assert.ok(!matchesExact('Learn more', words, 'settings', 'en'));
  assert.ok(!matchesExact('Accept all', words, 'settings', 'en'));
});

test('isNamedReject: what the page code calls a button', async () => {
  const { isNamedReject } = await import('../src/shared/consent-label.js');
  assert.ok(isNamedReject(['consent-reject-all', 'ff-btn ff-btn-ghost']));
  assert.ok(isNamedReject(['btnRejectAll']));
  assert.ok(isNamedReject(['', 'cookie__decline']));
  assert.ok(isNamedReject(['denyall']));
  assert.ok(!isNamedReject(['banner-close', 'btn btn-ghost']));
  assert.ok(!isNamedReject(['consent-accept-all']));
  assert.ok(!isNamedReject(['accept-or-reject']), 'names both: unclear');
  assert.ok(!isNamedReject(['rejected-items']));
  assert.ok(!isNamedReject([undefined, null, '']));
});
