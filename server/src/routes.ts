import type { FastifyInstance } from 'fastify';
import type { DB } from './db.js';
import { ACC } from './seed.js';
import { backupNow, backupStatus, copyOut, listBackups } from './backup.js';
import { acc, bad, localToday, balanceOf, emptiesBalanceOf, getSettings, isISODate, n, notFound, setSettings } from './ledger.js';
import {
  deleteReceipt, deleteSale, deleteVoucher, getReceipt, getSale, openLots, saveReceipt, saveSale, saveVoucher, settle,
  settlementPreview, unsettle, type ReceiptInput, type SaleInput,
} from './documents.js';

/** Simple master files: table -> editable columns (first column is the key). */
const MASTER: Record<string, string[]> = {
  items: ['id', 'code', 'name', 'group_id', 'min_qty', 'active'],
  item_groups: ['id', 'name'],
  packaging: ['id', 'name', 'tare', 'price', 'porterage', 'empty_type_id'],
  empty_types: ['id', 'name', 'price'],
  writeoff_reasons: ['id', 'name'],
  bazaars: ['id', 'name', 'active'],
  regions: ['id', 'code', 'name', 'seller', 'day', 'branch', 'category'],
  trucks: ['id', 'name', 'driver', 'phone', 'active'],
};

/** Old program: account number = 4111 + region number (رمز 01 → 1) + 3-digit sequence (000, 001, …). */
export function nextPartyCode(db: DB, regionId: unknown) {
  const region = regionId ? (db.prepare('SELECT code FROM regions WHERE id = ?').get(n(regionId)) as { code: string } | undefined) : undefined;
  if (!region) throw bad('اختر المنطقة أولاً: رقم الحساب يُعطى حسب المنطقة');
  const prefix = '4111' + String(parseInt(region.code, 10) || 0);
  const len = prefix.length + 3;
  const last = db
    .prepare('SELECT MAX(CAST(SUBSTR(code, ?) AS INTEGER)) AS m FROM accounts WHERE code LIKE ? AND LENGTH(code) = ?')
    .get(prefix.length + 1, prefix + '%', len) as { m: number | null };
  const next = last.m === null ? 0 : last.m + 1;
  if (next > 999) throw bad('امتلأت أرقام هذه المنطقة (999)');
  return prefix + String(next).padStart(3, '0');
}

type Q = Record<string, string | undefined>;

