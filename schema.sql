-- SmartCalendar synchronisatie (Cloudflare D1, gratis tier)
-- Pas dit schema eenmalig toe op de database "smartcalendar-sync".
-- De server bewaart alleen versleutelde payloads; zie README.md.

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vaults (
  vault_id TEXT PRIMARY KEY,
  auth_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS items (
  vault_id TEXT NOT NULL,
  id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('event', 'task', 'setting')),
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  payload TEXT NOT NULL,
  seq INTEGER NOT NULL,
  PRIMARY KEY (vault_id, id)
);

CREATE INDEX IF NOT EXISTS idx_items_vault_seq ON items (vault_id, seq);
