-- Site reports from the popup. No IP addresses, no full URLs, no user identifiers.
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  hostname TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('banner_still_showing', 'page_broken', 'other')),
  note TEXT NOT NULL DEFAULT '',
  extension_version TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('minimize', 'hide')),
  rules_version TEXT,
  cmp TEXT,
  step TEXT,
  lifecycle TEXT,
  ladder TEXT,
  in_frame INTEGER NOT NULL DEFAULT 0,
  lang TEXT,
  status_seen TEXT,
  -- triage: new -> fixed | known | wontfix | duplicate
  triage TEXT NOT NULL DEFAULT 'new',
  triage_label TEXT
);
CREATE INDEX IF NOT EXISTS reports_host ON reports (hostname, reason);
CREATE INDEX IF NOT EXISTS reports_triage ON reports (triage, created_at);
