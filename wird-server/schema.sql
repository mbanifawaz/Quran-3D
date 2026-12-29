CREATE TABLE IF NOT EXISTS reminders (
  endpoint TEXT PRIMARY KEY,   -- the push address the browser gave
  time TEXT NOT NULL,          -- HH:MM on the reader's clock
  tz TEXT NOT NULL,            -- such as Asia/Amman
  next_at INTEGER NOT NULL,    -- minutes since 1970, UTC
  tries INTEGER NOT NULL DEFAULT 0,
  seen INTEGER NOT NULL        -- the day the app last asked, in days since 1970
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS due ON reminders (next_at);
CREATE TABLE IF NOT EXISTS counts (
  name TEXT PRIMARY KEY,       -- 'visits'
  n INTEGER NOT NULL
) WITHOUT ROWID;
