/**
 * Screens and reports rebuilt from the old program's photos:
 * ادخال المقبوضات والمدفوعات, كشف حساب, كشف تفصيلي/زبون/كميات, تقرير موردين (أمانة / شراء / نقلات / بازارات),
 * مقارنة استلامات ومبيعات, أرصدة حسابات (2), ميزان المراجعة.
 */
import type { FastifyInstance } from 'fastify';
import type { DB } from './db.js';
import { assertOpen, bad, emptiesBalanceOf, getSettings, isISODate, n, notFound, post, unpost } from './ledger.js';
import {
  deleteCashVoucher, getCashVoucher, MODE_TITLE, nextCashVoucherNo, saveCashVoucher, settlementPreview, type CashVoucherInput,
} from './documents.js';

type Q = Record<string, string | undefined>;

/** Account-number range: من حساب "6" … الى حساب "9" means codes starting 6 to 9. */
function codeRange(col: string, from: string | undefined, to: string | undefined, args: unknown[]) {
  const w: string[] = [];
  if (from) { w.push(`${col} >= ?`); args.push(from); }
  if (to) { w.push(`SUBSTR(${col}, 1, ?) <= ?`); args.push(to.length, to); }
  return w;
}
const dateRange = (col: string, q: Q, args: unknown[]) => {
  const w: string[] = [];
  if (q.from && isISODate(q.from)) { w.push(`${col} >= ?`); args.push(q.from); }
  if (q.to && isISODate(q.to)) { w.push(`${col} <= ?`); args.push(q.to); }
  return w;
};

