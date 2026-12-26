import type { DB } from './db.js';
import { ACC } from './seed.js';
import { acc, assertOpen, bad, localToday, getSettings, isISODate, n, notFound, post, roundMoney, setSettings, unpost, type PostLine } from './ledger.js';

/* ------------------------------------------------------------------ helpers */

function nextNo(db: DB, table: 'sales' | 'receipts', key: 'next_sale_no' | 'next_receipt_no') {
  const s = getSettings(db);
  const max = (db.prepare(`SELECT COALESCE(MAX(id), 0) AS m FROM ${table}`).get() as { m: number }).m;
  return Math.max(n(s[key]) || 1, max + 1);
}

/** Adds a rounding line so integer-rounded L.L. lines always balance. */
function balanced(db: DB, lines: PostLine[]): PostLine[] {
  const r = lines.map((l) => ({ ...l, debit: Math.round(l.debit ?? 0), credit: Math.round(l.credit ?? 0) }));
  const diff = r.reduce((a, l) => a + l.debit - l.credit, 0);
  if (diff !== 0) r.push({ account_id: acc(db, ACC.ROUNDING), debit: diff < 0 ? -diff : 0, credit: diff > 0 ? diff : 0 });
  return r;
}

type Acct = {
  id: number; name: string; kind: string; commission_rate: number | null; porterage_rate: number | null;
  sell_gross: number; plastic_cost: number;
};
/** Customers and suppliers are one file in the old program: any person account can buy and sell. */
function account(db: DB, id: unknown, kind?: 'party' | 'buyer') {
  const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(n(id)) as Acct | undefined;
  if (!a) throw bad('الحساب غير موجود');
  if (kind === 'party' && a.kind !== 'customer' && a.kind !== 'supplier') throw bad('اختر زبوناً أو مورداً من ملف الزبائن');
  // فاتورة مبيع: a customer/supplier, or the cash box itself (مبيع نقدي → رقم الحساب 53000001)
  if (kind === 'buyer' && a.kind !== 'customer' && a.kind !== 'supplier' && a.kind !== 'cash') throw bad('اختر زبوناً من ملف الزبائن أو رقم حساب الصندوق');
  return a;
}

/** عتالة الطرد: account rate, else the packaging's عتالة, else the default (1,000 ل.ل.). */
export function porterageRate(db: DB, acct: { porterage_rate: number | null } | null, packagingId: unknown, useDefault = true) {
  if (acct && acct.porterage_rate != null && acct.porterage_rate > 0) return acct.porterage_rate;
  const p = packagingId ? (db.prepare('SELECT porterage FROM packaging WHERE id = ?').get(n(packagingId)) as { porterage: number } | undefined) : undefined;
  if (p && p.porterage > 0) return p.porterage;
  // the 1,000 ل.ل. default is for the farmer's أمانة (تسكير); a buyer pays عتالة only when his file or the packaging says so
  return useDefault ? n(getSettings(db).porterage_default) : 0;
}

type Pack = { id: number; tare: number; porterage: number };
const packOf = (db: DB, id: unknown) =>
  (id ? (db.prepare('SELECT id, tare, porterage FROM packaging WHERE id = ?').get(n(id)) as Pack | undefined) : undefined) ?? null;

const itemExists = (db: DB, id: unknown) => !!db.prepare('SELECT 1 FROM items WHERE id = ?').get(n(id));

/* ------------------------------------------------------------------ lots */

export function lotRemaining(db: DB, receiptLineId: number, excludeSaleId?: number) {
  const row = db
    .prepare(
      `SELECT rl.qty - COALESCE((
          SELECT SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END)
            FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id
           WHERE sl.receipt_line_id = rl.id AND s.id <> ?), 0) AS remaining
         FROM receipt_lines rl WHERE rl.id = ?`,
    )
    .get(excludeSaleId ?? -1, receiptLineId) as { remaining: number } | undefined;
  return row?.remaining ?? 0;
}

export function openLots(db: DB, itemId?: number) {
  return db
    .prepare(
      `SELECT rl.id, rl.receipt_id, rl.line_no, rl.item_id, i.code AS item_code, i.name AS item_name, rl.packaging_id, p.name AS packaging_name,
              rl.qty, rl.weight, rl.price, r.type, r.date, a.name AS supplier,
              rl.qty - COALESCE((SELECT SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END)
                                   FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id
                                  WHERE sl.receipt_line_id = rl.id), 0) AS remaining,
              CASE WHEN rl.weight > 0 THEN rl.weight - COALESCE((SELECT SUM(CASE s.type WHEN 'sale' THEN sl.net_weight ELSE -sl.net_weight END)
                                   FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id
                                  WHERE sl.receipt_line_id = rl.id), 0) ELSE NULL END AS remaining_weight
         FROM receipt_lines rl
         JOIN receipts r ON r.id = rl.receipt_id
         JOIN accounts a ON a.id = r.supplier_id
         JOIN items i ON i.id = rl.item_id
         LEFT JOIN packaging p ON p.id = rl.packaging_id
        WHERE r.status = 'open' ${itemId ? 'AND rl.item_id = ?' : ''}
        ORDER BY a.name, r.date, r.id, rl.line_no`, // lot picker (old program): by supplier name, then oldest receipt first
    )
    .all(...(itemId ? [itemId] : [])) as { remaining: number }[];
}

