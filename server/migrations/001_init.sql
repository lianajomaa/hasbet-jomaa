-- Jomaa schema v1
-- Money is stored in Lebanese pounds (L.L.) as INTEGER in the ledger.
-- Documents keep their own currency + rate so USD can be enabled later.

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE regions (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE item_groups (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE items (
  id       INTEGER PRIMARY KEY,             -- رقم الصنف (chosen by the user)
  name     TEXT NOT NULL,
  group_id INTEGER REFERENCES item_groups(id),
  min_qty  REAL NOT NULL DEFAULT 1,
  active   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE empty_types (                  -- قفص، شرحة، فرش ...
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0          -- price charged when broken / lost
);

CREATE TABLE packaging (                    -- وحدات التعبئة
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  tare          REAL NOT NULL DEFAULT 0,    -- حسم/كلغ per unit
  price         INTEGER NOT NULL DEFAULT 0,
  porterage     INTEGER NOT NULL DEFAULT 0, -- عتالة per unit
  empty_type_id INTEGER REFERENCES empty_types(id)
);

CREATE TABLE writeoff_reasons (             -- أسباب تخريج الكميات
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE bazaars (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

-- Chart of accounts. Customers and suppliers are accounts too.
CREATE TABLE accounts (
  id              INTEGER PRIMARY KEY,
  code            TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('customer','supplier','cash','asset','liability','income','expense','equity')),
  parent_id       INTEGER REFERENCES accounts(id),
  region_id       INTEGER REFERENCES regions(id),
  address         TEXT NOT NULL DEFAULT '',
  phone           TEXT NOT NULL DEFAULT '',
  credit_limit    INTEGER NOT NULL DEFAULT 0,
  commission_rate REAL,                       -- supplier-specific commission %, NULL = default
  is_system       INTEGER NOT NULL DEFAULT 0,
  active          INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX ix_accounts_kind ON accounts(kind);

-- استلام بضاعة
CREATE TABLE receipts (
  id                  INTEGER PRIMARY KEY,   -- رقم الاستلام
  date                TEXT NOT NULL,         -- YYYY-MM-DD
  time                TEXT NOT NULL DEFAULT '',
  type                TEXT NOT NULL CHECK (type IN ('consignment','purchase')),
  supplier_id         INTEGER NOT NULL REFERENCES accounts(id),
  supplier_invoice_no TEXT NOT NULL DEFAULT '',
  truck_no            TEXT NOT NULL DEFAULT '',
  bazaar_id           INTEGER REFERENCES bazaars(id),
  subtotal            INTEGER NOT NULL DEFAULT 0,
  porterage           INTEGER NOT NULL DEFAULT 0,
  plastic             INTEGER NOT NULL DEFAULT 0,
  net                 INTEGER NOT NULL DEFAULT 0,
  payment             INTEGER NOT NULL DEFAULT 0,
  note                TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  commission_rate     REAL,
  settled_at          TEXT,
  settled_sales       INTEGER,
  settled_commission  INTEGER,
  settled_net         INTEGER,
  created_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_receipts_date ON receipts(date);
CREATE INDEX ix_receipts_supplier ON receipts(supplier_id);

CREATE TABLE receipt_lines (               -- each line is a "lot" sold from in sales invoices
  id           INTEGER PRIMARY KEY,
  receipt_id   INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  line_no      INTEGER NOT NULL,
  item_id      INTEGER NOT NULL REFERENCES items(id),
  packaging_id INTEGER REFERENCES packaging(id),
  qty          REAL NOT NULL,
  weight       REAL NOT NULL DEFAULT 0,
  price        REAL NOT NULL DEFAULT 0,
  total        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (receipt_id, line_no)
);

-- فاتورة مبيع
CREATE TABLE sales (
  id              INTEGER PRIMARY KEY,      -- رقم الفاتورة
  date            TEXT NOT NULL,
  type            TEXT NOT NULL CHECK (type IN ('sale','return')),
  customer_id     INTEGER NOT NULL REFERENCES accounts(id),
  currency        TEXT NOT NULL DEFAULT 'LBP',
  rate            REAL NOT NULL DEFAULT 1,
  subtotal        REAL NOT NULL DEFAULT 0,
  porterage       REAL NOT NULL DEFAULT 0,
  plastic_deposit REAL NOT NULL DEFAULT 0,
  plastic_price   REAL NOT NULL DEFAULT 0,
  discount        REAL NOT NULL DEFAULT 0,
  net             REAL NOT NULL DEFAULT 0,
  payment         REAL NOT NULL DEFAULT 0,
  note            TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_sales_date ON sales(date);
CREATE INDEX ix_sales_customer ON sales(customer_id);

CREATE TABLE sale_lines (
  id              INTEGER PRIMARY KEY,
  sale_id         INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  line_no         INTEGER NOT NULL,
  item_id         INTEGER NOT NULL REFERENCES items(id),
  packaging_id    INTEGER REFERENCES packaging(id),
  receipt_line_id INTEGER REFERENCES receipt_lines(id),
  qty             REAL NOT NULL DEFAULT 0,
  gross           REAL NOT NULL DEFAULT 0,
  net_weight      REAL NOT NULL DEFAULT 0,
  price           REAL NOT NULL DEFAULT 0,
  total           REAL NOT NULL DEFAULT 0,
  empties         INTEGER NOT NULL DEFAULT 0,
  reason          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX ix_sale_lines_lot ON sale_lines(receipt_line_id);

-- حركة الفراغة (crates / pallets per account)
CREATE TABLE empty_moves (
  id            INTEGER PRIMARY KEY,
  date          TEXT NOT NULL,
  account_id    INTEGER NOT NULL REFERENCES accounts(id),
  empty_type_id INTEGER NOT NULL REFERENCES empty_types(id),
  given         INTEGER NOT NULL DEFAULT 0, -- handed to the account
  returned      INTEGER NOT NULL DEFAULT 0, -- brought back by the account
  broken        INTEGER NOT NULL DEFAULT 0, -- broken / lost and charged
  price         INTEGER NOT NULL DEFAULT 0,
  source        TEXT NOT NULL,              -- 'sale' | 'receipt' | 'manual'
  source_id     INTEGER
);
CREATE INDEX ix_empty_moves_account ON empty_moves(account_id);
CREATE INDEX ix_empty_moves_source ON empty_moves(source, source_id);

-- Double-entry ledger
CREATE TABLE journal (
  id          INTEGER PRIMARY KEY,
  date        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL,               -- 'sale' | 'receipt' | 'settlement' | 'voucher' | 'manual'
  source_id   INTEGER,
  created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_journal_source ON journal(source, source_id);
CREATE INDEX ix_journal_date ON journal(date);

CREATE TABLE journal_lines (
  id         INTEGER PRIMARY KEY,
  journal_id INTEGER NOT NULL REFERENCES journal(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  debit      INTEGER NOT NULL DEFAULT 0,
  credit     INTEGER NOT NULL DEFAULT 0,
  note       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX ix_journal_lines_account ON journal_lines(account_id);

-- مقبوضات ومدفوعات
CREATE TABLE vouchers (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('in','out')),  -- in = قبض, out = دفع
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  amount     INTEGER NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_vouchers_date ON vouchers(date);
