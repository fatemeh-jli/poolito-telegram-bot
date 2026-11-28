-- Poolito schema, migration 0001
-- (If you already applied this in Stage 2, do NOT apply it again; this file is identical.)

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id   INTEGER NOT NULL UNIQUE,
  chat_id       INTEGER NOT NULL,
  first_name    TEXT,
  username      TEXT,
  onboarded     INTEGER NOT NULL DEFAULT 0 CHECK (onboarded IN (0,1)),
  created_at    INTEGER NOT NULL
);

CREATE TABLE user_settings (
  user_id                 INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  timezone                TEXT    NOT NULL DEFAULT 'Asia/Tehran',
  allow_negative_balance  INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative_balance IN (0,1)),
  daily_report_enabled    INTEGER NOT NULL DEFAULT 0 CHECK (daily_report_enabled IN (0,1)),
  daily_report_time       TEXT    NOT NULL DEFAULT '21:00',
  last_report_date        TEXT
);

CREATE TABLE opening_balances (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  amount      INTEGER NOT NULL CHECK (amount >= 0 AND amount <= 1000000000000),
  updated_at  INTEGER NOT NULL
);

CREATE TABLE categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT    NOT NULL CHECK (type IN ('income','expense')),
  name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  archived    INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  UNIQUE (user_id, type, name)
);

CREATE TABLE transactions (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type             TEXT    NOT NULL CHECK (type IN ('income','expense')),
  amount           INTEGER NOT NULL CHECK (amount > 0 AND amount <= 1000000000000),
  description      TEXT    CHECK (description IS NULL OR length(description) <= 200),
  category_id      INTEGER REFERENCES categories(id),
  tx_date          TEXT    NOT NULL,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER,
  deleted_at       INTEGER,
  source_update_id INTEGER
);

CREATE INDEX idx_tx_user_date
  ON transactions(user_id, tx_date) WHERE deleted_at IS NULL;
CREATE INDEX idx_tx_user_created
  ON transactions(user_id, created_at DESC);
CREATE UNIQUE INDEX idx_tx_user_update
  ON transactions(user_id, source_update_id) WHERE source_update_id IS NOT NULL;

CREATE TABLE conversation_state (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state       TEXT    NOT NULL,
  data        TEXT    NOT NULL DEFAULT '{}',
  updated_at  INTEGER NOT NULL
);

CREATE TABLE processed_updates (
  update_id    INTEGER PRIMARY KEY,
  received_at  INTEGER NOT NULL
);
