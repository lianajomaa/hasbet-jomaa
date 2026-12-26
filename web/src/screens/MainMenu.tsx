import { can, ROLE_LABEL, type Role } from '../lib';
import { go, useAuth, useBoot } from '../ui';

/** [label, route, new-in-Jomaa, minimum role] */
type B = [label: string, route: string, isNew?: boolean, role?: Role];
type Col = { t: string; b: B[]; t2?: string; b2?: B[]; b3?: B[] };

const MENU: Col[] = [
  {
    t: 'ملف الفراغة',
    b: [['استلام وتسليم فراغة', 'empties-move'], ['كشف فراغة / زبائن', 'empties-statement'], ['استعراض أرصدة الفراغة', 'empties']],
    t2: 'البازارات',
    b2: [['إدخال أسماء البازارات', 'm/bazaars', false, 'accountant'], ['تصفية و طبع بازار', 'bazaar'], ['إقفال الحسابات', 'lock', false, 'admin']],
    b3: [
      ['المستخدمين والصلاحيات', 'users', true, 'admin'], ['سجل العمليات', 'audit', true, 'admin'],
      ['استيراد من البرنامج القديم', 'import', true, 'admin'], ['النسخ الاحتياطي', 'params', true, 'admin'], ['تغيير كلمة المرور', 'password', true],
      ['إنهاء البرنامج', 'shutdown', false, 'admin'],
    ],
  },
  {
    t: 'المحاسبة',
    b: [
      ['البيان المحاسبي', 'journal', false, 'accountant'], ['دليل الحسابات', 'accounts', true, 'accountant'], ['إدخال العمليات الحسابية', 'journal-entry', false, 'accountant'],
      ['مقبوضات ومدفوعات', 'vouchers'], ['كشف حساب', 'statement'], ['كشف حساب تفصيلي/زبون', 'customer-qty'], ['ميزان مراجعة', 'trial', false, 'accountant'],
      ['طبع العمليات الحسابية', 'journal', false, 'accountant'], ['أرصدة حسابات (1)', 'balances/customer'], ['أرصدة حسابات (2)', 'balances/supplier'],
      ['إدخال المصاريف', 'vouchers/out', true], ['سلف المزارعين والعمال', 'vouchers/out', true], ['إقفال الصندوق اليومي', 'cash-close', true],
      ['الأرباح والخسائر', 'pnl', true, 'accountant'],
    ],
  },
  {
    t: 'المبيعات',
    b: [
      ['فاتورة مبيع', 'sale'], ['عرض المبيعات اليومية', 'sales-day'], ['عرض مبيعات استلام', 'receipt-sales'], ['لائحة فواتير أمانة', 'receipts'],
      ['مبيع / تسكير', 'receipts'], ['مسحوبات زبون/كميات', 'customer-qty'], ['حركة مبيع صنف معين', 'item-movement'], ['أرصدة الزبائن المتأخرة', 'overdue'],
      ['مرتجعات مبيع', 'return', true], ['أسعار اليوم', 'prices', true],
    ],
  },
  {
    t: 'استلام بضاعة',
    b: [
      ['إدخال الاستلامات', 'receipt'], ['استعراض الاستلامات', 'receipts'], ['تسكير استلام/ طباعة', 'receipts'], ['طباعة فواتير موردين', 'receipts'],
      ['مقارنة مبيع واستلامات', 'compare'], ['تسكير استلامات تلقائي', 'auto-settle', false, 'accountant'], ['مسحوبات من مورد/كميات', 'supplier-qty'],
      ['تقرير موردين', 'balances/supplier'], ['كشف تفصيلي/زبون/كميات', 'customer-qty'],
    ],
  },
  {
    t: 'ملفات أساسية',
    b: [
      ['ملف المناطق', 'm/regions'], ['ملف العملات', 'params', false, 'admin'], ['Parameters', 'params', false, 'admin'], ['استحقاقات', 'overdue'],
      ['ملف وحدات التعبئة', 'm/packaging'], ['أنواع الفراغة', 'm/empty_types', true], ['مجموعات الأصناف', 'm/item_groups'],
      ['أسباب تخريج الكميات', 'm/writeoff_reasons'], ['ملف الأصناف', 'm/items'], ['الزبائن والموردون', 'parties/customer'],
      ['ملف العمال', 'workers', true], ['الشاحنات والسائقين', 'm/trucks', true], ['أنواع المصاريف', 'accounts', true, 'accountant'],
    ],
  },
];

export default function MainMenu() {
  const { boot } = useBoot();
  const { user, logout } = useAuth();
  const btn = ([label, route, isNew, role]: B) => {
    const ok = can(user, role ?? 'cashier');
    return (
      <button key={label + route} className={'bv' + (ok ? '' : ' soon')} disabled={!ok} title={ok ? '' : 'تحتاج صلاحية أعلى'}
        onClick={() => go(...(route.split('/') as [string, string?]))}>
        {label}
        {isNew && <span className="tag">جديد</span>}
      </button>
    );
  };
  return (
    <section className="win">
      <div className="titlebar">
        <img src="/logo.svg" alt="" />
        <div className="grow">{boot.settings.shop_name} — اللائحة الرئيسية</div>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{user.name || user.username} · {ROLE_LABEL[user.role]}</span>
        <button className="bv" style={{ padding: '2px 10px' }} onClick={logout}>خروج المستخدم</button>
      </div>
      <div className="wbody">
        <div className="menu">
          {MENU.map((c) => (
            <div className="col" key={c.t}>
              <h2><span>{c.t}</span></h2>
              {c.b.map(btn)}
              {c.t2 && (
                <>
                  <h2 className="sub"><span>{c.t2}</span></h2>
                  {c.b2!.map(btn)}
                  <div className="col purple sub">{c.b3!.map(btn)}</div>
                </>
              )}
            </div>
          ))}
        </div>
        <p className="note">«جديد» = إضافة على البرنامج القديم. الأزرار الباهتة تحتاج صلاحية أعلى. Esc يرجع للائحة من أي شاشة.</p>
      </div>
    </section>
  );
}
