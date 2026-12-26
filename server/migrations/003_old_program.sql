-- Jomaa schema v3: match the old program's files and account numbering.

-- ادخال الأصناف: item numbers are TEXT ("0", "00", "0001", "040"...)
ALTER TABLE items ADD COLUMN code TEXT;
UPDATE items SET code = CAST(id AS TEXT) WHERE code IS NULL;
CREATE UNIQUE INDEX ux_items_code ON items(code);

-- ملف المناطق: رمز · إسم المنطقة · البائع · اليوم · الفرع · الفئة
ALTER TABLE regions ADD COLUMN code TEXT;
ALTER TABLE regions ADD COLUMN seller TEXT NOT NULL DEFAULT '';
ALTER TABLE regions ADD COLUMN day TEXT NOT NULL DEFAULT '';
ALTER TABLE regions ADD COLUMN branch TEXT NOT NULL DEFAULT 'local';
ALTER TABLE regions ADD COLUMN category INTEGER NOT NULL DEFAULT 0;
UPDATE regions SET code = printf('%02d', id) WHERE code IS NULL;
INSERT INTO regions(id, code, name, category)
  SELECT * FROM (VALUES (1,'01','موردون',0),(2,'02','زبائن',1),(3,'03','قب الياس',2),(4,'04','عمال و موظفين المحل',3),
                        (5,'05','بيروت',4),(6,'06','زبائن جملة',5),(7,'07','طرابلس',6),(8,'08','البقاع',8),(9,'09','صور',9))
  WHERE NOT EXISTS (SELECT 1 FROM regions);

-- ملف الزبائن (customers and suppliers are one file)
ALTER TABLE accounts ADD COLUMN currency TEXT NOT NULL DEFAULT 'LBP';
ALTER TABLE accounts ADD COLUMN sell_gross INTEGER NOT NULL DEFAULT 0;        -- بيع قائم
ALTER TABLE accounts ADD COLUMN title TEXT NOT NULL DEFAULT 'السيد';          -- التعريف
ALTER TABLE accounts ADD COLUMN honorific TEXT NOT NULL DEFAULT 'المحترم';    -- الصفة
ALTER TABLE accounts ADD COLUMN fax TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN branch TEXT NOT NULL DEFAULT 'local';
ALTER TABLE accounts ADD COLUMN porterage_rate INTEGER;                         -- عتالة الطرد (per package)
ALTER TABLE accounts ADD COLUMN plastic_cost INTEGER NOT NULL DEFAULT 0;       -- كلفة البلاستيك
ALTER TABLE accounts ADD COLUMN plastic_pricing TEXT NOT NULL DEFAULT '';      -- تسعير بلاستيك
ALTER TABLE accounts ADD COLUMN partner_commission REAL;                        -- عمولة الشريك
ALTER TABLE accounts ADD COLUMN partner_account TEXT NOT NULL DEFAULT '';      -- رقم حساب الشريك
ALTER TABLE accounts ADD COLUMN supplier_account TEXT NOT NULL DEFAULT '';     -- رقم حساب المورد

-- استلام بضاعة / تسكير الاستلام
ALTER TABLE receipts ADD COLUMN transport_note TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts ADD COLUMN payment_note TEXT NOT NULL DEFAULT '';
ALTER TABLE receipts ADD COLUMN settled_transport INTEGER;
ALTER TABLE receipts ADD COLUMN settled_porterage INTEGER;
ALTER TABLE receipts ADD COLUMN settled_plastic INTEGER;
ALTER TABLE receipts ADD COLUMN settled_carton INTEGER;
ALTER TABLE receipts ADD COLUMN printed INTEGER NOT NULL DEFAULT 0;

-- ادخال المقبوضات والمدفوعات: one voucher, several lines, L.L. and $
CREATE TABLE cash_vouchers (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  mode       TEXT NOT NULL CHECK (mode IN ('cash_in','cash_out','cheque_in','cheque_out')),
  doc_no     TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  currency   TEXT NOT NULL DEFAULT 'LBP',
  rate       REAL NOT NULL DEFAULT 1500,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_cash_vouchers_date ON cash_vouchers(date);
CREATE TABLE cash_voucher_lines (
  id         INTEGER PRIMARY KEY,
  voucher_id INTEGER NOT NULL REFERENCES cash_vouchers(id) ON DELETE CASCADE,
  line_no    INTEGER NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  note       TEXT NOT NULL DEFAULT '',
  amount     REAL NOT NULL DEFAULT 0,      -- in the voucher currency
  amount_lbp INTEGER NOT NULL DEFAULT 0,
  amount_usd REAL NOT NULL DEFAULT 0,
  due_date   TEXT NOT NULL DEFAULT '',
  cheque_no  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX ix_cash_voucher_lines_account ON cash_voucher_lines(account_id);

-- Old program's chart of accounts numbering
UPDATE accounts SET code = '53000001', name = 'الصندوق' WHERE code = '1100';
UPDATE accounts SET code = '53000002' WHERE code = '1110';
UPDATE accounts SET code = '4111', name = 'الزبائن والموردون' WHERE code = '1200';
UPDATE accounts SET code = '4110' WHERE code = '2100';
UPDATE accounts SET code = '45000001' WHERE code = '2200';
UPDATE accounts SET code = '45000002' WHERE code = '2300';
UPDATE accounts SET code = '42000000' WHERE code = '2400';
UPDATE accounts SET code = '10000001' WHERE code = '3000';
UPDATE accounts SET code = '10000002' WHERE code = '3100';
UPDATE accounts SET code = '70110001' WHERE code = '4100';
UPDATE accounts SET code = '70110002' WHERE code = '4200';
UPDATE accounts SET code = '70110003', name = 'عتالة على فاتورة مبيع' WHERE code = '4300';
UPDATE accounts SET code = '70110004' WHERE code = '4400';
UPDATE accounts SET code = '70110005' WHERE code = '4500';
UPDATE accounts SET code = '70110006' WHERE code = '4600';
UPDATE accounts SET code = '60110001' WHERE code = '5100';
UPDATE accounts SET code = '60110002' WHERE code = '5200';
UPDATE accounts SET code = '626', name = 'مصاريف المحل' WHERE code = '6000';
UPDATE accounts SET code = '62600001' WHERE code = '6100';
UPDATE accounts SET code = '62600002' WHERE code = '6200';
UPDATE accounts SET code = '62600003' WHERE code = '6300';
UPDATE accounts SET code = '62600004' WHERE code = '6400';
UPDATE accounts SET code = '62600009' WHERE code = '6900';
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('51200001', 'البنك', 'cash', 1);
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('53100001', 'شكات مقبوضة', 'asset', 1);
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('70110007', 'عتالة استلامات', 'income', 1);
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('70110008', 'ثمن كرتون', 'income', 1);
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('60110003', 'مصاريف على المشتريات', 'expense', 1);
