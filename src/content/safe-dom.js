// Guards for pages that take <html> out of the document for a moment (some apps do while they re-render,
// e.g. engine.tastelabs.com). Without them the content script throws errors that Chrome lists on the
// extension's Errors page, and cookie detection stops for the rest of the page's life.

/** Call fn once the document has a root element again (now, if it has one). */
export function whenRootPresent(fn, doc = document) {
  if (doc.documentElement) return void fn();
  const observer = new MutationObserver(() => {
    if (!doc.documentElement) return;
    observer.disconnect();
    fn();
  });
  observer.observe(doc, { childList: true });
}

/**
 * autoconsent's DomActions.waitForMutation throws synchronously when its selector matches nothing.
 * findCmp calls waitForMutation('html') inside an async function before it can attach a .catch, so a page
 * without <html> at that moment turns into an "Uncaught (in promise) Error: html did not match any
 * elements" and ends detection. Make it wait for any change to the document instead, as it would for <html>.
 */
export function hardenWaitForMutation(domActions, doc = document) {
  const original = domActions.waitForMutation.bind(domActions);
  domActions.waitForMutation = (selector, timeout = 60000) => {
    try {
      return original(selector, timeout);
    } catch {
      return new Promise((resolve, reject) => {
        const observer = new MutationObserver(() => {
          clearTimeout(timer);
          observer.disconnect();
          resolve(true);
        });
        const timer = setTimeout(() => {
          observer.disconnect();
          reject(new Error('Timed out waiting for mutation'));
        }, timeout);
        observer.observe(doc, { subtree: true, childList: true, attributes: true });
      });
    }
  };
}

/**
 * Some of autoconsent's rules hide a banner when it has no way to decline (e.g. "accept or pay" walls) and
 * call that done. The Bear only hides what it has answered: until a rule has pressed something, or run
 * something, its hide steps fail, so the rule fails and the banner stays. Returns { begin, acted }.
 * onActed is called each time a rule has pressed or run something.
 */
export function hideOnlyOnceAnswered(domActions, onActed = () => {}) {
  let answered = false;
  const acted = (ok = true) => {
    if (!ok) return;
    answered = true;
    onActed();
  };
  for (const name of ['click', 'clickElement']) {
    const original = domActions[name].bind(domActions);
    domActions[name] = (...args) => {
      const result = original(...args);
      if (result instanceof Promise) return result.then((ok) => (acted(!!ok), ok));
      acted(!!result);
      return result;
    };
  }
  for (const name of ['hide', 'stylesheet']) {
    const original = domActions[name].bind(domActions);
    domActions[name] = (...args) => answered && original(...args);
  }
  for (const name of ['setStyle', 'addStyle']) {
    const original = domActions[name].bind(domActions);
    domActions[name] = (selector, css) => (answered || !/display:\s*none|visibility:\s*hidden/i.test(css)) && original(selector, css);
  }
  return { begin: () => (answered = false), acted: () => acted() };
}
