import { useEffect, useRef, useState } from 'react';
import { api, fmt, num, type Account, type Settings } from '../lib';
import { Confirm, go, Money, MoneyInput, Pair, useBoot, useToast, Win } from '../ui';

/* ================= generic master file (items, packaging, …) ================= */
type Col = { key: string; label: string; num?: boolean; options?: () => { id: number; name: string }[]; check?: boolean };
type Conf = { title: string; cols: Col[]; note?: string };

export function MasterFile({ table = 'items' }: { table?: string }) {
  const { boot, reload } = useBoot();
  const toast = useToast();
  const CONF: Record<string, Conf> = {
    items: { title: 'ملف الأصناف', cols: [{ key: 'id', label: 'رقم الصنف', num: true }, { key: 'name', label: 'اسم الصنف' }, { key: 'group_id', label: 'المجموعة', options: () => boot.item_groups }, { key: 'min_qty', label: 'أصغر كمية مقبولة', num: true }, { key: 'active', label: 'فعّال', check: true }] },
    packaging: { title: 'ملف وحدات التعبئة', note: '«حسم/كلغ» يُطرح من القائم لكل وحدة لحساب الصافي. «عتالة» تُضاف تلقائياً على الفاتورة لكل وحدة. «نوع الفراغة» يربط التعبئة بجدول الفراغة.', cols: [{ key: 'id', label: 'رقم وحدة التعبئة', num: true }, { key: 'name', label: 'إسم وحدة التعبئة' }, { key: 'tare', label: 'حسم/كلغ', num: true }, { key: 'price', label: 'السعر', num: true }, { key: 'porterage', label: 'عتالة', num: true }, { key: 'empty_type_id', label: 'نوع الفراغة', options: () => boot.empty_types }] },
    empty_types: { title: 'أنواع الفراغة', note: 'السعر يُحسب على الزبون عند الكسر أو الفقدان.', cols: [{ key: 'id', label: 'رقم', num: true }, { key: 'name', label: 'النوع' }, { key: 'price', label: 'السعر', num: true }] },
    item_groups: { title: 'مجموعات الأصناف', cols: [{ key: 'id', label: 'رقم', num: true }, { key: 'name', label: 'المجموعة' }] },
    writeoff_reasons: { title: 'أسباب تخريج الكميات', cols: [{ key: 'id', label: 'رقم', num: true }, { key: 'name', label: 'السبب' }] },
    regions: { title: 'ملف المناطق', cols: [{ key: 'id', label: 'رقم', num: true }, { key: 'name', label: 'المنطقة' }] },
    trucks: { title: 'الشاحنات والسائقين', note: 'رقم الشاحنة يظهر كاقتراح في خانة «رقم النقلة» بشاشة الاستلام.', cols: [{ key: 'id', label: 'رقم', num: true }, { key: 'name', label: 'الشاحنة / رقم اللوحة' }, { key: 'driver', label: 'السائق' }, { key: 'phone', label: 'الهاتف' }, { key: 'active', label: 'فعّال', check: true }] },
    bazaars: { title: 'أسماء البازارات', cols: [{ key: 'id', label: 'رقم', num: true }, { key: 'name', label: 'البازار' }, { key: 'active', label: 'فعّال', check: true }] },
  };
  const conf = CONF[table] ?? CONF.items;
  const [rows, setRows] = useState<any[]>([]);
  const [draft, setDraftState] = useState<Record<string, any>>({});
  const draftRef = useRef<Record<string, any>>({});
  const setDraft = (f: Record<string, any> | ((d: Record<string, any>) => Record<string, any>)) => {
    draftRef.current = typeof f === 'function' ? f(draftRef.current) : f;
    setDraftState(draftRef.current);
  };
  const [del, setDel] = useState<any>(null);
  const [nk, setNk] = useState(0);
  const load = () => api.get<any[]>(`/api/master/${table}`).then(setRows);
  useEffect(() => { load(); setDraft({}); }, [table]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveCell = async (row: any, key: string, value: any) => {
    if (row[key] === value) return;
    try {
      const r = await api.put(`/api/master/${table}/${row.id}`, { [key]: value });
      setRows((rs) => rs.map((x) => (x.id === row.id ? r : x)));
      reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  const add = async () => {
    try {
      await api.post(`/api/master/${table}`, draftRef.current);
      toast('تمت الإضافة'); setDraft({}); setNk((k) => k + 1); load(); reload();
      setTimeout(() => document.getElementById('new-first')?.focus(), 50);
    } catch (e) { toast((e as Error).message, true); }
  };
  const cell = (c: Col, value: any, onSave: (v: any) => void, idAttr?: string) => {
    if (c.check) return <input type="checkbox" checked={!!value} onChange={(e) => onSave(e.target.checked ? 1 : 0)} />;
    if (c.options) return (
      <select value={value ?? ''} onChange={(e) => onSave(e.target.value ? +e.target.value : null)}>
        <option value="">—</option>{c.options().map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    );
    return <input id={idAttr} className={c.num ? 'num' : ''} defaultValue={value ?? ''} onBlur={(e) => onSave(c.num ? num(e.target.value) : e.target.value)} />;
  };
  return (
    <Win title={conf.title}>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr>{conf.cols.map((c) => <th key={c.key}>{c.label}</th>)}<th /></tr></thead>
          <tbody>
            <tr key={'new' + nk} onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLElement).blur(); setTimeout(add, 0); } }}>
              {conf.cols.map((c, i) => (
                <td key={c.key} style={{ background: '#e7f5ec' }}>
                  {cell(c, draft[c.key], (v) => setDraft((d) => ({ ...d, [c.key]: v })), i === 0 ? 'new-first' : undefined)}
                </td>
              ))}
              <td><button className="bv green" onClick={add}>+</button></td>
            </tr>
            {rows.map((r) => (
              <tr key={r.id}>
                {conf.cols.map((c) => (
                  <td key={c.key} className={c.key === 'id' ? 'calc' : ''}>{c.key === 'id' ? r.id : cell(c, r[c.key], (v) => saveCell(r, c.key, v))}</td>
                ))}
                <td style={{ width: 30 }}><button className="del" aria-label="حذف" onClick={() => setDel(r)}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">{conf.note ?? ''} السطر الأخضر لإضافة سجل جديد (اترك الرقم فارغاً ليُعطى تلقائياً). التعديل يُحفظ عند مغادرة الخانة.</p>
      <div className="bar"><span className="info">{rows.length} سجل</span><span className="grow" /><button className="bv maroon" onClick={() => go('menu')}>خروج</button></div>
      {del && <Confirm text={`حذف «${del.name}»؟`} onNo={() => setDel(null)} onYes={async () => {
        const d = del; setDel(null);
        try { await api.del(`/api/master/${table}/${d.id}`); toast('تم الحذف'); load(); reload(); } catch (e) { toast((e as Error).message, true); }
      }} />}
    </Win>
  );
}

/* ================= الزبائن والموردون ================= */
export function Parties({ kind = 'customer' }: { kind?: string }) {
  const { boot } = useBoot();
  const toast = useToast();
  const [rows, setRows] = useState<Account[]>([]);
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<Record<string, any>>({});
  const isCust = kind === 'customer';
  const load = () => api.get<Account[]>(`/api/accounts?kind=${kind}`).then(setRows);
  useEffect(() => { load(); setDraft({}); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (r: Account, key: string, value: any) => {
    if ((r as any)[key] === value) return;
    try { await api.put(`/api/accounts/${r.id}`, { [key]: value }); load(); } catch (e) { toast((e as Error).message, true); }
  };
  const add = async () => {
    try { await api.post('/api/accounts', { ...draft, kind }); toast('تمت الإضافة'); setDraft({}); load(); } catch (e) { toast((e as Error).message, true); }
  };
  const shown = rows.filter((r) => !q || r.name.includes(q) || r.code.includes(q));
  const extraKey = isCust ? 'credit_limit' : 'commission_rate';
  return (
    <Win title="الزبائن والموردون">
      <div className="filters">
        <button className={'bv' + (isCust ? ' green' : '')} onClick={() => go('parties', 'customer')}>الزبائن</button>
        <button className={'bv' + (!isCust ? ' green' : '')} onClick={() => go('parties', 'supplier')}>الموردون / المزارعون</button>
        <Pair label="بحث"><input className="white" value={q} onChange={(e) => setQ(e.target.value)} /></Pair>
      </div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>رقم الحساب</th><th>الاسم</th><th>المنطقة</th><th>العنوان</th><th>الهاتف</th><th>{isCust ? 'سقف الدين' : 'كمسيون خاص %'}</th><th>الرصيد</th><th>فراغة</th><th>فعّال</th></tr></thead>
          <tbody>
            <tr onKeyDown={(e) => { if (e.key === 'Enter') add(); }}>
              <td className="calc" style={{ background: '#e7f5ec' }}>تلقائي</td>
              <td style={{ background: '#e7f5ec' }}><input placeholder={isCust ? 'اسم زبون جديد' : 'اسم مورد جديد'} value={draft.name ?? ''} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></td>
              <td style={{ background: '#e7f5ec' }}><select value={draft.region_id ?? ''} onChange={(e) => setDraft({ ...draft, region_id: e.target.value })}><option value="">—</option>{boot.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
              <td style={{ background: '#e7f5ec' }}><input value={draft.address ?? ''} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></td>
              <td style={{ background: '#e7f5ec' }}><input className="num" value={draft.phone ?? ''} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></td>
              <td style={{ background: '#e7f5ec' }}><input className="num" value={draft[extraKey] ?? ''} onChange={(e) => setDraft({ ...draft, [extraKey]: e.target.value })} /></td>
              <td colSpan={3} style={{ background: '#e7f5ec' }}><button className="bv green" onClick={add}>+ إضافة</button></td>
            </tr>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className="calc">{r.code}</td>
                <td><input defaultValue={r.name} onBlur={(e) => save(r, 'name', e.target.value)} /></td>
                <td><select value={r.region_id ?? ''} onChange={(e) => save(r, 'region_id', e.target.value ? +e.target.value : '')}><option value="">—</option>{boot.regions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>
                <td><input defaultValue={r.address} onBlur={(e) => save(r, 'address', e.target.value)} /></td>
                <td><input className="num" defaultValue={r.phone} onBlur={(e) => save(r, 'phone', e.target.value)} /></td>
                <td><input className="num" defaultValue={(r as any)[extraKey] ?? ''} onBlur={(e) => save(r, extraKey, e.target.value === '' ? '' : num(e.target.value))} /></td>
                <Money v={r.balance} />
                <td className="calc">{r.empties || ''}</td>
                <td className="t"><input type="checkbox" checked={!!r.active} onChange={(e) => save(r, 'active', e.target.checked ? 1 : 0)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">{isCust ? 'الرصيد الموجب = على الزبون.' : 'الرصيد السالب = للمورد علينا. الكمسيون الخاص يحلّ محل النسبة العامة في التسكير.'} اضغط «كشف حساب» من شاشة الحسابات لعرض الحركات.</p>
      <div className="bar"><span className="info">{shown.length} حساب</span><span className="grow" /><button className="bv maroon" onClick={() => go('menu')}>خروج</button></div>
    </Win>
  );
}

/* ================= دليل الحسابات ================= */
const KINDS: Record<string, string> = { cash: 'صندوق', asset: 'أصول', liability: 'خصوم', equity: 'رأس مال', income: 'إيرادات', expense: 'مصاريف', customer: 'زبون', supplier: 'مورد' };
export function ChartOfAccounts() {
  const toast = useToast();
  const [rows, setRows] = useState<Account[]>([]);
  const [showParties, setShowParties] = useState(false);
  const [d, setD] = useState({ code: '', name: '', kind: 'expense' });
  const load = () => api.get<Account[]>('/api/accounts?kind=all').then(setRows);
  useEffect(() => { load(); }, []);
  const add = async () => {
    try { await api.post('/api/accounts', d); toast('تمت إضافة الحساب'); setD({ code: '', name: '', kind: d.kind }); load(); } catch (e) { toast((e as Error).message, true); }
  };
  const shown = rows.filter((r) => showParties || (r.kind !== 'customer' && r.kind !== 'supplier'));
  return (
    <Win title="دليل الحسابات">
      <div className="hdr">
        <Pair label="رقم الحساب"><input className="num white" value={d.code} placeholder="مثال: 6500" onChange={(e) => setD({ ...d, code: e.target.value })} /></Pair>
        <Pair label="اسم الحساب"><input className="white" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Pair>
        <Pair label="النوع"><select value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value })}>{Object.entries(KINDS).filter(([k]) => k !== 'customer' && k !== 'supplier').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Pair>
        <div><button className="bv green" style={{ width: '100%' }} onClick={add}>+ إضافة حساب</button></div>
      </div>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700, marginBottom: 6 }}><input type="checkbox" checked={showParties} onChange={(e) => setShowParties(e.target.checked)} /> عرض حسابات الزبائن والموردين</label>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>رقم الحساب</th><th>الاسم</th><th>النوع</th><th>الرصيد</th></tr></thead>
          <tbody>{shown.map((r) => (
            <tr key={r.id} className="click" onClick={() => go('statement', r.id)}>
              <td className="calc">{r.code}</td><td className="t">{r.is_system ? <b>{r.name}</b> : r.name}</td><td className="t">{KINDS[r.kind]}</td><Money v={r.balance} />
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="note">الحسابات بالخط العريض أساسية يستعملها البرنامج تلقائياً. أضف حسابات المصاريف (6xxx) حسب حاجتك.</p>
    </Win>
  );
}

/* ================= Parameters ================= */
export function Params() {
  const { boot, reload } = useBoot();
  const toast = useToast();
  const [s, setS] = useState<Settings>(boot.settings);
  const [backups, setBackups] = useState<{ name: string; size: number }[]>([]);
  type Bst = { dir: string; usb: string[]; copies: { folder: string; file: string; at: string; error?: string }[] };
  const [bst, setBst] = useState<Bst | null>(null);
  useEffect(() => { api.get('/api/backups').then(setBackups); api.get<Bst>('/api/backup-status').then(setBst); }, []);
  const save = async () => {
    try { await api.put('/api/settings', s); await reload(); toast('تم حفظ الإعدادات'); } catch (e) { toast((e as Error).message, true); }
  };
  const backup = async () => {
    try {
      const r = await api.post('/api/backup');
      setBst(r); setBackups(await api.get('/api/backups'));
      toast(r.usb.length ? `تم النسخ في مجلد backup وعلى USB (${r.usb.join(' ')})` : 'تم النسخ في مجلد backup — لا يوجد USB موصول');
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="Parameters — الإعدادات">
      <div className="lower" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }}>
        <div className="box" style={{ display: 'grid', gap: 8 }}>
          <h3>عام</h3>
          <Pair label="اسم المحل"><input className="white" value={s.shop_name} onChange={(e) => setS({ ...s, shop_name: e.target.value })} /></Pair>
          <Pair label="تدوير المبالغ">
            <select value={s.rounding} onChange={(e) => setS({ ...s, rounding: +e.target.value })}>
              {[1, 250, 500, 1000, 5000].map((v) => <option key={v} value={v}>{v === 1 ? 'بدون تدوير' : `لأقرب ${fmt(v)} ل.ل.`}</option>)}
            </select>
          </Pair>
          <Pair label="الكمسيون %"><MoneyInput value={s.commission_rate} className="white" onChange={(v) => setS({ ...s, commission_rate: v })} /></Pair>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 800 }}><input type="checkbox" checked={s.usd_enabled} onChange={(e) => setS({ ...s, usd_enabled: e.target.checked })} /> تفعيل الدولار (USD)</label>
          {s.usd_enabled && <Pair label="سعر الصرف"><MoneyInput value={s.usd_rate} className="white" onChange={(v) => setS({ ...s, usd_rate: v })} /></Pair>}
          <p className="note">إقفال الحسابات: {s.lock_date ? `مقفلة لغاية ${s.lock_date}` : 'غير مقفلة'} — <a href="#/lock">تغيير</a></p>
          <h3>الترقيم (للمتابعة من البرنامج القديم)</h3>
          <Pair label="أول رقم فاتورة"><MoneyInput value={s.next_sale_no} className="white" onChange={(v) => setS({ ...s, next_sale_no: v })} /></Pair>
          <Pair label="أول رقم استلام"><MoneyInput value={s.next_receipt_no} className="white" onChange={(v) => setS({ ...s, next_receipt_no: v })} /></Pair>
          <div className="bar"><button className="bv green" onClick={save}>حفظ الإعدادات</button></div>
        </div>
        <div className="box">
          <h3>النسخ الاحتياطي</h3>
          <p className="note">البرنامج ينسخ قاعدة البيانات تلقائياً مرة كل يوم في المجلد: <b style={{ direction: 'ltr', display: 'inline-block' }}>{bst?.dir ?? 'C:\\jomaa\\backup'}</b><br />
            وكل ما توصل USB، ينسخ آخر نسخة عليه في مجلد <b>JomaaBackup</b> (يفحص كل 5 دقائق). يحتفظ بآخر 60 نسخة.</p>
          <p className="note">USB موصول الآن: <b>{bst?.usb.length ? bst.usb.join(' ') : 'لا يوجد'}</b></p>
          {bst?.copies.map((c) => <p key={c.folder} className="note" style={{ color: c.error ? 'var(--bad)' : undefined }}>
            {c.error ? `فشل النسخ على ${c.folder}: ${c.error}` : `آخر نسخة على ${c.folder}: ${c.file}`}</p>)}
          <div className="bar"><button className="bv green" onClick={backup}>نسخة احتياطية الآن (+ USB)</button></div>
          <div className="scroll" style={{ marginTop: 8, maxHeight: 300 }}>
            <table className="grid"><thead><tr><th>الملف</th><th>الحجم</th></tr></thead>
              <tbody>{backups.map((b) => <tr key={b.name}><td className="t" style={{ direction: 'ltr' }}>{b.name}</td><td className="calc">{fmt(b.size / 1024, 0)} KB</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </div>
    </Win>
  );
}