export function registerRoutes(app: FastifyInstance, db: DB) {
  const fkError = (e: unknown) =>
    e instanceof Error && 'code' in e && String((e as { code: string }).code).startsWith('SQLITE_CONSTRAINT');

  /* ---------- bootstrap & settings ---------- */
  app.get('/api/bootstrap', () => ({
    settings: getSettings(db),
    items: db.prepare('SELECT * FROM items ORDER BY code').all(),
    item_groups: db.prepare('SELECT * FROM item_groups ORDER BY id').all(),
    packaging: db.prepare('SELECT * FROM packaging ORDER BY id').all(),
    empty_types: db.prepare('SELECT * FROM empty_types ORDER BY id').all(),
    writeoff_reasons: db.prepare('SELECT * FROM writeoff_reasons ORDER BY id').all(),
    bazaars: db.prepare('SELECT * FROM bazaars WHERE active = 1 ORDER BY id').all(),
    regions: db.prepare('SELECT * FROM regions ORDER BY code').all(),
    trucks: db.prepare('SELECT * FROM trucks WHERE active = 1 ORDER BY id').all(),
  }));
  app.get('/api/settings', () => getSettings(db));
  app.put('/api/settings', (req) => {
    setSettings(db, req.body as Record<string, unknown>);
    return getSettings(db);
  });

  /* ---------- master files ---------- */
  app.get('/api/master/:table', (req) => {
    const { table } = req.params as { table: string };
    if (!MASTER[table]) throw notFound('ملف غير معروف');
    const order = table === 'items' || table === 'regions' ? 'code' : 'id';
    return db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();
  });
  app.post('/api/master/:table', (req) => {
    const { table } = req.params as { table: string };
    const cols = MASTER[table];
    if (!cols) throw notFound('ملف غير معروف');
    const row = req.body as Record<string, unknown>;
    if (!String(row.name ?? '').trim()) throw bad('الاسم مطلوب');
    if (table === 'items') {
      if (!String(row.code ?? '').trim()) throw bad('رقم الصنف مطلوب');
      if (db.prepare('SELECT 1 FROM items WHERE code = ?').get(String(row.code).trim())) throw bad(`رقم الصنف ${row.code} مستعمل`);
      row.code = String(row.code).trim();
    }
    const use = cols.filter((c) => row[c] !== undefined && row[c] !== '' && !(c === 'id' && !row.id));
    if (row.id && db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(n(row.id))) throw bad(`الرقم ${row.id} مستعمل`);
    const r = db.prepare(`INSERT INTO ${table}(${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`).run(...use.map((c) => row[c] as never));
    return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(r.lastInsertRowid);
  });
  app.put('/api/master/:table/:id', (req) => {
    const { table, id } = req.params as { table: string; id: string };
    const cols = MASTER[table]?.filter((c) => c !== 'id');
    if (!cols) throw notFound('ملف غير معروف');
    const row = req.body as Record<string, unknown>;
    const use = cols.filter((c) => row[c] !== undefined);
    if (!use.length) throw bad('لا يوجد تعديل');
    db.prepare(`UPDATE ${table} SET ${use.map((c) => `${c} = ?`).join(',')} WHERE id = ?`)
      .run(...use.map((c) => (row[c] === '' ? null : row[c]) as never), n(id));
    return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(n(id));
  });
  app.delete('/api/master/:table/:id', (req) => {
    const { table, id } = req.params as { table: string; id: string };
    if (!MASTER[table]) throw notFound('ملف غير معروف');
    try {
      db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(n(id));
    } catch (e) {
      if (fkError(e)) throw bad('لا يمكن الحذف: هذا السجل مستعمل في فواتير أو ملفات أخرى');
      throw e;
    }
    return { ok: true };
  });

  /* ---------- accounts (customers, suppliers, chart of accounts) ---------- */
  app.get('/api/accounts', (req) => {
    const { kind, q } = req.query as Q;
    const where: string[] = [];
    const args: unknown[] = [];
    if (kind && kind !== 'all') { where.push('a.kind = ?'); args.push(kind); }
    if (kind === 'party') { where.splice(where.indexOf('a.kind = ?'), 1); args.splice(args.indexOf('party'), 1); where.push("a.kind IN ('customer','supplier')"); }
    if (q) { where.push('(a.name LIKE ? OR a.code LIKE ? OR a.id = ?)'); args.push(`%${q}%`, `%${q}%`, n(q)); }
    return db
      .prepare(
        `SELECT a.*,
                COALESCE((SELECT SUM(l.debit - l.credit) FROM journal_lines l WHERE l.account_id = a.id), 0) AS balance,
                COALESCE((SELECT SUM(m.given - m.returned - m.broken) FROM empty_moves m WHERE m.account_id = a.id), 0) AS empties,
                r.name AS region_name, r.code AS region_code
           FROM accounts a LEFT JOIN regions r ON r.id = a.region_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.code`,
      )
      .all(...(args as never[]));
  });
  app.get('/api/accounts/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const a = db.prepare('SELECT a.*, r.name AS region_name, r.code AS region_code, r.category AS region_category FROM accounts a LEFT JOIN regions r ON r.id = a.region_id WHERE a.id = ?').get(id);
    if (!a) throw notFound('الحساب غير موجود');
    return { ...(a as object), balance: balanceOf(db, id), empties: emptiesBalanceOf(db, id) };
  });
  app.post('/api/accounts', (req) => {
    const b = req.body as Record<string, any>;
    if (!String(b.name ?? '').trim()) throw bad('الاسم مطلوب');
    const kind = String(b.kind ?? 'customer');
    let code = String(b.code ?? '').trim();
    let parent: number | null = b.parent_id ? n(b.parent_id) : null;
    if (kind === 'customer' || kind === 'supplier') {
      parent = acc(db, ACC.PARTIES);
      if (!code) code = nextPartyCode(db, b.region_id);
    }
    if (!code) throw bad('رقم الحساب مطلوب');
    if (db.prepare('SELECT 1 FROM accounts WHERE code = ?').get(code)) throw bad(`رقم الحساب ${code} مستعمل`);
    const r = db
      .prepare(
        `INSERT INTO accounts(code, name, kind, parent_id, region_id, address, phone, credit_limit, commission_rate, currency, sell_gross,
                              title, honorific, fax, email, branch, porterage_rate, plastic_cost, plastic_pricing, partner_commission,
                              partner_account, supplier_account)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(code, b.name.trim(), kind, parent, b.region_id || null, b.address ?? '', b.phone ?? '', n(b.credit_limit),
        b.commission_rate === '' || b.commission_rate == null ? null : n(b.commission_rate), b.currency === 'USD' ? 'USD' : 'LBP',
        b.sell_gross ? 1 : 0, b.title ?? 'السيد', b.honorific ?? 'المحترم', b.fax ?? '', b.email ?? '', b.branch ?? 'local',
        b.porterage_rate === '' || b.porterage_rate == null ? null : n(b.porterage_rate), n(b.plastic_cost), b.plastic_pricing ?? '',
        b.partner_commission === '' || b.partner_commission == null ? null : n(b.partner_commission), b.partner_account ?? '', b.supplier_account ?? '');
    return db.prepare('SELECT * FROM accounts WHERE id = ?').get(r.lastInsertRowid);
  });
  app.get('/api/accounts/next-code', (req) => ({ code: nextPartyCode(db, (req.query as Q).region_id) }));
  app.put('/api/accounts/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const b = req.body as Record<string, any>;
    const cols = ['name', 'region_id', 'address', 'phone', 'credit_limit', 'commission_rate', 'active', 'currency', 'sell_gross', 'title',
      'honorific', 'fax', 'email', 'branch', 'porterage_rate', 'plastic_cost', 'plastic_pricing', 'partner_commission', 'partner_account',
      'supplier_account', 'kind'].filter((c) => b[c] !== undefined);
    if (b.kind !== undefined && b.kind !== 'customer' && b.kind !== 'supplier') throw bad('نوع غير صالح');
    if (!cols.length) throw bad('لا يوجد تعديل');
    db.prepare(`UPDATE accounts SET ${cols.map((c) => `${c} = ?`).join(',')} WHERE id = ? AND is_system = 0`)
      .run(...cols.map((c) => (b[c] === '' && ['region_id', 'credit_limit', 'commission_rate', 'porterage_rate', 'plastic_cost', 'partner_commission'].includes(c) ? null : b[c])), id);
    return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  });
  app.delete('/api/accounts/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const a = db.prepare('SELECT is_system FROM accounts WHERE id = ?').get(id) as { is_system: number } | undefined;
    if (!a) throw notFound('الحساب غير موجود');
    if (a.is_system) throw bad('لا يمكن حذف حساب أساسي من النظام');
    try {
      db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    } catch (e) {
      if (fkError(e)) throw bad('لا يمكن الحذف: الحساب عليه حركات. أوقفه بدلاً من الحذف.');
      throw e;
    }
    return { ok: true };
  });

  /* ---------- lots ---------- */
  app.get('/api/lots', (req) => {
    const { item_id } = req.query as Q;
    return openLots(db, item_id ? n(item_id) : undefined);
  });

  /* ---------- sales ---------- */
  app.get('/api/sales', (req) => {
    const { date, from, to, customer_id } = req.query as Q;
    const where: string[] = [];
    const args: unknown[] = [];
    if (date) { where.push('s.date = ?'); args.push(date); }
    if (from) { where.push('s.date >= ?'); args.push(from); }
    if (to) { where.push('s.date <= ?'); args.push(to); }
    if (customer_id) { where.push('s.customer_id = ?'); args.push(n(customer_id)); }
    return db
      .prepare(
        `SELECT s.*, a.name AS customer_name, (SELECT COUNT(*) FROM sale_lines sl WHERE sl.sale_id = s.id) AS line_count
           FROM sales s JOIN accounts a ON a.id = s.customer_id
           ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.id DESC LIMIT 500`,
      )
      .all(...(args as never[]));
  });
  app.get('/api/sales/next-no', () => {
    const s = getSettings(db);
    const max = (db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM sales').get() as { m: number }).m;
    return { no: Math.max(s.next_sale_no, max + 1) };
  });
  app.get('/api/sales/:id', (req) => getSale(db, n((req.params as { id: string }).id)));
  app.post('/api/sales', (req) => saveSale(db, req.body as SaleInput));
  app.put('/api/sales/:id', (req) => saveSale(db, req.body as SaleInput, n((req.params as { id: string }).id)));
  app.delete('/api/sales/:id', (req) => {
    deleteSale(db, n((req.params as { id: string }).id));
    return { ok: true };
  });

  /* ---------- receipts ---------- */
  app.get('/api/receipts', (req) => {
    const { date, status, supplier_id } = req.query as Q;
    const where: string[] = [];
    const args: unknown[] = [];
    if (date) { where.push('r.date = ?'); args.push(date); }
    if (status) { where.push('r.status = ?'); args.push(status); }
    if (supplier_id) { where.push('r.supplier_id = ?'); args.push(n(supplier_id)); }
    return db
      .prepare(
        `SELECT r.*, a.name AS supplier_name, (SELECT COUNT(*) FROM receipt_lines rl WHERE rl.receipt_id = r.id) AS line_count
           FROM receipts r JOIN accounts a ON a.id = r.supplier_id
           ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.id DESC LIMIT 500`,
      )
      .all(...(args as never[]));
  });
  app.get('/api/receipts/next-no', () => {
    const s = getSettings(db);
    const max = (db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM receipts').get() as { m: number }).m;
    return { no: Math.max(s.next_receipt_no, max + 1) };
  });
  app.get('/api/receipts/:id', (req) => getReceipt(db, n((req.params as { id: string }).id)));
  app.post('/api/receipts', (req) => saveReceipt(db, req.body as ReceiptInput));
  app.put('/api/receipts/:id', (req) => saveReceipt(db, req.body as ReceiptInput, n((req.params as { id: string }).id)));
  app.delete('/api/receipts/:id', (req) => {
    deleteReceipt(db, n((req.params as { id: string }).id));
    return { ok: true };
  });
  app.get('/api/receipts/:id/settlement', (req) => {
    const q = req.query as Q;
    const num = (k: string) => (q[k] !== undefined && q[k] !== '' ? n(q[k]) : undefined);
    return settlementPreview(db, n((req.params as { id: string }).id), {
      commission_rate: num('commission_rate'), transport: num('transport'), porterage: num('porterage'), plastic: num('plastic'), carton: num('carton'),
    });
  });
  app.post('/api/receipts/:id/settle', (req) => settle(db, n((req.params as { id: string }).id), (req.body ?? {}) as never));
  app.post('/api/receipts/:id/unsettle', (req) => {
    unsettle(db, n((req.params as { id: string }).id));
    return { ok: true };
  });

  /* ---------- vouchers ---------- */
  app.get('/api/vouchers', (req) => {
    const { date } = req.query as Q;
    return db
      .prepare(
        `SELECT v.*, a.name AS account_name, a.code AS account_code FROM vouchers v JOIN accounts a ON a.id = v.account_id
          ${date ? 'WHERE v.date = ?' : ''} ORDER BY v.id DESC LIMIT 500`,
      )
      .all(...(date ? [date] : []));
  });
  app.post('/api/vouchers', (req) => saveVoucher(db, req.body as never));
  app.delete('/api/vouchers/:id', (req) => {
    deleteVoucher(db, n((req.params as { id: string }).id));
    return { ok: true };
  });

  /* ---------- reports ---------- */
  app.get('/api/reports/statement/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const { from, to } = req.query as Q;
    const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
    if (!a) throw notFound('الحساب غير موجود');
    const opening = from && isISODate(from)
      ? (db.prepare(
          'SELECT COALESCE(SUM(l.debit - l.credit),0) AS b FROM journal_lines l JOIN journal j ON j.id = l.journal_id WHERE l.account_id = ? AND j.date < ?',
        ).get(id, from) as { b: number }).b
      : 0;
    const rows = db
      .prepare(
        `SELECT j.id AS journal_id, j.date, j.description, j.source, j.source_id, l.debit, l.credit
           FROM journal_lines l JOIN journal j ON j.id = l.journal_id
          WHERE l.account_id = ? ${from ? 'AND j.date >= ?' : ''} ${to ? 'AND j.date <= ?' : ''}
          ORDER BY j.date, j.id`,
      )
      .all(...([id, from, to].filter((x) => x !== undefined) as never[])) as { debit: number; credit: number }[];
    let run = opening;
    const lines = rows.map((r) => ({ ...r, balance: (run += r.debit - r.credit) }));
    return { account: a, opening, lines, closing: run, empties: emptiesBalanceOf(db, id) };
  });

  app.get('/api/reports/trial-balance', (req) => {
    const { to } = req.query as Q;
    return db
      .prepare(
        `SELECT a.id, a.code, a.name, a.kind,
                COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit
           FROM accounts a
           LEFT JOIN journal_lines l ON l.account_id = a.id
           LEFT JOIN journal j ON j.id = l.journal_id
          WHERE ${to ? '(j.date IS NULL OR j.date <= ?)' : '1=1'}
          GROUP BY a.id HAVING debit <> 0 OR credit <> 0 ORDER BY a.code`,
      )
      .all(...(to ? [to] : []));
  });

  app.get('/api/reports/daily-sales', (req) => {
    const { date } = req.query as Q;
    const d = date && isISODate(date) ? date : localToday();
    const sales = db
      .prepare(
        `SELECT s.id, s.type, s.net * s.rate AS net, s.payment * s.rate AS payment, a.name AS customer_name
           FROM sales s JOIN accounts a ON a.id = s.customer_id WHERE s.date = ? ORDER BY s.id`,
      )
      .all(d);
    const byItem = db
      .prepare(
        `SELECT i.id, i.name, SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END) AS qty,
                SUM(CASE s.type WHEN 'sale' THEN sl.net_weight ELSE -sl.net_weight END) AS weight,
                SUM(CASE s.type WHEN 'sale' THEN sl.total*s.rate ELSE -sl.total*s.rate END) AS total
           FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id JOIN items i ON i.id = sl.item_id
          WHERE s.date = ? GROUP BY i.id ORDER BY total DESC`,
      )
      .all(d);
    const cash = balanceOfDay(db, d);
    return { date: d, sales, byItem, cash };
  });

  app.get('/api/reports/overdue', (req) => {
    const { min } = req.query as Q;
    return db
      .prepare(
        `SELECT a.id, a.code, a.name, a.phone, a.credit_limit,
                COALESCE(SUM(l.debit - l.credit),0) AS balance,
                (SELECT MAX(s.date) FROM sales s WHERE s.customer_id = a.id) AS last_sale,
                (SELECT MAX(v.date) FROM vouchers v WHERE v.account_id = a.id AND v.kind = 'in') AS last_payment
           FROM accounts a LEFT JOIN journal_lines l ON l.account_id = a.id
          WHERE a.kind = 'customer' GROUP BY a.id HAVING balance > ? ORDER BY balance DESC`,
      )
      .all(n(min));
  });

  /* ---------- backup ---------- */
  app.post('/api/backup', async () => {
    const file = await backupNow(db);
    await copyOut();
    return { file, ...backupStatus() };
  });
  app.get('/api/backup-status', () => backupStatus());
  app.get('/api/backups', () => listBackups());
}

function balanceOfDay(db: DB, date: string) {
  const cash = acc(db, ACC.CASH);
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN j.date < ? THEN l.debit - l.credit ELSE 0 END),0) AS opening,
              COALESCE(SUM(CASE WHEN j.date = ? THEN l.debit ELSE 0 END),0) AS cash_in,
              COALESCE(SUM(CASE WHEN j.date = ? THEN l.credit ELSE 0 END),0) AS cash_out
         FROM journal_lines l JOIN journal j ON j.id = l.journal_id WHERE l.account_id = ? AND j.date <= ?`,
    )
    .get(date, date, date, cash, date) as { opening: number; cash_in: number; cash_out: number };
  return { ...r, closing: r.opening + r.cash_in - r.cash_out };
}
