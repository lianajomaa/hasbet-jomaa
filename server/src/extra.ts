import type { FastifyInstance } from 'fastify';
import type { DB } from './db.js';
import { ACC } from './seed.js';
import { acc, assertOpen, bad, balanceOf, getSettings, isISODate, localToday, n, notFound, post, setSettings, unpost } from './ledger.js';
import { settle, settlementPreview } from './documents.js';
import { nextPartyCode } from './routes.js';

type Q = Record<string, string | undefined>;
const range = (col: string, q: Q, args: unknown[]) => {
  const w: string[] = [];
  if (q.from && isISODate(q.from)) { w.push(`${col} >= ?`); args.push(q.from); }
  if (q.to && isISODate(q.to)) { w.push(`${col} <= ?`); args.push(q.to); }
  return w;
};

export function registerExtra(app: FastifyInstance, db: DB) {
  /* ================= manual journal (إدخال العمليات الحسابية / البيان المحاسبي) ================= */
  app.get('/api/journal', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = range('j.date', q, args);
    if (q.source) { w.push('j.source = ?'); args.push(q.source); }
    const entries = db
      .prepare(`SELECT j.* FROM journal j ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY j.date DESC, j.id DESC LIMIT 1000`)
      .all(...(args as never[])) as { id: number }[];
    const lines = db.prepare(
      'SELECT l.*, a.code, a.name FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY l.debit DESC, l.id',
    );
    return entries.map((e) => ({ ...e, lines: lines.all(e.id) }));
  });

  app.post('/api/journal', (req) => {
    const b = req.body as { date: string; description: string; lines: { account_id: number; debit?: number; credit?: number; note?: string }[] };
    if (!isISODate(b.date)) throw bad('التاريخ غير صحيح');
    assertOpen(db, b.date);
    const lines = (b.lines ?? []).filter((l) => l.account_id && (n(l.debit) || n(l.credit)));
    if (lines.length < 2) throw bad('القيد يحتاج سطرين على الأقل');
    const dr = lines.reduce((a, l) => a + Math.round(n(l.debit)), 0);
    const cr = lines.reduce((a, l) => a + Math.round(n(l.credit)), 0);
    if (dr !== cr) throw bad(`القيد غير متوازن: مدين ${dr.toLocaleString('en-US')} ≠ دائن ${cr.toLocaleString('en-US')}`);
    return db.transaction(() => {
      const id = post(db, { date: b.date, description: b.description || 'قيد يدوي', source: 'manual', source_id: null, lines });
      db.prepare('UPDATE journal SET source_id = id WHERE id = ?').run(id);
      return { id };
    })();
  });

  app.delete('/api/journal/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const j = db.prepare('SELECT source, date FROM journal WHERE id = ?').get(id) as { source: string; date: string } | undefined;
    if (!j) throw notFound('القيد غير موجود');
    if (j.source !== 'manual' && j.source !== 'opening') throw bad('هذا القيد من فاتورة أو استلام. عدّل المستند نفسه.');
    assertOpen(db, j.date);
    db.prepare('DELETE FROM journal WHERE id = ?').run(id);
    return { ok: true };
  });

  /* ================= period lock (إقفال الحسابات) ================= */
  app.post('/api/period-lock', (req) => {
    const { date } = req.body as { date?: string };
    if (date && !isISODate(date)) throw bad('التاريخ غير صحيح');
    setSettings(db, { lock_date: date ?? '' });
    return getSettings(db);
  });

  /* ================= أسعار اليوم ================= */
  app.get('/api/day-prices', (req) => {
    const { date } = req.query as Q;
    const d = date && isISODate(date) ? date : localToday();
    return db
      .prepare(
        `SELECT i.id AS item_id, i.name,
                (SELECT price FROM day_prices p WHERE p.item_id = i.id AND p.date = ?) AS price,
                (SELECT price FROM day_prices p WHERE p.item_id = i.id AND p.date < ? ORDER BY p.date DESC LIMIT 1) AS last_price
           FROM items i WHERE i.active = 1 ORDER BY i.id`,
      )
      .all(d, d);
  });
  app.put('/api/day-prices', (req) => {
    const b = req.body as { date: string; prices: { item_id: number; price: number | null }[] };
    if (!isISODate(b.date)) throw bad('التاريخ غير صحيح');
    const up = db.prepare('INSERT INTO day_prices(date, item_id, price) VALUES (?,?,?) ON CONFLICT(date, item_id) DO UPDATE SET price = excluded.price');
    const del = db.prepare('DELETE FROM day_prices WHERE date = ? AND item_id = ?');
    db.transaction(() => {
      for (const p of b.prices ?? []) {
        if (p.price === null || p.price === undefined || n(p.price) <= 0) del.run(b.date, n(p.item_id));
        else up.run(b.date, n(p.item_id), n(p.price));
      }
    })();
    return { ok: true };
  });

  /* ================= إقفال الصندوق اليومي ================= */
  const expectedCash = (date: string) => {
    const cash = acc(db, ACC.CASH);
    return (db
      .prepare(
        `SELECT COALESCE(SUM(l.debit - l.credit),0) AS b FROM journal_lines l JOIN journal j ON j.id = l.journal_id
          WHERE l.account_id = ? AND j.date <= ? AND NOT (j.source = 'cash_closing' AND j.date = ?)`,
      )
      .get(cash, date, date) as { b: number }).b;
  };
  app.get('/api/cash-closing', (req) => {
    const { date } = req.query as Q;
    const d = date && isISODate(date) ? date : localToday();
    return { date: d, expected: expectedCash(d), record: db.prepare('SELECT * FROM cash_closings WHERE date = ?').get(d) ?? null,
      history: db.prepare('SELECT * FROM cash_closings ORDER BY date DESC LIMIT 30').all() };
  });
  app.post('/api/cash-closing', (req) => {
    const b = req.body as { date: string; counted: number; note?: string };
    if (!isISODate(b.date)) throw bad('التاريخ غير صحيح');
    assertOpen(db, b.date);
    return db.transaction(() => {
      const expected = expectedCash(b.date);
      const counted = Math.round(n(b.counted));
      const diff = counted - expected;
      const old = db.prepare('SELECT id FROM cash_closings WHERE date = ?').get(b.date) as { id: number } | undefined;
      if (old) {
        unpost(db, 'cash_closing', old.id);
        db.prepare('UPDATE cash_closings SET expected=?, counted=?, difference=?, note=?, username=? WHERE id=?').run(expected, counted, diff, b.note ?? '', req.user?.username ?? '', old.id);
      } else {
        db.prepare('INSERT INTO cash_closings(date, expected, counted, difference, note, username) VALUES (?,?,?,?,?,?)').run(b.date, expected, counted, diff, b.note ?? '', req.user?.username ?? '');
      }
      const id = (db.prepare('SELECT id FROM cash_closings WHERE date = ?').get(b.date) as { id: number }).id;
      if (diff !== 0) {
        post(db, {
          date: b.date, description: `فرق إقفال الصندوق ${diff > 0 ? '(زيادة)' : '(نقص)'}`, source: 'cash_closing', source_id: id,
          lines: [{ account_id: acc(db, ACC.CASH), debit: diff }, { account_id: acc(db, ACC.CASH_DIFF), credit: diff }],
        });
      }
      return db.prepare('SELECT * FROM cash_closings WHERE id = ?').get(id);
    })();
  });

  /* ================= حركة الفراغة اليدوية + كشف فراغة ================= */
  app.post('/api/empties', (req) => {
    const b = req.body as { date: string; account_id: number; empty_type_id: number; given?: number; returned?: number; broken?: number; price?: number; note?: string };
    if (!isISODate(b.date)) throw bad('التاريخ غير صحيح');
    assertOpen(db, b.date);
    if (!db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(n(b.account_id))) throw bad('اختر الحساب');
    if (!db.prepare('SELECT 1 FROM empty_types WHERE id = ?').get(n(b.empty_type_id))) throw bad('اختر نوع الفراغة');
    if (!n(b.given) && !n(b.returned) && !n(b.broken)) throw bad('أدخل عدداً');
    return db.transaction(() => {
      const r = db
        .prepare("INSERT INTO empty_moves(date, account_id, empty_type_id, given, returned, broken, price, source, note) VALUES (?,?,?,?,?,?,?,'manual',?)")
        .run(b.date, n(b.account_id), n(b.empty_type_id), n(b.given), n(b.returned), n(b.broken), n(b.price), b.note ?? '');
      const id = Number(r.lastInsertRowid);
      db.prepare('UPDATE empty_moves SET source_id = id WHERE id = ?').run(id);
      const charge = n(b.broken) * n(b.price);
      if (charge) {
        post(db, {
          date: b.date, description: `ثمن فراغة مكسورة/مفقودة (${n(b.broken)})`, source: 'empties', source_id: id,
          lines: [{ account_id: n(b.account_id), debit: charge }, { account_id: acc(db, ACC.PLASTIC), credit: charge }],
        });
      }
      return { id };
    })();
  });
  app.delete('/api/empties/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const m = db.prepare("SELECT date FROM empty_moves WHERE id = ? AND source = 'manual'").get(id) as { date: string } | undefined;
    if (!m) throw bad('يمكن حذف الحركات اليدوية فقط');
    assertOpen(db, m.date);
    db.transaction(() => {
      unpost(db, 'empties', id);
      db.prepare('DELETE FROM empty_moves WHERE id = ?').run(id);
    })();
    return { ok: true };
  });
  app.get('/api/empties/moves', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = range('m.date', q, args);
    if (q.account_id) { w.push('m.account_id = ?'); args.push(n(q.account_id)); }
    return db
      .prepare(
        `SELECT m.*, et.name AS type_name, a.name AS account_name, a.code AS account_code
           FROM empty_moves m JOIN empty_types et ON et.id = m.empty_type_id JOIN accounts a ON a.id = m.account_id
           ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY m.date, m.id LIMIT 2000`,
      )
      .all(...(args as never[]));
  });

  /* ================= ملف العمال ================= */
  app.get('/api/workers', () =>
    db
      .prepare(
        `SELECT w.*, a.code, COALESCE((SELECT SUM(l.debit - l.credit) FROM journal_lines l WHERE l.account_id = w.account_id), 0) AS balance
           FROM workers w JOIN accounts a ON a.id = w.account_id ORDER BY w.id`,
      )
      .all(),
  );
  app.post('/api/workers', (req) => {
    const b = req.body as { name?: string; phone?: string; daily_wage?: number };
    if (!String(b.name ?? '').trim()) throw bad('الاسم مطلوب');
    return db.transaction(() => {
      const parent = acc(db, ACC.STAFF);
      const last = db.prepare("SELECT MAX(CAST(SUBSTR(code, 5) AS INTEGER)) AS m FROM accounts WHERE code LIKE '4200____' AND code <> '42000000'").get() as { m: number | null };
      const code = '4200' + String((last.m ?? 0) + 1).padStart(4, '0');
      const a = db.prepare("INSERT INTO accounts(code, name, kind, parent_id, phone) VALUES (?,?,'liability',?,?)").run(code, b.name!.trim(), parent, b.phone ?? '');
      const r = db.prepare('INSERT INTO workers(name, phone, daily_wage, account_id) VALUES (?,?,?,?)').run(b.name!.trim(), b.phone ?? '', n(b.daily_wage), a.lastInsertRowid);
      return db.prepare('SELECT * FROM workers WHERE id = ?').get(r.lastInsertRowid);
    })();
  });
  app.put('/api/workers/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const b = req.body as { name?: string; phone?: string; daily_wage?: number; active?: number };
    const w = db.prepare('SELECT account_id FROM workers WHERE id = ?').get(id) as { account_id: number } | undefined;
    if (!w) throw notFound('العامل غير موجود');
    for (const k of ['name', 'phone', 'daily_wage', 'active'] as const) {
      if (b[k] !== undefined) db.prepare(`UPDATE workers SET ${k} = ? WHERE id = ?`).run(b[k] as never, id);
    }
    if (b.name) db.prepare('UPDATE accounts SET name = ? WHERE id = ?').run(b.name, w.account_id);
    return db.prepare('SELECT * FROM workers WHERE id = ?').get(id);
  });
  /** تسجيل الأجور: Dr salaries, Cr worker (what the shop owes the worker). Paying him is a دفع voucher. */
  app.post('/api/workers/wages', (req) => {
    const b = req.body as { date: string; entries: { worker_id: number; amount: number }[] };
    if (!isISODate(b.date)) throw bad('التاريخ غير صحيح');
    assertOpen(db, b.date);
    let count = 0;
    db.transaction(() => {
      for (const e of b.entries ?? []) {
        const amount = Math.round(n(e.amount));
        if (!amount) continue;
        const w = db.prepare('SELECT * FROM workers WHERE id = ?').get(n(e.worker_id)) as { id: number; name: string; account_id: number } | undefined;
        if (!w) continue;
        post(db, {
          date: b.date, description: `أجرة ${w.name}`, source: 'wage', source_id: w.id,
          lines: [{ account_id: acc(db, ACC.SALARIES), debit: amount }, { account_id: w.account_id, credit: amount }],
        });
        count++;
      }
    })();
    return { count };
  });

  /* ================= reports ================= */
  app.get('/api/reports/pnl', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = range('j.date', q, args);
    const rows = db
      .prepare(
        `SELECT a.id, a.code, a.name, a.kind, COALESCE(SUM(l.credit - l.debit), 0) AS amount
           FROM accounts a JOIN journal_lines l ON l.account_id = a.id JOIN journal j ON j.id = l.journal_id
          WHERE a.kind IN ('income','expense') ${w.length ? 'AND ' + w.join(' AND ') : ''}
          GROUP BY a.id HAVING amount <> 0 ORDER BY a.code`,
      )
      .all(...(args as never[])) as { kind: string; amount: number }[];
    const income = rows.filter((r) => r.kind === 'income');
    const expense = rows.filter((r) => r.kind === 'expense').map((r) => ({ ...r, amount: -r.amount }));
    const ti = income.reduce((a, r) => a + r.amount, 0), te = expense.reduce((a, r) => a + r.amount, 0);
    return { income, expense, total_income: ti, total_expense: te, profit: ti - te };
  });

  app.get('/api/reports/balance-sheet', (req) => {
    const { to } = req.query as Q;
    const d = to && isISODate(to) ? to : '9999-12-31';
    const rows = db
      .prepare(
        `SELECT a.kind, COALESCE(SUM(l.debit - l.credit), 0) AS bal FROM accounts a
           JOIN journal_lines l ON l.account_id = a.id JOIN journal j ON j.id = l.journal_id
          WHERE j.date <= ? GROUP BY a.kind`,
      )
      .all(d) as { kind: string; bal: number }[];
    const k = (x: string) => rows.find((r) => r.kind === x)?.bal ?? 0;
    const customers = k('customer'), suppliers = k('supplier');
    return {
      cash: k('cash'), customers_receivable: Math.max(0, customers), other_assets: k('asset'),
      suppliers_payable: -suppliers, other_liabilities: -k('liability'), equity: -k('equity'),
      profit: -(k('income') + k('expense')),
      total_assets: k('cash') + customers + k('asset'),
      total_liabilities_equity: -(suppliers + k('liability') + k('equity') + k('income') + k('expense')),
    };
  });

  app.get('/api/reports/item-movement', (req) => {
    const q = req.query as Q;
    if (!q.item_id) throw bad('اختر الصنف');
    const args: unknown[] = [n(q.item_id)];
    const wr = range('r.date', q, args);
    const args2: unknown[] = [n(q.item_id)];
    const ws = range('s.date', q, args2);
    const ins = db
      .prepare(
        `SELECT r.date, 'in' AS dir, r.id AS doc, 'استلام' AS doc_type, a.name AS party, rl.qty, rl.weight, rl.price, rl.total, rl.id AS lot
           FROM receipt_lines rl JOIN receipts r ON r.id = rl.receipt_id JOIN accounts a ON a.id = r.supplier_id
          WHERE rl.item_id = ? ${wr.length ? 'AND ' + wr.join(' AND ') : ''}`,
      )
      .all(...(args as never[]));
    const outs = db
      .prepare(
        `SELECT s.date, CASE s.type WHEN 'sale' THEN 'out' ELSE 'in' END AS dir, s.id AS doc,
                CASE s.type WHEN 'sale' THEN 'فاتورة' ELSE 'مرتجع' END AS doc_type, a.name AS party,
                sl.qty, sl.net_weight AS weight, sl.price, sl.total * s.rate AS total, sl.receipt_line_id AS lot
           FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id JOIN accounts a ON a.id = s.customer_id
          WHERE sl.item_id = ? ${ws.length ? 'AND ' + ws.join(' AND ') : ''}`,
      )
      .all(...(args2 as never[]));
    const all = [...ins, ...outs].sort((x: any, y: any) => (x.date === y.date ? (x.dir === 'in' ? -1 : 1) : x.date < y.date ? -1 : 1)) as any[];
    let bal = 0;
    return all.map((r) => ({ ...r, balance: (bal += r.dir === 'in' ? r.qty : -r.qty) }));
  });

  app.get('/api/reports/customer-qty', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = range('s.date', q, args);
    if (q.account_id) { w.push('s.customer_id = ?'); args.push(n(q.account_id)); }
    return db
      .prepare(
        `SELECT i.id, i.name, SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END) AS qty,
                SUM(CASE s.type WHEN 'sale' THEN sl.net_weight ELSE -sl.net_weight END) AS weight,
                SUM(CASE s.type WHEN 'sale' THEN sl.total*s.rate ELSE -sl.total*s.rate END) AS total, COUNT(DISTINCT s.id) AS invoices
           FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id JOIN items i ON i.id = sl.item_id
          ${w.length ? 'WHERE ' + w.join(' AND ') : ''} GROUP BY i.id ORDER BY total DESC`,
      )
      .all(...(args as never[]));
  });

  app.get('/api/reports/sale-lines', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = range('s.date', q, args);
    if (q.customer_id) { w.push('s.customer_id = ?'); args.push(n(q.customer_id)); }
    return db
      .prepare(
        `SELECT sl.*, s.date, s.type, i.name AS item_name, p.name AS packaging_name FROM sale_lines sl
           JOIN sales s ON s.id = sl.sale_id JOIN items i ON i.id = sl.item_id LEFT JOIN packaging p ON p.id = sl.packaging_id
          ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY s.id, sl.line_no LIMIT 5000`,
      )
      .all(...(args as never[]));
  });

  app.get('/api/reports/supplier-qty', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = range('r.date', q, args);
    if (q.account_id) { w.push('r.supplier_id = ?'); args.push(n(q.account_id)); }
    return db
      .prepare(
        `SELECT i.id, i.name, SUM(rl.qty) AS received, SUM(rl.weight) AS weight,
                SUM(COALESCE((SELECT SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END) FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id WHERE sl.receipt_line_id = rl.id),0)) AS sold,
                SUM(COALESCE((SELECT SUM(CASE s.type WHEN 'sale' THEN sl.total*s.rate ELSE -sl.total*s.rate END) FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id WHERE sl.receipt_line_id = rl.id),0)) AS sales,
                COUNT(DISTINCT r.id) AS receipts
           FROM receipt_lines rl JOIN receipts r ON r.id = rl.receipt_id JOIN items i ON i.id = rl.item_id
          ${w.length ? 'WHERE ' + w.join(' AND ') : ''} GROUP BY i.id ORDER BY received DESC`,
      )
      .all(...(args as never[]));
  });

  app.get('/api/reports/compare', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = range('r.date', q, args);
    if (q.status) { w.push('r.status = ?'); args.push(q.status); }
    return db
      .prepare(
        `SELECT r.id, r.date, r.type, r.status, a.name AS supplier,
                SUM(rl.qty) AS received,
                SUM(COALESCE((SELECT SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END) FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id WHERE sl.receipt_line_id = rl.id),0)) AS sold,
                SUM(COALESCE((SELECT SUM(CASE s.type WHEN 'sale' THEN sl.total*s.rate ELSE -sl.total*s.rate END) FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id WHERE sl.receipt_line_id = rl.id),0)) AS sales
           FROM receipts r JOIN receipt_lines rl ON rl.receipt_id = r.id JOIN accounts a ON a.id = r.supplier_id
          ${w.length ? 'WHERE ' + w.join(' AND ') : ''} GROUP BY r.id ORDER BY r.id DESC LIMIT 1000`,
      )
      .all(...(args as never[]));
  });

  app.get('/api/receipts/:id/sales', (req) => {
    const id = n((req.params as { id: string }).id);
    return db
      .prepare(
        `SELECT s.id AS sale_id, s.date, s.type, a.name AS customer, rl.line_no, i.name AS item_name, sl.qty, sl.net_weight, sl.price, sl.total * s.rate AS total
           FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id JOIN accounts a ON a.id = s.customer_id
           JOIN receipt_lines rl ON rl.id = sl.receipt_line_id JOIN items i ON i.id = sl.item_id
          WHERE rl.receipt_id = ? ORDER BY s.date, s.id`,
      )
      .all(id);
  });

  /* ================= تسكير تلقائي ================= */
  const fullySold = (status = 'open') =>
    db
      .prepare(
        `SELECT r.id FROM receipts r WHERE r.status = ? AND r.type = 'consignment' AND NOT EXISTS (
            SELECT 1 FROM receipt_lines rl WHERE rl.receipt_id = r.id AND rl.qty - COALESCE((
              SELECT SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END) FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id WHERE sl.receipt_line_id = rl.id), 0) > 0.0001)
         ORDER BY r.id`,
      )
      .all(status) as { id: number }[];
  app.get('/api/receipts/auto-settle/preview', () => fullySold().map((r) => settlementPreview(db, r.id)));
  app.post('/api/receipts/auto-settle', (req) => {
    const b = (req.body ?? {}) as { date?: string; ids?: number[] };
    const ids = b.ids?.length ? b.ids.map(n) : fullySold().map((r) => r.id);
    const done: number[] = [];
    const failed: { id: number; error: string }[] = [];
    for (const id of ids) {
      try { settle(db, id, { date: b.date }); done.push(id); } catch (e) { failed.push({ id, error: (e as Error).message }); }
    }
    return { done, failed };
  });

  /* ================= البازارات ================= */
  app.get('/api/reports/bazaar', (req) => {
    const q = req.query as Q;
    if (!q.bazaar_id) throw bad('اختر البازار');
    const args: unknown[] = [n(q.bazaar_id)];
    const w = range('r.date', q, args);
    const ids = db
      .prepare(`SELECT r.id FROM receipts r WHERE r.bazaar_id = ? ${w.length ? 'AND ' + w.join(' AND ') : ''} ORDER BY r.id`)
      .all(...(args as never[])) as { id: number }[];
    const rows = ids.map((r) => settlementPreview(db, r.id));
    const sum = (k: 'sales' | 'commission' | 'porterage' | 'plastic' | 'net') => rows.reduce((a, r) => a + (r[k] as number), 0);
    return { rows, totals: { sales: sum('sales'), commission: sum('commission'), porterage: sum('porterage'), plastic: sum('plastic'), net: sum('net') } };
  });
  app.post('/api/bazaars/:id/settle', (req) => {
    const bid = n((req.params as { id: string }).id);
    const b = (req.body ?? {}) as { date?: string; from?: string; to?: string };
    const args: unknown[] = [bid];
    const w = range('r.date', b as Q, args);
    const ids = db
      .prepare(`SELECT r.id FROM receipts r WHERE r.bazaar_id = ? AND r.status = 'open' ${w.length ? 'AND ' + w.join(' AND ') : ''}`)
      .all(...(args as never[])) as { id: number }[];
    const done: number[] = [];
    const failed: { id: number; error: string }[] = [];
    for (const r of ids) {
      try { settle(db, r.id, { date: b.date }); done.push(r.id); } catch (e) { failed.push({ id: r.id, error: (e as Error).message }); }
    }
    return { done, failed };
  });

  /* ================= استيراد الأرصدة الافتتاحية ================= */
  app.post('/api/import/opening', (req) => {
    const b = req.body as {
      date: string;
      rows: { code?: string; name: string; kind: 'customer' | 'supplier'; balance?: number; phone?: string; address?: string; empties?: number }[];
    };
    if (!isISODate(b.date)) throw bad('التاريخ غير صحيح');
    assertOpen(db, b.date);
    const opening = acc(db, ACC.OPENING);
    const crate = (db.prepare('SELECT id FROM empty_types ORDER BY id LIMIT 1').get() as { id: number } | undefined)?.id;
    let created = 0, posted = 0;
    const errors: string[] = [];
    db.transaction(() => {
      b.rows.forEach((r, i) => {
        const name = String(r.name ?? '').trim();
        const kind = r.kind === 'supplier' ? 'supplier' : 'customer';
        if (!name) { errors.push(`سطر ${i + 1}: الاسم فارغ`); return; }
        let a = db.prepare('SELECT id FROM accounts WHERE (code = ? AND ? <> \'\') OR (name = ? AND kind IN (\'customer\',\'supplier\'))').get(r.code ?? '', r.code ?? '', name) as { id: number } | undefined;
        if (!a) {
          let code = String(r.code ?? '').trim();
          if (!code || db.prepare('SELECT 1 FROM accounts WHERE code = ?').get(code)) {
            const region = (db.prepare("SELECT id FROM regions WHERE name LIKE ? ORDER BY code LIMIT 1").get(kind === 'supplier' ? '%مورد%' : '%زبائن%') ??
              db.prepare('SELECT id FROM regions ORDER BY code LIMIT 1').get()) as { id: number } | undefined;
            code = nextPartyCode(db, region?.id);
          }
          const res = db
            .prepare('INSERT INTO accounts(code, name, kind, parent_id, phone, address) VALUES (?,?,?,?,?,?)')
            .run(code, name, kind, acc(db, ACC.PARTIES), r.phone ?? '', r.address ?? '');
          a = { id: Number(res.lastInsertRowid) };
          created++;
        }
        const bal = Math.round(n(r.balance));
        if (bal) {
          // customers: positive = owes us ; suppliers: positive = we owe him
          const v = kind === 'customer' ? bal : -bal;
          post(db, {
            date: b.date, description: `رصيد افتتاحي – ${name}`, source: 'opening', source_id: a.id,
            lines: [{ account_id: a.id, debit: v }, { account_id: opening, credit: v }],
          });
          posted++;
        }
        if (n(r.empties) && crate) {
          db.prepare("INSERT INTO empty_moves(date, account_id, empty_type_id, given, source, note) VALUES (?,?,?,?,'manual','رصيد افتتاحي')").run(b.date, a.id, crate, n(r.empties));
        }
      });
    })();
    return { created, posted, errors };
  });

  app.post('/api/import/items', (req) => {
    const b = req.body as { rows: { id: number; name: string }[] };
    let added = 0, updated = 0;
    db.transaction(() => {
      for (const r of b.rows ?? []) {
        if (!n(r.id) || !String(r.name ?? '').trim()) continue;
        const ex = db.prepare('SELECT 1 FROM items WHERE id = ?').get(n(r.id));
        if (ex) { db.prepare('UPDATE items SET name = ? WHERE id = ?').run(r.name.trim(), n(r.id)); updated++; }
        else { db.prepare('INSERT INTO items(id, name, group_id) VALUES (?,?,1)').run(n(r.id), r.name.trim()); added++; }
      }
    })();
    return { added, updated };
  });

  app.get('/api/accounts/:id/balance', (req) => ({ balance: balanceOf(db, n((req.params as { id: string }).id)) }));
}