export function registerOldReports(app: FastifyInstance, db: DB) {
  /* ================= ادخال المقبوضات والمدفوعات ================= */
  app.get('/api/cash-vouchers', (req) => {
    const { date, mode } = req.query as Q;
    const args: unknown[] = [];
    const w: string[] = [];
    if (date) { w.push('v.date = ?'); args.push(date); }
    if (mode) { w.push('v.mode = ?'); args.push(mode); }
    return (db
      .prepare(
        `SELECT v.*, (SELECT SUM(amount_lbp) FROM cash_voucher_lines l WHERE l.voucher_id = v.id) AS total_lbp,
                (SELECT COUNT(*) FROM cash_voucher_lines l WHERE l.voucher_id = v.id) AS line_count
           FROM cash_vouchers v ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY v.id DESC LIMIT 500`,
      )
      .all(...(args as never[])) as { mode: keyof typeof MODE_TITLE }[]).map((v) => ({ ...v, title: MODE_TITLE[v.mode] }));
  });
  /* ================= سندات قيد (journal vouchers) — must always balance ================= */
  type JvLine = { account_id: number; side: 'm' | 'd'; amount: number; note?: string };
  const jvSave = (b: { date: string; doc_no?: string; note?: string; lines: JvLine[] }, editId?: number) =>
    db.transaction(() => {
      if (!isISODate(b.date)) throw bad('التاريخ غير صحيح');
      assertOpen(db, b.date);
      const lines = (b.lines ?? []).filter((l) => l.account_id && n(l.amount));
      if (lines.length < 2) throw bad('سند القيد يحتاج سطرين على الأقل');
      const dr = lines.filter((l) => l.side === 'm').reduce((a, l) => a + Math.round(n(l.amount)), 0);
      const cr = lines.filter((l) => l.side !== 'm').reduce((a, l) => a + Math.round(n(l.amount)), 0);
      if (dr !== cr) throw bad(`سند القيد غير متوازن: مجموع مدين ${dr.toLocaleString('en-US')} ≠ مجموع دائن ${cr.toLocaleString('en-US')}`);
      let id = editId;
      if (editId) {
        const old = db.prepare('SELECT date FROM journal_vouchers WHERE id = ?').get(editId) as { date: string } | undefined;
        if (!old) throw notFound('السند غير موجود');
        assertOpen(db, old.date);
        unpost(db, 'jv', editId);
        db.prepare('UPDATE journal_vouchers SET date=?, doc_no=?, note=? WHERE id=?').run(b.date, b.doc_no ?? '', b.note ?? '', editId);
      } else {
        id = n((db.prepare('SELECT COALESCE(MAX(id),0)+1 AS m FROM journal_vouchers').get() as { m: number }).m);
        db.prepare('INSERT INTO journal_vouchers(id, date, doc_no, note) VALUES (?,?,?,?)').run(id, b.date, b.doc_no ?? '', b.note ?? '');
      }
      for (const l of lines) if (!db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(n(l.account_id))) throw bad('الحساب غير موجود');
      post(db, {
        date: b.date, description: b.note || `سند قيد رقم ${id}`, source: 'jv', source_id: id!,
        lines: lines.map((l) => (l.side === 'm' ? { account_id: n(l.account_id), debit: n(l.amount), note: l.note ?? '' } : { account_id: n(l.account_id), credit: n(l.amount), note: l.note ?? '' })),
      });
      return jvGet(id!);
    })();
  const jvGet = (id: number) => {
    const v = db.prepare('SELECT * FROM journal_vouchers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!v) throw notFound('السند غير موجود');
    const lines = db
      .prepare(
        `SELECT l.account_id, a.code, a.name, l.debit, l.credit, l.note FROM journal_lines l JOIN journal j ON j.id = l.journal_id
           JOIN accounts a ON a.id = l.account_id WHERE j.source = 'jv' AND j.source_id = ? ORDER BY l.id`,
      )
      .all(id);
    return { ...v, lines };
  };
  app.get('/api/jv/next-no', () => ({ no: n((db.prepare('SELECT COALESCE(MAX(id),0)+1 AS m FROM journal_vouchers').get() as { m: number }).m) }));
  app.get('/api/jv/:id', (req) => jvGet(n((req.params as { id: string }).id)));
  app.post('/api/jv', (req) => jvSave(req.body as never));
  app.put('/api/jv/:id', (req) => jvSave(req.body as never, n((req.params as { id: string }).id)));
  app.delete('/api/jv/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const v = db.prepare('SELECT date FROM journal_vouchers WHERE id = ?').get(id) as { date: string } | undefined;
    if (!v) throw notFound('السند غير موجود');
    assertOpen(db, v.date);
    db.transaction(() => { unpost(db, 'jv', id); db.prepare('DELETE FROM journal_vouchers WHERE id = ?').run(id); })();
    return { ok: true };
  });

  /* ================= طباعة فواتير موردين: mark receipts as printed ================= */
  app.post('/api/receipts-printed', (req) => {
    const ids = ((req.body as { ids?: number[] })?.ids ?? []).map(n).filter(Boolean);
    const up = db.prepare('UPDATE receipts SET printed = 1 WHERE id = ?');
    db.transaction(() => { for (const id of ids) up.run(id); })();
    return { ok: true, count: ids.length };
  });

  /** record ids for the navigator buttons (|◀ ◀ ▶ ▶|) */
  app.get('/api/nav/:table', (req) => {
    const t = (req.params as { table: string }).table;
    const table = ({ sales: 'sales', receipts: 'receipts', 'cash-vouchers': 'cash_vouchers', jv: 'journal_vouchers' } as Record<string, string>)[t];
    if (!table) throw notFound('غير موجود');
    return (db.prepare(`SELECT id FROM ${table} ORDER BY id`).all() as { id: number }[]).map((r) => r.id);
  });
  app.get('/api/cash-vouchers/next-no', () => ({ no: nextCashVoucherNo(db) }));
  app.get('/api/cash-vouchers/:id', (req) => getCashVoucher(db, n((req.params as { id: string }).id)));
  app.post('/api/cash-vouchers', (req) => saveCashVoucher(db, req.body as CashVoucherInput));
  app.put('/api/cash-vouchers/:id', (req) => saveCashVoucher(db, req.body as CashVoucherInput, n((req.params as { id: string }).id)));
  app.delete('/api/cash-vouchers/:id', (req) => {
    deleteCashVoucher(db, n((req.params as { id: string }).id));
    return { ok: true };
  });

  /* ================= كشف حساب (one or a range of accounts) ================= */
  app.get('/api/reports/statement2', (req) => {
    const q = req.query as Q;
    const rate = n(getSettings(db).usd_rate) || 1500;
    const k = q.currency === 'USD' ? 1 / rate : 1;
    const args: unknown[] = [];
    const w = codeRange('code', q.from_code, q.to_code || q.from_code, args);
    if (!w.length) return [];
    const accounts = db.prepare(`SELECT id, code, name, title, honorific, phone FROM accounts WHERE ${w.join(' AND ')} ORDER BY code`).all(...(args as never[])) as {
      id: number; code: string; name: string;
    }[];
    const today = new Date().toISOString().slice(0, 10);
    return accounts.map((a) => {
      const opening = q.from && isISODate(q.from)
        ? (db.prepare('SELECT COALESCE(SUM(l.debit - l.credit),0) AS b FROM journal_lines l JOIN journal j ON j.id = l.journal_id WHERE l.account_id = ? AND j.date < ?')
            .get(a.id, q.from) as { b: number }).b
        : 0;
      const largs: unknown[] = [a.id];
      const lw = dateRange('j.date', q, largs);
      const rows = db
        .prepare(
          `SELECT j.date, j.source, j.source_id AS doc, COALESCE(NULLIF(l.note, ''), j.description) AS description, l.debit, l.credit
             FROM journal_lines l JOIN journal j ON j.id = l.journal_id
            WHERE l.account_id = ? ${lw.length ? 'AND ' + lw.join(' AND ') : ''} ORDER BY j.date, j.id, l.id`,
        )
        .all(...(largs as never[])) as { debit: number; credit: number }[];
      let run = opening;
      const lines = rows.map((r) => ({ ...r, debit: r.debit * k, credit: r.credit * k, balance: (run += (r.debit - r.credit)) * k }));
      const period = { debit: lines.reduce((x, l) => x + l.debit, 0), credit: lines.reduce((x, l) => x + l.credit, 0) };
      const toDate = db
        .prepare(
          `SELECT COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit FROM journal_lines l JOIN journal j ON j.id = l.journal_id
            WHERE l.account_id = ? AND j.date <= ?`,
        )
        .get(a.id, today) as { debit: number; credit: number };
      const lastPay = db
        .prepare(
          `SELECT j.date, l.credit AS amount FROM journal_lines l JOIN journal j ON j.id = l.journal_id
            WHERE l.account_id = ? AND l.credit > 0 AND j.source IN ('cvoucher','voucher','sale') ORDER BY j.date DESC, j.id DESC LIMIT 1`,
        )
        .get(a.id) as { date: string; amount: number } | undefined;
      return {
        account: a, opening: opening * k, lines, period: { ...period, balance: (opening * k) + period.debit - period.credit },
        to_date: { debit: toDate.debit * k, credit: toDate.credit * k, balance: (toDate.debit - toDate.credit) * k },
        closing: run * k, last_payment: lastPay ? { date: lastPay.date, amount: lastPay.amount * k } : null,
        empties: emptiesBalanceOf(db, a.id),
      };
    });
  });

  /* ================= كشف تفصيلي/زبون/كميات ================= */
  app.get('/api/reports/detailed-qty', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = dateRange('s.date', q, args);
    if (q.account_id) { w.push('s.customer_id = ?'); args.push(n(q.account_id)); }
    if (q.item_id) { w.push('sl.item_id = ?'); args.push(n(q.item_id)); }
    return db
      .prepare(
        `SELECT s.id AS sale_id, s.date, s.type, a.name AS customer, i.code AS item_code, i.name AS item_name, p.name AS packaging_name,
                sl.qty, sl.gross, sl.net_weight, sl.price, sl.total * s.rate AS total, rl.receipt_id, sup.name AS supplier
           FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id JOIN accounts a ON a.id = s.customer_id
           JOIN items i ON i.id = sl.item_id LEFT JOIN packaging p ON p.id = sl.packaging_id
           LEFT JOIN receipt_lines rl ON rl.id = sl.receipt_line_id LEFT JOIN receipts rc ON rc.id = rl.receipt_id
           LEFT JOIN accounts sup ON sup.id = rc.supplier_id
          ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY s.id, sl.line_no DESC LIMIT 5000`,
      )
      .all(...(args as never[]));
  });

  /* ================= تقرير موردين ================= */
  const receiptSales = db.prepare(
    `SELECT COALESCE(SUM(CASE s.type WHEN 'sale' THEN sl.total * s.rate ELSE -sl.total * s.rate END), 0) AS sales,
            COALESCE(SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END), 0) AS sold
       FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id JOIN receipt_lines rl ON rl.id = sl.receipt_line_id WHERE rl.receipt_id = ?`,
  );
  const receiptQty = db.prepare('SELECT COALESCE(SUM(qty),0) AS qty FROM receipt_lines WHERE receipt_id = ?');

  app.get('/api/reports/suppliers', (req) => {
    const q = req.query as Q;
    const kind = q.kind ?? 'consignment';
    const args: unknown[] = [];
    const w = dateRange('r.date', q, args);
    if (q.account_id) { w.push('r.supplier_id = ?'); args.push(n(q.account_id)); }
    if (kind === 'consignment') w.push("r.type = 'consignment'");
    if (kind === 'purchase') w.push("r.type = 'purchase'");
    if (kind === 'bazaars') w.push('r.bazaar_id IS NOT NULL');
    if (q.status === 'open' || q.status === 'closed') { w.push('r.status = ?'); args.push(q.status); }
    const receipts = db
      .prepare(
        `SELECT r.*, a.name AS supplier, b.name AS bazaar FROM receipts r JOIN accounts a ON a.id = r.supplier_id
           LEFT JOIN bazaars b ON b.id = r.bazaar_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY r.date, r.id`,
      )
      .all(...(args as never[])) as Record<string, any>[];
    return receipts.map((r) => {
      const s = receiptSales.get(r.id) as { sales: number; sold: number };
      const qty = (receiptQty.get(r.id) as { qty: number }).qty;
      // شراء = what the goods cost the shop: purchase price, or what the farmer gets on a consignment
      let purchase = r.subtotal;
      if (r.type === 'consignment') purchase = r.status === 'closed' ? r.settled_net + (r.settled_transport ?? 0) : settlementPreview(db, r.id).net;
      const transport = r.type === 'purchase' ? r.porterage : 0;
      return {
        id: r.id, date: r.date, type: r.type, status: r.status, supplier: r.supplier, truck_no: r.truck_no || '0', bazaar: r.bazaar ?? '',
        qty, sold: s.sold, sales: Math.round(s.sales), purchase: Math.round(purchase), transport,
        profit: Math.round(s.sales - purchase - transport), net: r.status === 'closed' ? r.settled_net : r.net,
      };
    });
  });

  /* ================= مقارنة استلامات ومبيعات (lines not fully sold) ================= */
  app.get('/api/reports/compare-lines', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = dateRange('r.date', q, args);
    return (db
      .prepare(
        `SELECT * FROM (
           SELECT r.date, r.id AS receipt_id, a.name AS supplier, i.name AS item_name, p.name AS packaging_name, rl.qty AS received,
                  COALESCE((SELECT SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END) FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id
                             WHERE sl.receipt_line_id = rl.id), 0) AS sold,
                  rl.price, rl.weight, r.type,
                  COALESCE((SELECT SUM(CASE s.type WHEN 'sale' THEN sl.net_weight ELSE -sl.net_weight END) FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id
                             WHERE sl.receipt_line_id = rl.id), 0) AS sold_weight
             FROM receipt_lines rl JOIN receipts r ON r.id = rl.receipt_id JOIN accounts a ON a.id = r.supplier_id
             JOIN items i ON i.id = rl.item_id LEFT JOIN packaging p ON p.id = rl.packaging_id
            WHERE r.status = 'open' ${w.length ? 'AND ' + w.join(' AND ') : ''})
         WHERE received - sold > 0.0001 ORDER BY supplier, date, receipt_id`,
      )
      .all(...(args as never[])) as Record<string, any>[]).map((r): Record<string, any> => {
        // سعر فردي = "شو بعد عندي من كل شي وحقهن كلهن": value of what is still on hand = remaining × price of the receipt line
        // (by weight when it was received by the kilo). أمانة lines with no price typed show 0, like the old program.
        const left = r.received - r.sold;
        const value = Math.round(r.weight > 0 ? Math.max(0, r.weight - r.sold_weight) * r.price : left * r.price);
        return { ...r, remaining: left, value };
      })
      // accountant's notes: مقارنة استلامات ومبيعات goes by the supplier name in alphabetical order (حسب الأحرف)
      .sort((x, y) => String(x.supplier).localeCompare(String(y.supplier), 'ar') || String(x.date).localeCompare(String(y.date)) || x.receipt_id - y.receipt_id);
  });

  /* ================= أرصدة حسابات (2) ================= */
  app.get('/api/reports/balances2', (req) => {
    const q = req.query as Q;
    const args: unknown[] = [];
    const w = codeRange('a.code', q.from_code, q.to_code, args);
    const having = q.sign === 'ours' ? 'HAVING balance > 0' : q.sign === 'theirs' ? 'HAVING balance < 0' : 'HAVING balance <> 0';
    return (db
      .prepare(
        `SELECT a.id, a.code, a.name, a.phone, COALESCE(SUM(l.debit - l.credit), 0) AS balance
           FROM accounts a LEFT JOIN journal_lines l ON l.account_id = a.id
          WHERE a.kind IN ('customer','supplier','liability','asset','cash') ${w.length ? 'AND ' + w.join(' AND ') : ''}
          GROUP BY a.id ${having}`,
      )
      .all(...(args as never[])) as { id: number; name: string; code: string }[])
      // old program prints أرصدة الحسابات in alphabetical order of the name (ابراهيم… ابو… احمد…), not by account number
      .sort((x, y) => x.name.localeCompare(y.name, 'ar') || x.code.localeCompare(y.code))
      .map((r) => ({ ...r, empties: emptiesBalanceOf(db, r.id) }));
  });

  /* ================= ميزان المراجعة ================= */
  app.get('/api/reports/trial2', (req) => {
    const q = req.query as Q;
    const rate = n(getSettings(db).usd_rate) || 1500;
    const k = q.currency === 'USD' ? 1 / rate : 1;
    const args: unknown[] = [];
    const jw = dateRange('j.date', q, args);
    const aw = codeRange('a.code', q.from_code, q.to_code, args);
    // only the movements inside the period count (a date filter in the JOIN alone would still add every line)
    const rows = db
      .prepare(
        `SELECT a.id, a.code, a.name, COALESCE(SUM(m.debit),0) AS debit, COALESCE(SUM(m.credit),0) AS credit
           FROM accounts a
           LEFT JOIN (SELECT l.account_id, l.debit, l.credit FROM journal_lines l JOIN journal j ON j.id = l.journal_id
                      ${jw.length ? 'WHERE ' + jw.join(' AND ') : ''}) m ON m.account_id = a.id
          ${aw.length ? 'WHERE ' + aw.join(' AND ') : ''}
          GROUP BY a.id ORDER BY a.code`,
      )
      .all(...(args as never[])) as { code: string; name: string; debit: number; credit: number }[];
    const withZero = q.zero === '1';
    const main = q.main === '1';
    type Row = { code: string; name: string; debit: number; credit: number };
    let list: Row[] = rows.map((r) => ({ ...r, debit: r.debit * k, credit: r.credit * k }));
    if (main) {
      // حسابات رئيسية: one line per main account (first 3 digits)
      const m = new Map<string, Row>();
      for (const r of list) {
        const key = r.code.slice(0, 3);
        const g = m.get(key) ?? { code: key, name: '', debit: 0, credit: 0 };
        g.debit += r.debit; g.credit += r.credit;
        if (r.code === key || !g.name) g.name = r.code === key ? r.name : g.name || r.name;
        m.set(key, g);
      }
      list = [...m.values()];
    }
    if (!withZero) list = list.filter((r) => Math.abs(r.debit) > 0.004 || Math.abs(r.credit) > 0.004);
    // group by الفئة (first 3 digits of the account number)
    const groups = new Map<string, Row[]>();
    for (const r of list) {
      const g = r.code.slice(0, 3);
      groups.set(g, [...(groups.get(g) ?? []), r]);
    }
    const out = [...groups.entries()].map(([group, rs]) => {
      const lines = rs.map((r) => {
        const b = r.debit - r.credit;
        return { ...r, bal_debit: b > 0 ? b : 0, bal_credit: b < 0 ? -b : 0 };
      });
      const s = (f: 'debit' | 'credit' | 'bal_debit' | 'bal_credit') => lines.reduce((x, l) => x + l[f], 0);
      return { group, lines, total: { debit: s('debit'), credit: s('credit'), bal_debit: s('bal_debit'), bal_credit: s('bal_credit') } };
    });
    const debit = out.reduce((x, g) => x + g.total.debit, 0), credit = out.reduce((x, g) => x + g.total.credit, 0);
    const net = debit - credit;
    return { groups: out, total: { debit, credit, bal_debit: net > 0 ? net : 0, bal_credit: net < 0 ? -net : 0 } };
  });

  app.get('/api/receipts/:id/settlement-full', (req) => {
    const r = settlementPreview(db, n((req.params as { id: string }).id));
    if (!r) throw notFound('الاستلام غير موجود');
    return r;
  });
}
