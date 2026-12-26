import { can, type Role } from '../lib';
import { go, useAuth } from '../ui';
import { DWin } from '../delphi';

/** [label, route ('' = not built: screen was not photographed), role, style] */
type B = [label: string, route: string, role?: Role, cls?: string];
type Col = { t: string; b: B[]; t2?: string; b2?: B[]; p?: B[] };

const MENU: Col[] = [
  {
    t: 'ملف الفراغة',
    b: [['استلام وتسليم فراغة', ''], ['كشف فراغة / زبائن', ''], ['استعراض أرصدة الفراغة', '']],
    t2: 'البازارات',
    b2: [['إدخال أسماء البازارات', ''], ['تصفية و طبع بازار', ''], ['إقفال الحسابات', '']],
    p: [['كلمات المرور', 'users', 'admin'], ['إنهاء البرنامج', 'shutdown', 'admin']],
  },
  {
    t: 'المحاسبة',
    b: [
      ['البيان المحاسبي', ''], ['ادخال العمليات الحسابية', 'jv', 'accountant'], ['مقبوضات ومدفوعات', 'cash'], ['كشف حساب', 'stmt', undefined, 'icon'],
      ['كشف شكات مؤجلة', ''], ['كشف حساب تفصيلي/زبون', 'detailed'], ['ميزان مراجعة', 'trial2', 'accountant'], ['طبع العمليات الحسابية', ''],
      ['أرصدة حسابات (1)', ''], ['أرصدة حسابات (2)', 'balances2'],
    ],
  },
  {
    t: 'المبيعات',
    b: [
      ['فاتورة مبيع', 'sale', undefined, 'big'], ['عرض المبيعات اليومية', ''], ['عرض مبيعات استلام', ''], ['لائحة فواتير أمانة', ''],
      ['مبيع / تسكير', 'sales-settle'], ['مسحوبات زبون/كميات', ''], ['حركة مبيع صنف معين', 'item-move'], ['أرصدة الزبائن المتأخرة', ''],
    ],
  },
  {
    t: 'استلام بضاعة',
    b: [
      ['إدخال الاستلامات', 'receipt'], ['استعراض الاستلامات', ''], ['تسكير استلام/ طباعة', 'settle'], ['طباعة فواتير موردين', 'sup-invoices'],
      ['مقارنة مبيع واستلامات', 'compare'], ['تسكير استلامات تلقائي', ''], ['مسحوبات من مورد/كميات', ''], ['تقرير موردين', 'suppliers'],
      ['كشف تفصيلي/زبون/كميات', 'detailed', undefined, 'last'],
    ],
  },
  {
    t: 'ملفات أساسية',
    b: [
      ['ملف الشركات', ''], ['ملف الفروع', ''], ['ملف المناطق', 'regions'], ['ملف العملات', ''], ['Parametres', 'params', 'admin', 'latin'],
      ['استحقاقات', ''], ['ملف وحدات التعبئة', 'packaging'], ['مجموعات الأصناف', ''], ['أسباب تخريج الكميات', ''],
      ['ملف الأصناف', 'items'], ['الزبائن والموردون', 'customers'],
    ],
  },
];

export default function Menu() {
  const { user, logout } = useAuth();
  const btn = ([label, route, role, cls = '']: B) => {
    const ok = !!route && can(user, role ?? 'cashier');
    return (
      <button key={label} className={`d-mbtn ${cls}${ok ? '' : ' off'}`} disabled={!ok}
        title={!route ? 'غير متوفرة' : ok ? '' : 'تحتاج صلاحية أعلى'}
        onClick={() => go(...(route.split('/') as [string, string?]))}>
        {cls.includes('big') && <span className="truck">🚚</span>}
        {cls.includes('icon') && <span className="truck">📊</span>}
        {label}
      </button>
    );
  };
  return (
    <DWin title="اللائحة الرئيسية" onClose={logout}>
      <div className="d-menu">
        {MENU.map((c) => (
          <div className="d-mcol" key={c.t}>
            <div className="d-mhead"><span>{c.t}</span></div>
            {c.b.map(btn)}
            {c.t2 && (
              <>
                <div className="d-mhead"><span>{c.t2}</span></div>
                {c.b2!.map(btn)}
                <div className="d-mpurple">{c.p!.map(btn)}</div>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="d-hint" style={{ textAlign: 'left', direction: 'ltr' }}>{user.name || user.username} — <a href="#/password" style={{ color: '#fff' }}>كلمة المرور</a> — <a href="#" onClick={(e) => { e.preventDefault(); logout(); }} style={{ color: '#fff' }}>تسجيل خروج</a></div>
    </DWin>
  );
}
