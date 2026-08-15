-- =============================================================
--  حسبة جمعة — 001_init.sql
--  money      NUMERIC(16,2)  — never FLOAT
--  unit rates NUMERIC(16,4)  — freight/kg division needs precision
--  weights    NUMERIC(12,3)  — grams matter on a scale
--  deletes    soft only — this business never loses history
-- =============================================================

CREATE TABLE schema_migrations (
  version     TEXT PRIMARY KEY,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- الأصناف ----------
CREATE TABLE products (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT          NOT NULL CHECK (length(btrim(name)) > 0),
  grade         TEXT          NOT NULL DEFAULT 'none'
                              CHECK (grade IN ('first','second','none')),
  low_stock_kg  NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (low_stock_kg >= 0),
  is_active     BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  UNIQUE (name, grade)
);

-- ---------- الزبائن ----------
CREATE TABLE customers (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             TEXT          NOT NULL CHECK (length(btrim(name)) > 0),
  phone            TEXT,
  opening_balance  NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),
  note             TEXT,
  is_active        BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- ---------- النقلات ----------
CREATE TABLE trips (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trip_date      DATE          NOT NULL,
  freight_total  NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (freight_total >= 0),
  note           TEXT,
  is_void        BOOLEAN       NOT NULL DEFAULT FALSE,
  void_reason    TEXT,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CHECK (NOT is_void OR length(btrim(coalesce(void_reason,''))) > 0)
);

CREATE TABLE trip_lines (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trip_id         BIGINT        NOT NULL REFERENCES trips(id) ON DELETE RESTRICT,
  product_id      BIGINT        NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  boxes           INTEGER       NOT NULL DEFAULT 0 CHECK (boxes >= 0),
  qty_kg          NUMERIC(12,3) NOT NULL CHECK (qty_kg > 0),
  purchase_price  NUMERIC(16,4) NOT NULL CHECK (purchase_price >= 0),
  freight_per_kg  NUMERIC(16,4) NOT NULL DEFAULT 0 CHECK (freight_per_kg >= 0),
  landed_cost     NUMERIC(16,4) GENERATED ALWAYS AS
                    (purchase_price + freight_per_kg) STORED
);

CREATE INDEX idx_trip_lines_product ON trip_lines (product_id);
CREATE INDEX idx_trip_lines_trip    ON trip_lines (trip_id);

-- ---------- الفواتير ----------
CREATE TABLE sales (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id  BIGINT        NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  sale_date    DATE          NOT NULL,
  note         TEXT,
  is_void      BOOLEAN       NOT NULL DEFAULT FALSE,
  void_reason  TEXT,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CHECK (NOT is_void OR length(btrim(coalesce(void_reason,''))) > 0)
);

CREATE INDEX idx_sales_customer ON sales (customer_id);
CREATE INDEX idx_sales_date     ON sales (sale_date);

CREATE TABLE sale_lines (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id     BIGINT        NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  product_id  BIGINT        NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty_kg      NUMERIC(12,3) NOT NULL CHECK (qty_kg > 0),
  unit_price  NUMERIC(16,4) NOT NULL CHECK (unit_price >= 0),
  line_total  NUMERIC(16,2) GENERATED ALWAYS AS
                (ROUND(qty_kg * unit_price, 2)) STORED
);

CREATE INDEX idx_sale_lines_sale    ON sale_lines (sale_id);
CREATE INDEX idx_sale_lines_product ON sale_lines (product_id);

CREATE TABLE sale_allocations (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_line_id  BIGINT        NOT NULL REFERENCES sale_lines(id) ON DELETE RESTRICT,
  trip_line_id  BIGINT        NOT NULL REFERENCES trip_lines(id) ON DELETE RESTRICT,
  qty_kg        NUMERIC(12,3) NOT NULL CHECK (qty_kg > 0),
  unit_cost     NUMERIC(16,4) NOT NULL CHECK (unit_cost >= 0),
  line_cost     NUMERIC(16,2) GENERATED ALWAYS AS
                  (ROUND(qty_kg * unit_cost, 2)) STORED
);

CREATE INDEX idx_sale_alloc_line ON sale_allocations (sale_line_id);
CREATE INDEX idx_sale_alloc_lot  ON sale_allocations (trip_line_id);

-- ---------- الدفعات ----------
CREATE TABLE payments (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id   BIGINT        NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  paid_on       DATE          NOT NULL,
  amount        NUMERIC(16,2) NOT NULL CHECK (amount > 0),
  method        TEXT          NOT NULL DEFAULT 'cash'
                              CHECK (method IN ('cash','settlement')),
  note          TEXT,
  is_void       BOOLEAN       NOT NULL DEFAULT FALSE,
  void_reason   TEXT,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CHECK (NOT is_void OR length(btrim(coalesce(void_reason,''))) > 0)
);

CREATE INDEX idx_payments_customer ON payments (customer_id, paid_on);

-- ---------- التلف ----------
CREATE TABLE waste (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id    BIGINT      NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  wasted_on     DATE        NOT NULL,
  reason        TEXT        NOT NULL CHECK (length(btrim(reason)) > 0),
  is_void       BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE waste_allocations (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  waste_id      BIGINT        NOT NULL REFERENCES waste(id) ON DELETE RESTRICT,
  trip_line_id  BIGINT        NOT NULL REFERENCES trip_lines(id) ON DELETE RESTRICT,
  qty_kg        NUMERIC(12,3) NOT NULL CHECK (qty_kg > 0),
  unit_cost     NUMERIC(16,4) NOT NULL CHECK (unit_cost >= 0),
  line_cost     NUMERIC(16,2) GENERATED ALWAYS AS
                  (ROUND(qty_kg * unit_cost, 2)) STORED
);

CREATE INDEX idx_waste_alloc_lot ON waste_allocations (trip_line_id);

-- ---------- تسويات المخزون ----------
CREATE TABLE stock_adjustments (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trip_line_id  BIGINT        NOT NULL REFERENCES trip_lines(id) ON DELETE RESTRICT,
  adjusted_on   DATE          NOT NULL,
  qty_kg        NUMERIC(12,3) NOT NULL CHECK (qty_kg <> 0),
  reason        TEXT          NOT NULL DEFAULT 'daily_count',
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX idx_stock_adj_lot ON stock_adjustments (trip_line_id);

-- ---------- إقفال اليوم ----------
CREATE TABLE daily_closes (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  close_date     DATE          NOT NULL UNIQUE,
  revenue        NUMERIC(16,2) NOT NULL DEFAULT 0,
  cogs           NUMERIC(16,2) NOT NULL DEFAULT 0,
  waste_value    NUMERIC(16,2) NOT NULL DEFAULT 0,
  variance_value NUMERIC(16,2) NOT NULL DEFAULT 0,
  fixed_share    NUMERIC(16,2) NOT NULL DEFAULT 0,
  net_profit     NUMERIC(16,2) NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE daily_close_lines (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  close_id     BIGINT        NOT NULL REFERENCES daily_closes(id) ON DELETE CASCADE,
  product_id   BIGINT        NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  expected_kg  NUMERIC(12,3) NOT NULL,
  counted_kg   NUMERIC(12,3) NOT NULL,
  variance_kg  NUMERIC(12,3) GENERATED ALWAYS AS (counted_kg - expected_kg) STORED,
  UNIQUE (close_id, product_id)
);

-- ---------- المصاريف الثابتة ----------
CREATE TABLE fixed_expenses (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT          NOT NULL CHECK (length(btrim(name)) > 0),
  amount      NUMERIC(16,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  is_active   BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE settings (
  id         BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  work_days  INTEGER NOT NULL DEFAULT 25 CHECK (work_days BETWEEN 1 AND 31)
);

INSERT INTO settings (id, work_days) VALUES (TRUE, 25);

-- ---------- سجل العمليات ----------
CREATE TABLE audit_log (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action      TEXT        NOT NULL,
  detail      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_created ON audit_log (created_at DESC);

-- ---------- المخزون: محسوب، مش مخزّن ----------
CREATE VIEW lot_stock AS
SELECT
  tl.id                AS trip_line_id,
  tl.trip_id,
  tl.product_id,
  t.trip_date,
  tl.qty_kg            AS received_kg,
  tl.landed_cost,
  tl.qty_kg
    - COALESCE(sa.sold_kg, 0)
    - COALESCE(wa.wasted_kg, 0)
    + COALESCE(adj.adj_kg, 0)   AS remaining_kg
FROM trip_lines tl
JOIN trips t ON t.id = tl.trip_id AND NOT t.is_void
LEFT JOIN (
  SELECT sal.trip_line_id, SUM(sal.qty_kg) AS sold_kg
  FROM sale_allocations sal
  JOIN sale_lines sl ON sl.id = sal.sale_line_id
  JOIN sales s       ON s.id  = sl.sale_id AND NOT s.is_void
  GROUP BY sal.trip_line_id
) sa ON sa.trip_line_id = tl.id
LEFT JOIN (
  SELECT wal.trip_line_id, SUM(wal.qty_kg) AS wasted_kg
  FROM waste_allocations wal
  JOIN waste w ON w.id = wal.waste_id AND NOT w.is_void
  GROUP BY wal.trip_line_id
) wa ON wa.trip_line_id = tl.id
LEFT JOIN (
  SELECT trip_line_id, SUM(qty_kg) AS adj_kg
  FROM stock_adjustments
  GROUP BY trip_line_id
) adj ON adj.trip_line_id = tl.id;

CREATE VIEW product_stock AS
SELECT
  p.id            AS product_id,
  p.name,
  p.grade,
  p.low_stock_kg,
  COALESCE(SUM(ls.remaining_kg), 0)                  AS stock_kg,
  COALESCE(SUM(ls.remaining_kg * ls.landed_cost), 0) AS stock_value
FROM products p
LEFT JOIN lot_stock ls
       ON ls.product_id = p.id AND ls.remaining_kg > 0
WHERE p.is_active
GROUP BY p.id, p.name, p.grade, p.low_stock_kg;

INSERT INTO schema_migrations (version) VALUES ('001_init');