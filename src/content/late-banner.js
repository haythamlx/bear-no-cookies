// Banners that appear late. autoconsent looks about 21 times, half a second apart, then stops for the rest of
// the page's life; on a page that is slow and busy (skyscanner's loading screen) those checks are used up before
// the banner is there. It also gives up on a consent tool whose banner takes more than 5 seconds to open.
// After its first full run, keep looking for a while, at a slower pace.
//
// A full look reads the whole page, which is slow on a large one. So each step only asks "is there something
// popup-like on screen that wasn't there before?", which is cheap, and a full look follows when there is.

const STEP_MS = 1000;
const WATCH_MS = 60_000; // time the tab is visible; a background tab may not draw its banner until it is opened
const SECOND_LOOK_MS = 2000; // a new popup may still be fading in or empty at the first look
const FALLBACK_MS = 20_000; // a full look this often anyway, for banners that sit in the page instead of over it

// Where popups sit: corners, edges and centre, as fractions of the window. Plus a line just inside the top and
// bottom edges, for thin bars.
const XS = [0.08, 0.5, 0.92];
const YS = [0.06, 0.35, 0.65, 0.92];
const EDGE_PX = 10;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function whenVisible(doc) {
  if (!doc.hidden) return Promise.resolve();
  return new Promise((resolve) => {
    const onChange = () => {
      if (doc.hidden) return;
      doc.removeEventListener('visibilitychange', onChange);
      resolve();
    };
    doc.addEventListener('visibilitychange', onChange);
  });
}

/** The top element at a point, looking into open shadow roots. */
function hit(doc, x, y) {
  let el = doc.elementFromPoint(x, y);
  while (el?.shadowRoot) {
    const inner = el.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === el) break;
    el = inner;
  }
  return el;
}

/** The popup an element belongs to: its nearest dialog, or ancestor that floats over the page. */
function popupOf(el) {
  for (let n = el; n; n = n.parentElement || n.getRootNode().host) {
    if (n === n.ownerDocument.body || n === n.ownerDocument.documentElement) return null;
    if (n.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]')) return n;
    const { position, zIndex } = getComputedStyle(n);
    if (position === 'fixed' || position === 'sticky' || (position === 'absolute' && Number(zIndex) > 0)) return n;
  }
  return null;
}

/** Returns a function that says whether a popup is on screen that was not there, or not that size, last time. */
function popupSpotter(doc) {
  const seen = new WeakMap();
  return () => {
    const { innerWidth: w, innerHeight: h } = doc.defaultView;
    const ys = [EDGE_PX, ...YS.map((y) => y * h), h - EDGE_PX];
    let found = false;
    for (const el of new Set(XS.flatMap((x) => ys.map((y) => hit(doc, x * w, y))))) {
      const popup = el && popupOf(el);
      if (!popup) continue;
      const size = `${popup.offsetWidth}x${popup.offsetHeight}`;
      if (seen.get(popup) !== size) found = true;
      seen.set(popup, size);
    }
    return found;
  };
}

/**
 * Wrap autoconsent's detection run so that it is followed by single looks when a popup shows up, and after each
 * banner that was answered: a page can have two (its own and Google's), or draw one again.
 *   isWorking: a banner is being answered right now
 *   isOver: stop for good
 *   answers: how many banners have been acted on
 *   lookOurselves: run the Bear's own steps, for when autoconsent stops at a consent tool with no open banner, and
 *     during its first run, which can last minutes on a page that hardly changes
 */
export function watchForLateBanner(consent, { isWorking, isOver, answers, lookOurselves }, { stepMs = STEP_MS, watchMs = WATCH_MS, doc = document } = {}) {
  const detect = consent._start.bind(consent);

  const lookOnce = async () => {
    consent.config.detectRetries = 0;
    consent.state.findCmpAttempts = 1; // autoconsent's heuristic only takes part in even attempts: make this one the second
    const before = answers();
    await detect();
    if (consent.state.lifecycle === 'cmpDetected' && answers() === before) await lookOurselves(false);
  };

  consent._start = async () => {
    let firstRun = true;
    const run = detect();
    run.catch(() => {}).then(() => (firstRun = false));

    const newPopup = popupSpotter(doc);
    newPopup(); // what is there now is being looked at
    let changed = true;
    let look = false;
    let watching = false; // the first run is over
    let secondLookAt = Infinity;
    let answered = answers();
    let end = performance.now() + watchMs;
    let nextFallback = performance.now() + FALLBACK_MS;
    const observer = new MutationObserver(() => (changed = true));
    observer.observe(doc, { subtree: true, childList: true, attributes: true });
    try {
      while (firstRun || performance.now() < end) {
        await sleep(stepMs);
        if (doc.hidden) {
          const hiddenAt = performance.now();
          await whenVisible(doc);
          end += performance.now() - hiddenAt;
        }
        if (isOver()) break;
        if (!firstRun && !watching) {
          watching = true;
          look = true; // once more, for a banner that was still fading in
          end = performance.now() + watchMs;
          nextFallback = performance.now() + FALLBACK_MS;
        }
        if (isWorking()) continue;
        if (answers() !== answered) {
          answered = answers();
          look = !firstRun; // is there another one?
          secondLookAt = performance.now() + SECOND_LOOK_MS;
        }
        if (changed) {
          changed = false;
          if (newPopup()) {
            look = !firstRun; // give autoconsent the first go
            secondLookAt = performance.now() + SECOND_LOOK_MS;
          }
          if (!firstRun && performance.now() >= nextFallback) {
            nextFallback = performance.now() + FALLBACK_MS;
            look = true;
          }
        }
        if (performance.now() >= secondLookAt) {
          look = true;
          secondLookAt = Infinity;
        }
        if (!look) continue;
        look = false;
        if (firstRun) await lookOurselves(true);
        else await lookOnce();
      }
    } finally {
      observer.disconnect();
    }
    return run;
  };
}
