import type { DB } from './db.js';

/** Fixed account codes used by the posting rules (old program's numbering). */
export const ACC = {
  CASH: '53000001',        // الصندوق
  CASH_USD: '53000002',    // صندوق دولار
  BANK: '51200001',        // البنك
  CHEQUES_IN: '53100001',  // شكات مقبوضة
  PARTIES: '4111',         // الزبائن والموردون (parent of every customer/supplier: 4111 + region + 000)
  CUSTOMERS: '4111',
  SUPPLIERS: '4111',
  CONSIGN: '45000001',     // أمانات المزارعين (sales of consignment goods, owed to farmers until settlement)
  DEPOSIT: '45000002',     // رهن بلاستيك
  STAFF: '42000000',       // العمال والموظفون (parent)
  CAPITAL: '10000001',     // رأس المال
  OPENING: '10000002',     // أرصدة افتتاحية
  SALES: '70110001',       // مبيعات
  COMMISSION: '70110002',  // عمولات
  PORTERAGE: '70110003',   // عتالة على فاتورة مبيع
  PLASTIC: '70110004',     // ثمن بلاستيك وفراغة
  ROUNDING: '70110005',    // فروقات تدوير
  CASH_DIFF: '70110006',   // فروقات صندوق
  PORTERAGE_IN: '70110007',// عتالة استلامات (taken from farmers at settlement)
  CARTON: '70110008',      // ثمن كرتون
  PURCHASES: '60110001',   // مشتريات
  DISCOUNT: '60110002',    // حسم ممنوح
  PURCHASE_EXP: '60110003',// مصاريف على المشتريات (transport/plastic on receipts)
  EXPENSES: '626',         // مصاريف المحل (parent)
  SALARIES: '62600003',    // رواتب وأجور
} as const;

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  shop_name: 'Jomaa',
  usd_enabled: true,
  usd_rate: 1500,
  rounding: 1,
  commission_rate: 10,
  porterage_default: 1000,
  next_sale_no: 1,
  next_receipt_no: 1,
  lock_date: '',
};

const SYSTEM_ACCOUNTS: [string, string, string, string | null][] = [
  [ACC.CASH, 'الصندوق', 'cash', null],
  [ACC.CASH_USD, 'صندوق دولار', 'cash', null],
  [ACC.BANK, 'البنك', 'cash', null],
  [ACC.CHEQUES_IN, 'شكات مقبوضة', 'asset', null],
  [ACC.PARTIES, 'الزبائن والموردون', 'asset', null],
  [ACC.CONSIGN, 'أمانات المزارعين', 'liability', null],
  [ACC.DEPOSIT, 'رهن بلاستيك', 'liability', null],
  [ACC.CAPITAL, 'رأس المال', 'equity', null],
  [ACC.SALES, 'مبيعات', 'income', null],
  [ACC.COMMISSION, 'عمولات', 'income', null],
  [ACC.PORTERAGE, 'عتالة على فاتورة مبيع', 'income', null],
  [ACC.PLASTIC, 'ثمن بلاستيك وفراغة', 'income', null],
  [ACC.ROUNDING, 'فروقات تدوير', 'income', null],
  [ACC.PURCHASES, 'مشتريات', 'expense', null],
  [ACC.DISCOUNT, 'حسم ممنوح', 'expense', null],
  [ACC.EXPENSES, 'مصاريف المحل', 'expense', null],
  ['62600001', 'إيجار', 'expense', ACC.EXPENSES],
  ['62600002', 'اشتراك مولد وكهرباء', 'expense', ACC.EXPENSES],
  ['62600003', 'رواتب وأجور', 'expense', ACC.EXPENSES],
  ['62600004', 'محروقات ونقل', 'expense', ACC.EXPENSES],
  ['62600009', 'مصاريف متفرقة', 'expense', ACC.EXPENSES],
];

// Items and packaging copied from the shop's current files (screenshots). Extend from the UI.
const ITEMS: [number, string][] = [
  [12, 'صرة رجعي وسط'], [13, 'شوما'], [14, 'شوما اكسترا'],
  [117, 'طويل'], [118, 'طويل وسط'], [119, 'مكدوس'], [120, 'بامية'], [121, 'بامية وسط'], [122, 'بامية زهر'],
  [123, 'صفير'], [124, 'واشنطن'], [125, 'لوبية خضراء'], [126, 'لوبية وسط'], [127, 'لوبية مسلات'], [128, 'عيشة خانم'],
  [130, 'عريضة'], [131, 'فول'], [132, 'فول وسط'], [133, 'فول بلدي'], [134, 'مشكل'], [135, 'ملفوف'], [136, 'ملفوف احمر'],
  [140, 'زهرة'], [141, 'زهرة وسط'],
];

const EMPTY_TYPES: [number, string][] = [
  [1, 'قفص'], [2, 'شرحة.ك'], [3, 'شرحة.ص'], [4, 'فرش.ك'], [5, 'فرش.ص'],
];

// [id, name, empty_type_id]. 1-3 are assumed (not visible in the screenshot) — adjust in ملف وحدات التعبئة.
// From the old program's ملف وحدات التعبئة (Form103): [id, name, tare kg, empty type]. 20 '=' = no packaging.
const PACKAGING: [number, string, number, number | null][] = [
  [1, 'قفص', 0, 1], [2, 'شرحة', 1, 2], [3, 'علبة', 1, null], [4, 'فرش.ك', 0, 4], [5, 'فرش.ص', 0, 5], [6, 'كرتون', 0, null],
  [7, 'شوال', 0, null], [8, 'شوال صغير', 0, null], [9, 'شوال كبير', 0, null], [10, 'كيس', 0, null], [11, 'قرط', 0, null],
  [12, 'كرتون كبير', 0, null], [13, 'فلين', 0, null], [14, 'كيس نايلون', 0, null], [15, 'علبة', 0, null], [16, 'نايلون', 0, null],
  [17, 'ربطة', 0, null], [18, 'شوال', 0, null], [19, 'سلة', 0, null], [20, '=', 0, null],
];

export function seedBase(db: DB) {
  const has = db.prepare('SELECT COUNT(*) AS n FROM settings').get() as { n: number };
  if (has.n > 0) return;
  db.transaction(() => {
    const s = db.prepare('INSERT INTO settings(key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) s.run(k, JSON.stringify(v));

    const a = db.prepare(
      'INSERT OR IGNORE INTO accounts(code, name, kind, parent_id, is_system) VALUES (?, ?, ?, (SELECT id FROM accounts WHERE code = ?), 1)',
    );
    for (const [code, name, kind, parent] of SYSTEM_ACCOUNTS) a.run(code, name, kind, parent);

    db.prepare("INSERT INTO item_groups(id, name) VALUES (1, 'خضار'), (2, 'فواكه')").run();
    const it = db.prepare('INSERT INTO items(id, code, name, group_id) VALUES (?, ?, ?, 1)');
    for (const [id, name] of ITEMS) it.run(id, String(id), name);

    const et = db.prepare('INSERT INTO empty_types(id, name, price) VALUES (?, ?, 0)');
    for (const [id, name] of EMPTY_TYPES) et.run(id, name);

    const p = db.prepare('INSERT INTO packaging(id, name, tare, porterage, empty_type_id) VALUES (?, ?, ?, 0, ?)');
    for (const [id, name, tare, e] of PACKAGING) p.run(id, name, tare, e);

    db.prepare("INSERT INTO writeoff_reasons(id, name) VALUES (1, 'تالف'), (2, 'نقص وزن'), (3, 'عينة')").run();
  })();
  console.log('[db] base data seeded');
}
