// Page-side helpers for the ad industry's consent record (TCF), run in the top frame's main world.
// Like autoconsent's snippets, these are fixed functions: nothing from a rule or a page is evaluated.
export const tcfSnippets = {
  /** What the page's saved choice says: how many purposes rely on legitimate interest, and whether it was answered. */
  BNC_TCF_STATE: () =>
    new Promise((resolve) => {
      setTimeout(() => resolve(null), 1000);
      window.__tcfapi?.('addEventListener', 2, (data, ok) => {
        if (!ok || !data) return;
        resolve({
          answered: data.eventStatus === 'useractioncomplete',
          legitimateInterests: Object.values(data.purpose?.legitimateInterests || {}).filter(Boolean).length,
        });
        if (data.listenerId != null) window.__tcfapi('removeEventListener', 2, () => {}, data.listenerId);
      });
    }),
  BNC_REOPEN_TCF: () => {
    window.__tcfapi?.('displayConsentUi', 2, () => {});
    return true;
  },
};
