// "Reject all" on some banners only refuses consent: purposes and vendors relying on "legitimate interest"
// stay on. For the three banner companies where that depends on the site, object to those as well.
//
// The saved choice (the ad industry's TCF record on the page) says whether anything is left, so sites whose
// reject button already covers it take no extra steps. The site's own reject button is always the fallback.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(test, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const found = test();
    if (found) return found;
  }
  return null;
}

const visible = (el) => !!el?.checkVisibility();

/** Keep a settings panel that we opened ourselves out of sight while we use it. */
async function outOfSight(selector, steps) {
  const style = document.createElement('style');
  style.textContent = `${selector} { opacity: 0 !important; pointer-events: none !important; }`;
  document.documentElement.append(style);
  try {
    await steps();
  } finally {
    style.remove();
  }
}

// OneTrust: every purpose and vendor in the settings panel has an "Object to Legitimate Interests" button.
async function objectOnOneTrust() {
  const pc = () => document.querySelector('#onetrust-pc-sdk');
  const pressAll = (within) => document.querySelectorAll(`${within} .ot-obj-leg-btn-handler.ot-inactive-leg-btn`).forEach((b) => b.click());
  const open = document.querySelector('#onetrust-pc-btn-handler');
  if (!open || !pc()?.querySelector('.ot-obj-leg-btn-handler')) return;
  await outOfSight('#onetrust-consent-sdk', async () => {
    open.click();
    if (!(await until(() => visible(pc()), 2000))) return;
    await sleep(300);
    // Vendors first: going through their list after the purposes loses the vendors' answers.
    const vendors = pc().querySelector('.category-vendors-list-handler');
    vendors?.click();
    if (vendors && (await until(() => pc().querySelector('#ot-ven-lst li'), 3000))) {
      await sleep(300);
      pressAll('#ot-ven-lst');
      pc().querySelector('#ot-pc-lst .back-btn-handler')?.click();
      await sleep(400);
    }
    pressAll('#onetrust-pc-sdk');
    pc().querySelector('.save-preference-btn-handler')?.click();
    if (await until(() => !visible(pc()), 3000)) return;
    pc().querySelector('#close-pc-btn-handler')?.click();
    await until(() => !visible(pc()), 1000);
  });
}

// InMobi (Quantcast): "Legitimate interest" is a second screen of the settings, with its own "Object all".
async function objectOnInMobi(evalOnPage) {
  const ui = () => document.querySelector('#qc-cmp2-ui');
  const first = (selector) => ui()?.querySelector(selector);
  await outOfSight('#qc-cmp2-container', async () => {
    await evalOnPage('BNC_REOPEN_TCF');
    if (!(await until(() => visible(ui()), 3000))) return;
    await sleep(300);
    if (!first('.qc-cmp2-footer-links')) first('#more-options-btn, .qc-cmp2-summary-buttons button[mode="secondary"]')?.click();
    // the footer links are "Partners" and "Legitimate interest", in that order
    const tab = await until(() => first('#legitimate-interest, .qc-cmp2-footer-links button:nth-of-type(2)'), 2000);
    tab?.click();
    await sleep(500);
    // the header links are "Object all" and "Accept all", in that order
    if (tab) first('#reject-all-btn, .qc-cmp2-header-links button:first-of-type')?.click();
    await sleep(300);
    if (visible(ui())) first('.qc-cmp2-buttons-desktop > button[mode="primary"], #save-and-exit')?.click();
    await until(() => !visible(ui()), 2000);
  });
}

/** The two that answer first, then object to what the saved choice shows is still on. */
function thenObject(rule, object, evalOnPage) {
  const reject = rule.optOut.bind(rule);
  rule.optOut = async () => {
    const ok = await reject();
    if (!ok) return ok;
    try {
      await sleep(500); // the choice is saved a moment after the click
      if ((await evalOnPage('BNC_TCF_STATE'))?.legitimateInterests) await object(evalOnPage);
    } catch {
      // consent is already refused, which is what counts
    }
    return ok;
  };
}

/** Sourcepoint takes its message away once answered, so go through the settings, whose reject button covers both. */
function objectOnSourcepoint(rule, evalOnPage) {
  const reject = rule.optOut.bind(rule);
  const oneClick = '.sp_choice_type_SE, .sp_choice_type_13';
  rule.optOut = async () => {
    const settings = document.querySelector('.sp_choice_type_12');
    if (rule.isManagerOpen() || !visible(settings) || ![...document.querySelectorAll(oneClick)].some(visible)) return reject();
    const before = await evalOnPage('BNC_TCF_STATE');
    if (!before?.legitimateInterests) return reject();
    await sleep(500);
    settings.click();
    // The settings open in a frame of their own, where this same script presses "Reject all".
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      if ((await evalOnPage('BNC_TCF_STATE'))?.answered) return false; // that frame reports it
    }
    return reject();
  };
}

export function objectToLegitimateInterest(rules, evalOnPage) {
  for (const rule of rules) {
    if (rule.name === 'Onetrust') thenObject(rule, objectOnOneTrust, evalOnPage);
    else if (rule.name === 'quantcast') thenObject(rule, objectOnInMobi, evalOnPage);
    else if (rule.name === 'Sourcepoint-frame') objectOnSourcepoint(rule, evalOnPage);
  }
}
