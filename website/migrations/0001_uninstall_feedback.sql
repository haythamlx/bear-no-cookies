-- Answers from the goodbye page. No IP address, user agent or any identifier is stored.
-- created_at is the day only, so answers can't be matched to an uninstall time.
CREATE TABLE IF NOT EXISTS uninstall_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- where the answer came from, so rows from different forms never mix up in the shared database
  source TEXT NOT NULL DEFAULT 'website-bye',
  created_at TEXT NOT NULL DEFAULT (date('now')),
  reason TEXT CHECK (reason IS NULL OR reason IN ('banners_still_showed', 'site_broke', 'dont_need', 'something_else')),
  note TEXT NOT NULL DEFAULT ''
);