/* ------------------------------------------------------------------ sales */

export type SaleInput = {
  date: string;
  type: 'sale' | 'return';
  customer_id: number;
  currency?: 'LBP' | 'USD';
  rate?: number;
  porterage?: number | null;
  plastic_deposit?: number;
  discount?: number;
  payment?: number;
  note?: string;
  lines: { item_id: number; packaging_id?: number; receipt_line_id?: number | null; qty?: number; gross?: number; net_weight?: number; price?: number; empties?: number; reason?: string }[];
  empties?: { empty_type_id: number; given?: number; returned?: number; broken?: number; price?: number }[];
};

export function saveSale(db: DB, input: SaleInput, editId?: number) {
  return db.transaction(() => {
    const st = getSettings(db);
    if (!isISODate(input.date)) throw bad('التاريخ غير صحيح');
    const type = input.type === 'return' ? 'return' : 'sale';
    const cust = account(db, input.customer_id, 'buyer');
    const currency = input.currency === 'USD' && st.usd_enabled ? 'USD' : 'LBP';
    const rate = currency === 'USD' ? n(input.rate) || st.usd_rate : 1;

    assertOpen(db, input.date);
    if (editId) {
      const old = db.prepare('SELECT id, date FROM sales WHERE id = ?').get(editId) as { date: string } | undefined;
      if (!old) throw notFound('الفاتورة غير موجودة');
      assertOpen(db, old.date);
      assertLotsOpen(db, editId);
    }

    const lines = (input.lines ?? []).filter((l) => l.item_id && (n(l.qty) || n(l.gross) || n(l.net_weight)));
    if (!lines.length) throw bad('أدخل صنفاً واحداً على الأقل مع الكمية');

    let subtotal = 0, autoPorterage = 0;
    const revenue = new Map<number, number>();
    const computed = lines.map((l, i) => {
      if (!itemExists(db, l.item_id)) throw bad(`السطر ${i + 1}: رقم الصنف ${l.item_id} غير موجود`);
      const pack = packOf(db, l.packaging_id);
      const qty = n(l.qty), gross = n(l.gross), price = n(l.price);
      // قائم (gross) typed → صافي = قائم − الكمية × حسم/كلغ (or = قائم when the customer is بيع قائم); else صافي typed directly
      const net_weight = gross > 0 ? (cust.sell_gross ? gross : Math.max(0, gross - qty * (pack?.tare ?? 0))) : Math.max(0, n(l.net_weight));
      const total = (net_weight > 0 ? net_weight : qty) * price;
      autoPorterage += qty * porterageRate(db, cust, pack?.id, false);
      let revenueAcc = acc(db, ACC.SALES);
      if (l.receipt_line_id) {
        const lot = db
          .prepare('SELECT rl.item_id, r.type, r.status FROM receipt_lines rl JOIN receipts r ON r.id = rl.receipt_id WHERE rl.id = ?')
          .get(n(l.receipt_line_id)) as { item_id: number; type: string; status: string } | undefined;
        if (!lot) throw bad(`السطر ${i + 1}: الاستلام غير موجود`);
        if (lot.status !== 'open') throw bad(`السطر ${i + 1}: هذا الاستلام مسكّر ولا يمكن البيع منه`);
        if (lot.item_id !== n(l.item_id)) throw bad(`السطر ${i + 1}: الصنف لا يطابق صنف الاستلام`);
        if (type === 'sale') {
          const rem = lotRemaining(db, n(l.receipt_line_id), editId);
          if (qty > rem + 1e-9) throw bad(`السطر ${i + 1}: الكمية (${qty}) أكبر من الباقي في الاستلام (${rem})`);
        }
        if (lot.type === 'consignment') revenueAcc = acc(db, ACC.CONSIGN);
      }
      subtotal += total;
      revenue.set(revenueAcc, (revenue.get(revenueAcc) ?? 0) + total);
      return { ...l, qty, gross, price, net_weight, total, packaging_id: pack?.id ?? null, receipt_line_id: l.receipt_line_id ? n(l.receipt_line_id) : null };
    });

    const empties = (input.empties ?? []).filter((e) => n(e.given) || n(e.returned) || n(e.broken));
    const plastic_price = empties.reduce((a, e) => a + n(e.broken) * n(e.price), 0);
    const porterage = input.porterage === null || input.porterage === undefined ? autoPorterage : n(input.porterage), deposit = n(input.plastic_deposit), discount = n(input.discount), payment = n(input.payment);
    const raw = subtotal + porterage + deposit + plastic_price - discount;
    const net = currency === 'LBP' ? roundMoney(raw, st.rounding) : Math.round(raw * 100) / 100;

    const id = editId ?? nextNo(db, 'sales', 'next_sale_no');
    if (editId) {
      db.prepare('DELETE FROM sale_lines WHERE sale_id = ?').run(id);
      db.prepare("DELETE FROM empty_moves WHERE source = 'sale' AND source_id = ?").run(id);
      unpost(db, 'sale', id);
      db.prepare(
        `UPDATE sales SET date=?, type=?, customer_id=?, currency=?, rate=?, subtotal=?, porterage=?, plastic_deposit=?,
                plastic_price=?, discount=?, net=?, payment=?, note=? WHERE id=?`,
      ).run(input.date, type, cust.id, currency, rate, subtotal, porterage, deposit, plastic_price, discount, net, payment, input.note ?? '', id);
    } else {
      db.prepare(
        `INSERT INTO sales(id, date, type, customer_id, currency, rate, subtotal, porterage, plastic_deposit, plastic_price, discount, net, payment, note)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(id, input.date, type, cust.id, currency, rate, subtotal, porterage, deposit, plastic_price, discount, net, payment, input.note ?? '');
      setSettings(db, { next_sale_no: id + 1 });
    }

    const insLine = db.prepare(
      `INSERT INTO sale_lines(sale_id, line_no, item_id, packaging_id, receipt_line_id, qty, gross, net_weight, price, total, empties, reason)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    computed.forEach((l, i) =>
      insLine.run(id, i + 1, n(l.item_id), l.packaging_id, l.receipt_line_id, l.qty, l.gross, l.net_weight, l.price, l.total, Math.round(n(l.empties)), l.reason ?? ''),
    );
    const insMove = db.prepare(
      "INSERT INTO empty_moves(date, account_id, empty_type_id, given, returned, broken, price, source, source_id) VALUES (?,?,?,?,?,?,?,'sale',?)",
    );
    for (const e of empties) insMove.run(input.date, cust.id, n(e.empty_type_id), n(e.given), n(e.returned), n(e.broken), n(e.price), id);

    // Ledger (L.L.). A return is the same entry with the sign flipped.
    const s = type === 'sale' ? 1 : -1, k = rate * s;
    const L: PostLine[] = [{ account_id: cust.id, debit: net * k }];
    for (const [a, v] of revenue) L.push({ account_id: a, credit: v * k });
    L.push({ account_id: acc(db, ACC.PORTERAGE), credit: porterage * k });
    L.push({ account_id: acc(db, ACC.DEPOSIT), credit: deposit * k });
    L.push({ account_id: acc(db, ACC.PLASTIC), credit: plastic_price * k });
    L.push({ account_id: acc(db, ACC.DISCOUNT), debit: discount * k });
    const desc = `${type === 'sale' ? 'ف.بيع' : 'مرتجع مبيع'} رقم ${id}`;
    post(db, { date: input.date, description: desc, source: 'sale', source_id: id, lines: balanced(db, L) });
    const cashAcc = acc(db, currency === 'USD' ? ACC.CASH_USD : ACC.CASH);
    if (payment && cust.id !== cashAcc) {
      post(db, {
        date: input.date, description: `قبض نقدي ف.بيع ${id}`, source: 'sale', source_id: id,
        lines: balanced(db, [
          { account_id: cashAcc, debit: payment * k, note: `دفعة ف.مبيع رقم ${id}/${cust.name}` },
          { account_id: cust.id, credit: payment * k, note: `دفعة ف.مبيع رقم ${id}` },
        ]),
      });
    }
    return getSale(db, id);
  })();
}

function assertLotsOpen(db: DB, saleId: number) {
  const closed = db
    .prepare(
      `SELECT r.id FROM sale_lines sl JOIN receipt_lines rl ON rl.id = sl.receipt_line_id JOIN receipts r ON r.id = rl.receipt_id
        WHERE sl.sale_id = ? AND r.status = 'closed' LIMIT 1`,
    )
    .get(saleId) as { id: number } | undefined;
  if (closed) throw bad(`لا يمكن تعديل الفاتورة: الاستلام ${closed.id} مسكّر. افتح التسكير أولاً.`);
}

export function deleteSale(db: DB, id: number) {
  db.transaction(() => {
    const old = db.prepare('SELECT date FROM sales WHERE id = ?').get(id) as { date: string } | undefined;
    assertOpen(db, old?.date);
    assertLotsOpen(db, id);
    unpost(db, 'sale', id);
    db.prepare("DELETE FROM empty_moves WHERE source = 'sale' AND source_id = ?").run(id);
    const r = db.prepare('DELETE FROM sales WHERE id = ?').run(id);
    if (!r.changes) throw notFound('الفاتورة غير موجودة');
  })();
}

export function getSale(db: DB, id: number) {
  const sale = db
    .prepare(`SELECT s.*, a.name AS customer_name, a.code AS customer_code, a.address AS customer_address, a.title AS customer_title,
                     a.honorific AS customer_honorific FROM sales s JOIN accounts a ON a.id = s.customer_id WHERE s.id = ?`)
    .get(id);
  if (!sale) throw notFound('الفاتورة غير موجودة');
  const lines = db
    .prepare(
      `SELECT sl.*, i.code AS item_code, i.name AS item_name, p.name AS packaging_name, rl.receipt_id, rl.line_no AS lot_line,
              rl.qty AS lot_qty, sup.name AS lot_supplier
         FROM sale_lines sl JOIN items i ON i.id = sl.item_id
         LEFT JOIN packaging p ON p.id = sl.packaging_id
         LEFT JOIN receipt_lines rl ON rl.id = sl.receipt_line_id
         LEFT JOIN receipts rc ON rc.id = rl.receipt_id
         LEFT JOIN accounts sup ON sup.id = rc.supplier_id
        WHERE sl.sale_id = ? ORDER BY sl.line_no`,
    )
    .all(id);
  const empties = db.prepare("SELECT * FROM empty_moves WHERE source = 'sale' AND source_id = ?").all(id);
  return { ...(sale as object), lines, empties };
}

/* ------------------------------------------------------------------ receipts */

export type ReceiptInput = {
  date: string;
  time?: string;
  type: 'consignment' | 'purchase';
  supplier_id: number;
  supplier_invoice_no?: string;
  truck_no?: string;
  bazaar_id?: number | null;
  porterage?: number;       // نقل وعتالة
  transport_note?: string;  // شرح
  payment?: number;
  payment_note?: string;
  note?: string;
  lines: { id?: number; item_id: number; packaging_id?: number; qty?: number; weight?: number; price?: number }[];
  empties?: { empty_type_id: number; received?: number; delivered?: number; broken?: number; price?: number }[];
};

export function saveReceipt(db: DB, input: ReceiptInput, editId?: number) {
  return db.transaction(() => {
    const st = getSettings(db);
    if (!isISODate(input.date)) throw bad('التاريخ غير صحيح');
    const type = input.type === 'purchase' ? 'purchase' : 'consignment';
    const sup = account(db, input.supplier_id, 'party');
    assertOpen(db, input.date);
    if (editId) {
      const old = db.prepare('SELECT status, date FROM receipts WHERE id = ?').get(editId) as { status: string; date: string } | undefined;
      if (!old) throw notFound('الاستلام غير موجود');
      assertOpen(db, old.date);
      if (old.status === 'closed') throw bad('الاستلام مسكّر. افتح التسكير قبل التعديل.');
    }
    const lines = (input.lines ?? []).filter((l) => l.item_id && n(l.qty));
    if (!lines.length) throw bad('أدخل صنفاً واحداً على الأقل مع الكمية');

    let subtotal = 0;
    const computed = lines.map((l, i) => {
      if (!itemExists(db, l.item_id)) throw bad(`السطر ${i + 1}: رقم الصنف ${l.item_id} غير موجود`);
      // أمانة: weight and price are optional (accountant: "مش لازم ياخد كلغ وسعر بس فينا نكتب فيهن"). They are kept on the line
      // (وزن باقي in the lot list, سعر فردي in مقارنة استلامات ومبيعات) but the أمانة total still comes from the sales, not from them.
      const qty = n(l.qty), weight = n(l.weight), price = n(l.price);
      const total = type === 'consignment' ? 0 : (weight > 0 ? weight : qty) * price;
      subtotal += total;
      return { ...l, qty, weight, price, total, packaging_id: packOf(db, l.packaging_id)?.id ?? null };
    });
    const empties = (input.empties ?? []).filter((e) => n(e.received) || n(e.delivered) || n(e.broken));
    const plastic = empties.reduce((a, e) => a + n(e.broken) * n(e.price), 0);
    // نقل وعتالة belongs to the أمانة (commission) invoice only; a شراء (cash purchase) invoice does not take it
    const porterage = type === 'consignment' ? n(input.porterage) : 0, payment = n(input.payment);
    // old program: الصافي = المجموع + نقل وعتالة + ثمن بلاستيك
    const net = roundMoney(subtotal + porterage + plastic, st.rounding);

    const id = editId ?? nextNo(db, 'receipts', 'next_receipt_no');
    const hdr = [input.date, input.time ?? '', type, sup.id, input.supplier_invoice_no ?? '', input.truck_no ?? '', input.bazaar_id || null,
      Math.round(subtotal), porterage, plastic, net, payment, input.note ?? '', input.transport_note ?? '', input.payment_note ?? ''] as const;
    if (editId) {
      db.prepare(
        `UPDATE receipts SET date=?, time=?, type=?, supplier_id=?, supplier_invoice_no=?, truck_no=?, bazaar_id=?, subtotal=?,
                porterage=?, plastic=?, net=?, payment=?, note=?, transport_note=?, payment_note=? WHERE id=?`,
      ).run(...hdr, id);
      // keep line ids stable: sales invoices point at them
      const keep = new Set(computed.filter((l) => l.id).map((l) => n(l.id)));
      const existing = db.prepare('SELECT id FROM receipt_lines WHERE receipt_id = ?').all(id) as { id: number }[];
      for (const e of existing) {
        if (keep.has(e.id)) continue;
        const used = db.prepare('SELECT 1 FROM sale_lines WHERE receipt_line_id = ? LIMIT 1').get(e.id);
        if (used) throw bad('لا يمكن حذف سطر من الاستلام بيع منه. احذف أو عدّل فواتير المبيع أولاً.');
        db.prepare('DELETE FROM receipt_lines WHERE id = ?').run(e.id);
      }
      db.prepare("DELETE FROM empty_moves WHERE source = 'receipt' AND source_id = ?").run(id);
      unpost(db, 'receipt', id);
    } else {
      db.prepare(
        `INSERT INTO receipts(date, time, type, supplier_id, supplier_invoice_no, truck_no, bazaar_id, subtotal, porterage, plastic, net, payment, note,
                              transport_note, payment_note, id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(...hdr, id);
      setSettings(db, { next_receipt_no: id + 1 });
    }

    // line numbers: keep old numbers, new lines continue after the highest
    let maxNo = (db.prepare('SELECT COALESCE(MAX(line_no),0) AS m FROM receipt_lines WHERE receipt_id = ?').get(id) as { m: number }).m;
    for (const l of computed) {
      if (l.id) {
        const used = lotRemaining(db, n(l.id));
        const sold = (db.prepare('SELECT qty FROM receipt_lines WHERE id = ?').get(n(l.id)) as { qty: number }).qty - used;
        if (l.qty < sold - 1e-9) throw bad(`لا يمكن تقليل الكمية لأقل من المباع (${sold})`);
        db.prepare('UPDATE receipt_lines SET item_id=?, packaging_id=?, qty=?, weight=?, price=?, total=? WHERE id=? AND receipt_id=?')
          .run(n(l.item_id), l.packaging_id, l.qty, l.weight, l.price, Math.round(l.total), n(l.id), id);
      } else {
        db.prepare('INSERT INTO receipt_lines(receipt_id, line_no, item_id, packaging_id, qty, weight, price, total) VALUES (?,?,?,?,?,?,?,?)')
          .run(id, ++maxNo, n(l.item_id), l.packaging_id, l.qty, l.weight, l.price, Math.round(l.total));
      }
    }
    const insMove = db.prepare(
      "INSERT INTO empty_moves(date, account_id, empty_type_id, given, returned, broken, price, source, source_id) VALUES (?,?,?,?,?,?,?,'receipt',?)",
    );
    // استلام = crates that came in with the goods (returned to us); واصل = crates handed to the farmer
    for (const e of empties) insMove.run(input.date, sup.id, n(e.empty_type_id), n(e.delivered), n(e.received), n(e.broken), n(e.price), id);

    if (type === 'purchase') {
      post(db, {
        date: input.date, description: `فاتورة شراء رقم 0/${id}`, source: 'receipt', source_id: id,
        lines: balanced(db, [
          { account_id: acc(db, ACC.PURCHASES), debit: subtotal },
          { account_id: acc(db, ACC.PURCHASE_EXP), debit: plastic },
          { account_id: sup.id, credit: net },
        ]),
      });
    }
    // أمانة: نقل وعتالة is deducted from the farmer at تسكير (it is the default نقل there), nothing posted now
    if (payment) {
      post(db, {
        date: input.date, description: input.payment_note || 'دفعة نقدية', source: 'receipt', source_id: id,
        lines: [
          { account_id: sup.id, debit: payment, note: input.payment_note || `د/استلام رقم ${id}` },
          { account_id: acc(db, ACC.CASH), credit: payment, note: `د/استلام رقم ${id}/${sup.name}` },
        ],
      });
    }
    return getReceipt(db, id);
  })();
}

export function deleteReceipt(db: DB, id: number) {
  db.transaction(() => {
    const r = db.prepare('SELECT status, date FROM receipts WHERE id = ?').get(id) as { status: string; date: string } | undefined;
    if (!r) throw notFound('الاستلام غير موجود');
    assertOpen(db, r.date);
    if (r.status === 'closed') throw bad('الاستلام مسكّر. افتح التسكير أولاً.');
    const used = db.prepare('SELECT 1 FROM sale_lines sl JOIN receipt_lines rl ON rl.id = sl.receipt_line_id WHERE rl.receipt_id = ? LIMIT 1').get(id);
    if (used) throw bad('لا يمكن حذف استلام بيع منه.');
    unpost(db, 'receipt', id);
    db.prepare("DELETE FROM empty_moves WHERE source = 'receipt' AND source_id = ?").run(id);
    db.prepare('DELETE FROM receipts WHERE id = ?').run(id);
  })();
}

export function getReceipt(db: DB, id: number) {
  const r = db
    .prepare('SELECT r.*, a.name AS supplier_name, a.code AS supplier_code, a.address AS supplier_address FROM receipts r JOIN accounts a ON a.id = r.supplier_id WHERE r.id = ?')
    .get(id);
  if (!r) throw notFound('الاستلام غير موجود');
  const lines = (db
    .prepare(
      `SELECT rl.*, i.code AS item_code, i.name AS item_name, p.name AS packaging_name FROM receipt_lines rl
         JOIN items i ON i.id = rl.item_id LEFT JOIN packaging p ON p.id = rl.packaging_id
        WHERE rl.receipt_id = ? ORDER BY rl.line_no`,
    )
    .all(id) as { id: number; qty: number }[]).map((l) => {
      // what was sold from this line (for أمانة the weight/price shown on the receipt come from here)
      const s = db
        .prepare(
          `SELECT COALESCE(SUM(CASE x.type WHEN 'sale' THEN sl.net_weight ELSE -sl.net_weight END), 0) AS w,
                  COALESCE(SUM(CASE x.type WHEN 'sale' THEN sl.total * x.rate ELSE -sl.total * x.rate END), 0) AS v
             FROM sale_lines sl JOIN sales x ON x.id = sl.sale_id WHERE sl.receipt_line_id = ?`,
        )
        .get(l.id) as { w: number; v: number };
      return { ...l, sold: l.qty - lotRemaining(db, l.id), sold_weight: s.w, sold_value: Math.round(s.v) };
    });
  const empties = db.prepare("SELECT * FROM empty_moves WHERE source = 'receipt' AND source_id = ?").all(id);
  return { ...(r as object), lines, empties };
}

/* ------------------------------------------------------------------ settlement (تسكير الاستلام) */

export type SettleOverride = { commission_rate?: number; transport?: number; porterage?: number; plastic?: number; carton?: number };

/**
 * Old program: المجموع الصافي = تأكيد المجموع − العمولة − نقل − عتالة − كلفة بلاستيك − ثمن كرتون.
 * عتالة is automatic: packages sold × عتالة الطرد. نقل defaults to the receipt's نقل وعتالة.
 */
export function settlementPreview(db: DB, id: number, o: SettleOverride = {}) {
  const st = getSettings(db);
  const r = db
    .prepare(
      `SELECT r.*, a.name AS supplier_name, a.commission_rate AS sup_rate, a.porterage_rate, a.plastic_cost
         FROM receipts r JOIN accounts a ON a.id = r.supplier_id WHERE r.id = ?`,
    )
    .get(id) as Record<string, any> | undefined;
  if (!r) throw notFound('الاستلام غير موجود');
  const closed = r.status === 'closed';
  // lower grid: received vs sold per line
  const lines = db
    .prepare(
      `SELECT rl.id, rl.line_no, rl.item_id, i.name AS item_name, p.name AS packaging_name, rl.packaging_id, rl.qty, rl.weight,
              COALESCE(SUM(CASE s.type WHEN 'sale' THEN sl.qty ELSE -sl.qty END), 0) AS sold_qty,
              COALESCE(SUM(CASE s.type WHEN 'sale' THEN sl.net_weight ELSE -sl.net_weight END), 0) AS sold_weight,
              COALESCE(SUM(CASE s.type WHEN 'sale' THEN sl.total * s.rate ELSE -sl.total * s.rate END), 0) AS sales
         FROM receipt_lines rl JOIN items i ON i.id = rl.item_id LEFT JOIN packaging p ON p.id = rl.packaging_id
         LEFT JOIN sale_lines sl ON sl.receipt_line_id = rl.id
         LEFT JOIN sales s ON s.id = sl.sale_id
        WHERE rl.receipt_id = ? GROUP BY rl.id ORDER BY rl.line_no`,
    )
    .all(id) as { packaging_id: number | null; qty: number; sold_qty: number; sold_weight: number; sales: number }[];
  // upper grid: every sale line of this receipt
  const sales_lines = db
    .prepare(
      `SELECT s.id AS sale_id, s.date, s.type, i.name AS item_name, p.name AS packaging_name, sl.qty, sl.net_weight, sl.price,
              sl.total * s.rate * CASE s.type WHEN 'sale' THEN 1 ELSE -1 END AS total, sl.reason
         FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id JOIN receipt_lines rl ON rl.id = sl.receipt_line_id
         JOIN items i ON i.id = sl.item_id LEFT JOIN packaging p ON p.id = sl.packaging_id
        WHERE rl.receipt_id = ? ORDER BY s.date, s.id`,
    )
    .all(id);
  const sales = Math.round(lines.reduce((a, l) => a + l.sales, 0));
  const soldPackages = lines.reduce((a, l) => a + l.sold_qty, 0);
  const isCons = r.type === 'consignment';
  // شراء: العمولة = 0 by default (can be typed); أمانة: supplier's rate, else the shop's
  const commission_rate = n(o.commission_rate ?? (closed ? r.commission_rate : null) ?? (isCons ? r.sup_rate ?? st.commission_rate : 0));
  const commission = Math.round((sales * commission_rate) / 100);
  const autoPorterage = isCons ? Math.round(lines.reduce((a, l) => a + l.sold_qty * porterageRate(db, r as never, l.packaging_id), 0)) : 0;
  const transport = Math.round(n(o.transport ?? (closed ? r.settled_transport : null) ?? r.porterage ?? 0));
  const porterage = Math.round(n(o.porterage ?? (closed ? r.settled_porterage : null) ?? autoPorterage));
  const plastic = Math.round(n(o.plastic ?? (closed ? r.settled_plastic : null) ?? n(r.plastic_cost) * soldPackages));
  const carton = Math.round(n(o.carton ?? (closed ? r.settled_carton : null) ?? 0));
  const net = roundMoney(sales - commission - transport - porterage - plastic - carton, st.rounding);
  // شراء: كلفة البضاعة = what we paid for the goods ; ربح = المجموع الصافي − كلفة البضاعة
  const cost = isCons ? 0 : Math.round(n(r.subtotal));
  const all_sold = lines.every((l) => Math.abs(l.qty - l.sold_qty) < 1e-9);
  return {
    receipt_id: id, type: r.type, status: r.status, supplier_id: r.supplier_id, supplier_name: r.supplier_name, date: r.date,
    settled_at: r.settled_at, bazaar_id: r.bazaar_id, truck_no: r.truck_no,
    lines: lines.map((l) => ({ ...l, sales: Math.round(l.sales), remaining: l.qty - l.sold_qty, avg_price: l.sold_qty ? Math.round(l.sales / l.sold_qty) : 0 })),
    sales_lines,
    sales, commission_rate, commission, transport, porterage, auto_porterage: autoPorterage, plastic, carton, net, payment: r.payment,
    cost, profit: isCons ? null : net - cost, all_sold,
  };
}

export function settle(db: DB, id: number, body: SettleOverride & { date?: string }) {
  return db.transaction(() => {
    const p = settlementPreview(db, id, body);
    if (p.status === 'closed') throw bad('الاستلام مسكّر من قبل');
    if (!p.all_sold) throw bad('الكمية المباعة لاتساوي الكمية المستلمة');
    const date = isISODate(body.date) ? body.date : localToday();
    assertOpen(db, date);
    if (p.type === 'consignment') {
      post(db, {
        date, description: `فاتورة شراء رقم 0/${id}`, source: 'settlement', source_id: id,
        lines: balanced(db, [
          { account_id: acc(db, ACC.CONSIGN), debit: p.sales },
          { account_id: acc(db, ACC.COMMISSION), credit: p.commission },
          { account_id: acc(db, ACC.PURCHASE_EXP), credit: p.transport },
          { account_id: acc(db, ACC.PORTERAGE_IN), credit: p.porterage },
          { account_id: acc(db, ACC.PLASTIC), credit: p.plastic },
          { account_id: acc(db, ACC.CARTON), credit: p.carton },
          { account_id: p.supplier_id, credit: p.net },
        ]),
      });
    }
    db.prepare(
      `UPDATE receipts SET status='closed', settled_at=?, commission_rate=?, settled_sales=?, settled_commission=?, settled_net=?,
              settled_transport=?, settled_porterage=?, settled_plastic=?, settled_carton=? WHERE id=?`,
    ).run(date, p.commission_rate, p.sales, p.commission, p.net, p.transport, p.porterage, p.plastic, p.carton, id);
    return settlementPreview(db, id);
  })();
}

export function unsettle(db: DB, id: number) {
  db.transaction(() => {
    const r = db.prepare('SELECT settled_at FROM receipts WHERE id = ?').get(id) as { settled_at: string | null } | undefined;
    assertOpen(db, r?.settled_at);
    unpost(db, 'settlement', id);
    db.prepare(
      `UPDATE receipts SET status='open', settled_at=NULL, settled_sales=NULL, settled_commission=NULL, settled_net=NULL,
              settled_transport=NULL, settled_porterage=NULL, settled_plastic=NULL, settled_carton=NULL WHERE id=?`,
    ).run(id);
  })();
}

/* ------------------------------------------------------------------ vouchers (مقبوضات ومدفوعات) */

export function saveVoucher(db: DB, v: { date: string; kind: 'in' | 'out'; account_id: number; amount: number; note?: string }) {
  return db.transaction(() => {
    if (!isISODate(v.date)) throw bad('التاريخ غير صحيح');
    assertOpen(db, v.date);
    const a = account(db, v.account_id);
    const amount = Math.round(n(v.amount));
    if (amount <= 0) throw bad('المبلغ يجب أن يكون أكبر من صفر');
    const kind = v.kind === 'out' ? 'out' : 'in';
    const r = db.prepare('INSERT INTO vouchers(date, kind, account_id, amount, note) VALUES (?,?,?,?,?)').run(v.date, kind, a.id, amount, v.note ?? '');
    const id = Number(r.lastInsertRowid);
    const cash = acc(db, ACC.CASH);
    post(db, {
      date: v.date,
      description: `${kind === 'in' ? 'سند قبض' : 'سند دفع'} رقم ${id} – ${a.name}${v.note ? ' – ' + v.note : ''}`,
      source: 'voucher', source_id: id,
      lines: kind === 'in'
        ? [{ account_id: cash, debit: amount }, { account_id: a.id, credit: amount }]
        : [{ account_id: a.id, debit: amount }, { account_id: cash, credit: amount }],
    });
    return { id };
  })();
}

export function deleteVoucher(db: DB, id: number) {
  db.transaction(() => {
    const v = db.prepare('SELECT date FROM vouchers WHERE id = ?').get(id) as { date: string } | undefined;
    assertOpen(db, v?.date);
    unpost(db, 'voucher', id);
    db.prepare('DELETE FROM vouchers WHERE id = ?').run(id);
  })();
}

/* ------------------------------------------------------------------ ادخال المقبوضات والمدفوعات (old program) */

export type CashMode = 'cash_in' | 'cash_out' | 'cheque_in' | 'cheque_out';
export const MODE_TITLE: Record<CashMode, string> = {
  cash_in: 'مقبوضات نقدية', cash_out: 'مدفوعات نقدية', cheque_in: 'مقبوضات شكات', cheque_out: 'مدفوعات شكات',
};
export const MODE_NOTE: Record<CashMode, string> = {
  cash_in: 'قبض نقدي', cash_out: 'دفعة نقدية', cheque_in: 'قبض شك', cheque_out: 'دفعة شك',
};
export type CashVoucherInput = {
  date: string; mode: CashMode; doc_no?: string; note?: string; currency?: 'LBP' | 'USD'; rate?: number;
  /** رقم حساب الصندوق / البنك / شكات مقبوضة chosen in the dialog; empty = the default one */
  counter_code?: string;
  lines: { account_id: number; note?: string; amount: number; due_date?: string; cheque_no?: string }[];
};

export function nextCashVoucherNo(db: DB) {
  const a = (db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM cash_vouchers').get() as { m: number }).m;
  const b = (db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM vouchers').get() as { m: number }).m;
  return Math.max(a, b) + 1;
}

export function saveCashVoucher(db: DB, v: CashVoucherInput, editId?: number) {
  return db.transaction(() => {
    const st = getSettings(db);
    if (!isISODate(v.date)) throw bad('التاريخ غير صحيح');
    if (!MODE_TITLE[v.mode]) throw bad('اختر نوع السند');
    assertOpen(db, v.date);
    const currency = v.currency === 'USD' ? 'USD' : 'LBP';
    const rate = n(v.rate) || n(st.usd_rate) || 1500;
    const lines = (v.lines ?? []).filter((l) => l.account_id && n(l.amount));
    if (!lines.length) throw bad('أدخل حساباً واحداً على الأقل مع المبلغ');
    const isIn = v.mode === 'cash_in' || v.mode === 'cheque_in';
    let counter: number;
    const cc = String(v.counter_code ?? '').trim();
    if (cc) {
      const c = db.prepare('SELECT id, active FROM accounts WHERE code = ?').get(cc) as { id: number; active: number } | undefined;
      if (!c) throw bad(`رقم حساب الصندوق ${cc} غير موجود`);
      if (!c.active) throw bad(`حساب الصندوق ${cc} موقوف`);
      counter = c.id;
    } else counter = acc(db, v.mode === 'cheque_in' ? ACC.CHEQUES_IN : v.mode === 'cheque_out' ? ACC.BANK : currency === 'USD' ? ACC.CASH_USD : ACC.CASH);
    if (editId) {
      const old = db.prepare('SELECT date FROM cash_vouchers WHERE id = ?').get(editId) as { date: string } | undefined;
      if (!old) throw notFound('السند غير موجود');
      assertOpen(db, old.date);
      unpost(db, 'cvoucher', editId);
      db.prepare('DELETE FROM cash_voucher_lines WHERE voucher_id = ?').run(editId);
      db.prepare('UPDATE cash_vouchers SET date=?, mode=?, doc_no=?, note=?, currency=?, rate=?, counter_account_id=? WHERE id=?')
        .run(v.date, v.mode, v.doc_no ?? '', v.note ?? '', currency, rate, counter, editId);
    }
    const id = editId ?? nextCashVoucherNo(db);
    if (!editId) {
      db.prepare('INSERT INTO cash_vouchers(id, date, mode, doc_no, note, currency, rate, counter_account_id) VALUES (?,?,?,?,?,?,?,?)')
        .run(id, v.date, v.mode, v.doc_no ?? '', v.note ?? '', currency, rate, counter);
    }
    const ins = db.prepare(
      `INSERT INTO cash_voucher_lines(voucher_id, line_no, account_id, note, amount, amount_lbp, amount_usd, due_date, cheque_no)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    );
    const L: PostLine[] = [];
    let total = 0;
    lines.forEach((l, i) => {
      const a = account(db, l.account_id);
      if (a.id === counter) throw bad(`السطر ${i + 1}: لا يمكن اختيار حساب الصندوق نفسه`);
      const amount = n(l.amount);
      const lbp = Math.round(currency === 'USD' ? amount * rate : amount);
      const usd = Math.round((lbp / rate) * 100) / 100;
      const note = l.note || MODE_NOTE[v.mode];
      ins.run(id, i + 1, a.id, note, amount, lbp, usd, isISODate(l.due_date) ? l.due_date : v.date, l.cheque_no ?? '');
      total += lbp;
      L.push(isIn ? { account_id: a.id, credit: lbp, note } : { account_id: a.id, debit: lbp, note });
      // the cash box statement shows each line as «قبض نقدي/اسم الحساب»
      L.push(isIn ? { account_id: counter, debit: lbp, note: `${note}/${a.name}` } : { account_id: counter, credit: lbp, note: `${note}/${a.name}` });
    });
    post(db, { date: v.date, description: v.note || MODE_NOTE[v.mode], source: 'cvoucher', source_id: id, lines: L });
    return getCashVoucher(db, id);
  })();
}

export function getCashVoucher(db: DB, id: number) {
  const v = db
    .prepare('SELECT v.*, c.code AS counter_code, c.name AS counter_name FROM cash_vouchers v LEFT JOIN accounts c ON c.id = v.counter_account_id WHERE v.id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!v) throw notFound('السند غير موجود');
  const lines = db
    .prepare(
      `SELECT l.*, a.code AS account_code, a.name AS account_name FROM cash_voucher_lines l JOIN accounts a ON a.id = l.account_id
        WHERE l.voucher_id = ? ORDER BY l.line_no`,
    )
    .all(id);
  return { ...v, title: MODE_TITLE[v.mode as CashMode], lines };
}

export function deleteCashVoucher(db: DB, id: number) {
  db.transaction(() => {
    const v = db.prepare('SELECT date FROM cash_vouchers WHERE id = ?').get(id) as { date: string } | undefined;
    if (!v) throw notFound('السند غير موجود');
    assertOpen(db, v.date);
    unpost(db, 'cvoucher', id);
    db.prepare('DELETE FROM cash_vouchers WHERE id = ?').run(id);
  })();
}
