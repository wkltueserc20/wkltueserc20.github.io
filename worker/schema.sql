CREATE TABLE IF NOT EXISTS records (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  milk_type   TEXT,
  time        TEXT NOT NULL,
  timestamp   INTEGER NOT NULL,
  end_ts      INTEGER,
  amount      REAL,
  weight      REAL,
  height      REAL,
  note        TEXT DEFAULT '',
  updated_at  INTEGER NOT NULL,
  is_deleted  INTEGER DEFAULT 0,
  device_name TEXT DEFAULT '',
  sub_type    TEXT DEFAULT '',
  label       TEXT DEFAULT '',
  ingredients TEXT DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_records_updated_at ON records(updated_at);
CREATE INDEX IF NOT EXISTS idx_records_timestamp ON records(timestamp DESC);

-- Apply once before deploying the revision-aware worker. Safe to run again.
CREATE TABLE IF NOT EXISTS sync_versions (
  revision INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id TEXT NOT NULL UNIQUE
);
INSERT OR IGNORE INTO sync_versions(record_id) SELECT id FROM records;
CREATE TRIGGER IF NOT EXISTS sync_insert AFTER INSERT ON records BEGIN
  DELETE FROM sync_versions WHERE record_id = NEW.id;
  INSERT INTO sync_versions(record_id) VALUES(NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS sync_update AFTER UPDATE ON records BEGIN
  DELETE FROM sync_versions WHERE record_id = NEW.id;
  INSERT INTO sync_versions(record_id) VALUES(NEW.id);
END;
