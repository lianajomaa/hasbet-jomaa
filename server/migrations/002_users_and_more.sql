-- Jomaa schema v2: users, audit, prices, cash closing, workers, trucks

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','accountant','cashier')),
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE audit_log (
  id        INTEGER PRIMARY KEY,
  at        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username  TEXT NOT NULL DEFAULT '',
  method    TEXT NOT NULL,
  url       TEXT NOT NULL,
  status    INTEGER NOT NULL,
  summary   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX ix_audit_at ON audit_log(at);

-- أسعار اليوم
CREATE TABLE day_prices (
  date    TEXT NOT NULL,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  price   REAL NOT NULL,
  PRIMARY KEY (date, item_id)
);

-- إقفال الصندوق اليومي
CREATE TABLE cash_closings (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL UNIQUE,
  expected   INTEGER NOT NULL,
  counted    INTEGER NOT NULL,
  difference INTEGER NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  username   TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ملف العمال (each worker has an account under 2400)
CREATE TABLE workers (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL DEFAULT '',
  daily_wage INTEGER NOT NULL DEFAULT 0,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  active     INTEGER NOT NULL DEFAULT 1
);

-- الشاحنات والسائقين
CREATE TABLE trucks (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL,            -- رقم اللوحة / اسم الشاحنة
  driver TEXT NOT NULL DEFAULT '',
  phone  TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);

-- manual empties moves get a note
ALTER TABLE empty_moves ADD COLUMN note TEXT NOT NULL DEFAULT '';

-- new system accounts
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('2400', 'العمال والموظفون', 'liability', 1);
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('3100', 'أرصدة افتتاحية', 'equity', 1);
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('4600', 'فروقات صندوق', 'income', 1);
