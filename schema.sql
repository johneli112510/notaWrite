-- D1 holds only what gets queried. The notation itself is a blob in R2.
CREATE TABLE IF NOT EXISTS scores (
  id       TEXT PRIMARY KEY,
  device   TEXT NOT NULL,
  title    TEXT NOT NULL,
  r2_key   TEXT NOT NULL,
  created  INTEGER NOT NULL,
  updated  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS scores_device_updated ON scores (device, updated DESC);
