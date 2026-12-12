CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  h TEXT NOT NULL,
  updated TEXT NOT NULL,
  d TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ranking (
  id TEXT PRIMARY KEY,
  updated TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  w INTEGER NOT NULL DEFAULT 0,
  wk TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  important TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- フィードバック（間違いの報告・ご意見）。functions/api.js が最初に使うとき自動で作るので、
-- ここを流し直さなくても動く。site: kagaku / chiri、kind: mistake（問題の間違い）/ bug（不具合）/ feedback（ご意見）
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  checks TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  page TEXT NOT NULL DEFAULT '',
  ua TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_site_kind ON feedback (site, kind, created_at);
CREATE INDEX IF NOT EXISTS feedback_created ON feedback (created_at);
