import { useEffect, useState } from 'react';
import { api, can, enterNav, fmt, num, showDate, todayISO, type Account } from '../lib';
import { AccountPicker, Confirm, DateInput, go, Money, MoneyInput, Pair, useAuth, useBoot, useToast, Win } from '../ui';

/* ================= إدخال العمليات الحسابية (قيد يدوي) ================= */
type JL = { key: number; acct: Account | null; debit: number; credit: number; note: string };
let K = 1;
const jl = (): JL => ({ key: K++, acct: null, debit: 0, credit: 0, note: '' });

export function JournalEntry() {
  const toast = useToast();
  const [date, setDate] = useState(todayISO());
  const [desc, setDesc] = useState('');
  const [lines, setLines] = useState<JL[]>([jl(), jl()]);
  const dr = lines.reduce((a, l) => a + l.debit, 0), cr = lines.reduce((a, l) => a + l.credit, 0);
  const set = (i: number, p: Partial<JL>) => setLines((ls) => {
    const next = ls.map((l, j) => (j === i ? { ...l, ...p } : l));
    if (i === next.length - 1 && (next[i].acct || next[i].debit || next[i].credit)) next.push(jl());
    return next;
  });
  const save = async () => {
    try {
      const r = await api.post('/api/journal', { date, description: desc, lines: lines.filter((l) => l.acct).map((l) => ({ account_id: l.acct!.id, debit: l.debit, credit: l.credit, note: l.note })) });
      toast(`تم حفظ القيد رقم ${r.id}`); setDesc(''); setLines([jl(), jl()]);
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="إدخال العمليات الحسابية — قيد يدوي">
      <div onKeyDown={(e) => enterNav(e)}>
        <div className="hdr">
          <Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair>
          <Pair label="البيان"><input className="white" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="مثال: تسوية، رأس مال، تحويل" /></Pair>
        </div>
        <div className="scroll">
          <table className="grid">
            <thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th><th>شرح</th><th /></tr></thead>
            <tbody>{lines.map((l, i) => (
              <tr key={l.key}>
                <td style={{ minWidth: 260 }}><AccountPicker kind="all" id={'j' + l.key} value={l.acct} onPick={(a) => set(i, { acct: a })} /></td>
                <td style={{ width: 160 }}><MoneyInput value={l.debit} onChange={(v) => set(i, { debit: v, credit: v ? 0 : l.credit })} /></td>
                <td style={{ width: 160 }}><MoneyInput value={l.credit} onChange={(v) => set(i, { credit: v, debit: v ? 0 : l.debit })} /></td>
                <td><input value={l.note} onChange={(e) => set(i, { note: e.target.value })} /></td>
                <td style={{ width: 30 }}>{lines.length > 2 && <button className="del" tabIndex={-1} aria-label="حذف" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>×</button>}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr><td>{dr === cr ? (dr ? '✓ متوازن' : '') : `✗ الفرق ${fmt(dr - cr)}`}</td><td className="money">{fmt(dr)}</td><td className="money">{fmt(cr)}</td><td colSpan={2} /></tr></tfoot>
          </table>
        </div>
      </div>
      <p className="note">للمصاريف والسلف العادية استعمل «مقبوضات ومدفوعات». القيد اليدوي للتسويات والتحويلات بين الحسابات ورأس المال.</p>
      <div className="bar">
        <button className="bv green" onClick={save} disabled={dr !== cr || !dr}>حفظ القيد</button>
        <button className="bv" onClick={() => go('journal')}>البيان المحاسبي</button>
        <span className="grow" /><button className="bv maroon" onClick={() => go('menu')}>خروج</button>
      </div>
    </Win>
  );
}

/* ================= البيان المحاسبي / طبع العمليات الحسابية ================= */
const SRC: Record<string, string> = { sale: 'مبيع', receipt: 'استلام', settlement: 'تسكير', voucher: 'سند', manual: 'يدوي', opening: 'افتتاحي', cash_closing: 'صندوق', empties: 'فراغة', wage: 'أجور' };
export function JournalList() {
  const { boot } = useBoot();
  const toast = useToast();
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const [source, setSource] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [del, setDel] = useState<number | null>(null);
  const load = () => api.get(`/api/journal?from=${from}&to=${to}${source ? `&source=${source}` : ''}`).then(setRows);
  useEffect(() => { load(); }, [from, to, source]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Win title="البيان المحاسبي">
        <div className="filters">
          <Pair label="من"><DateInput value={from} onChange={setFrom} /></Pair>
          <Pair label="إلى"><DateInput value={to} onChange={setTo} /></Pair>
          <Pair label="المصدر"><select value={source} onChange={(e) => setSource(e.target.value)}><option value="">الكل</option>{Object.entries(SRC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Pair>
          <button className="bv" onClick={() => window.print()}>طبع العمليات</button>
          <button className="bv green" onClick={() => go('journal-entry')}>قيد يدوي جديد</button>
        </div>
        <div className="scroll tall">
          <table className="grid">
            <thead><tr><th>رقم</th><th>التاريخ</th><th>المصدر</th><th>البيان / الحساب</th><th>مدين</th><th>دائن</th><th /></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td className="t" colSpan={7}>لا يوجد قيود.</td></tr>}
              {rows.map((j) => [
                <tr key={j.id} style={{ background: '#efe9d4' }}>
                  <td className="calc">{j.id}</td><td className="calc">{showDate(j.date)}</td><td className="t">{SRC[j.source] ?? j.source}</td>
                  <td className="t" colSpan={3}><b>{j.description}</b></td>
                  <td style={{ width: 30 }}>{(j.source === 'manual' || j.source === 'opening') && <button className="del" aria-label="حذف" onClick={() => setDel(j.id)}>×</button>}</td>
                </tr>,
                ...j.lines.map((l: any) => (
                  <tr key={j.id + '-' + l.id}>
                    <td /><td /><td /><td className="t" style={{ paddingInlineStart: 24 }}>{l.code} – {l.name}{l.note ? ` (${l.note})` : ''}</td>
                    <td className="money">{l.debit ? fmt(l.debit) : ''}</td><td className="money">{l.credit ? fmt(l.credit) : ''}</td><td />
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      </Win>
      {del && <Confirm text={`حذف القيد رقم ${del}؟`} onNo={() => setDel(null)} onYes={async () => {
        const d = del; setDel(null);
        try { await api.del(`/api/journal/${d}`); toast('تم الحذف'); load(); } catch (e) { toast((e as Error).message, true); }
      }} />}
      <div className="print-only doc">
        <h1>{boot.settings.shop_name}</h1>
        <div>العمليات الحسابية من {showDate(from)} إلى {showDate(to)}</div>
        <table>
          <thead><tr><th>رقم</th><th>التاريخ</th><th>الحساب</th><th>مدين</th><th>دائن</th></tr></thead>
          <tbody>{rows.map((j) => [
            <tr key={j.id}><td>{j.id}</td><td>{showDate(j.date)}</td><td colSpan={3}><b>{j.description}</b></td></tr>,
            ...j.lines.map((l: any) => <tr key={j.id + '-' + l.id}><td /><td /><td>{l.code} – {l.name}</td><td className="n">{l.debit ? fmt(l.debit) : ''}</td><td className="n">{l.credit ? fmt(l.credit) : ''}</td></tr>),
          ])}</tbody>
        </table>
      </div>
    </>
  );
}

/* ================= أسعار اليوم ================= */
export function DayPrices() {
  const toast = useToast();
  const [date, setDate] = useState(todayISO());
  const [rows, setRows] = useState<{ item_id: number; name: string; price: number | null; last_price: number | null }[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => { api.get(`/api/day-prices?date=${date}`).then(setRows); }, [date]);
  const save = async () => {
    try { await api.put('/api/day-prices', { date, prices: rows.map((r) => ({ item_id: r.item_id, price: r.price })) }); toast('تم حفظ أسعار اليوم'); } catch (e) { toast((e as Error).message, true); }
  };
  const copyLast = () => setRows((rs) => rs.map((r) => ({ ...r, price: r.price ?? r.last_price })));
  const shown = rows.filter((r) => !q || r.name.includes(q) || String(r.item_id) === q);
  return (
    <Win title="أسعار اليوم">
      <div className="filters">
        <Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair>
        <Pair label="بحث"><input className="white" value={q} onChange={(e) => setQ(e.target.value)} /></Pair>
        <button className="bv" onClick={copyLast}>نسخ آخر سعر للفارغ</button>
        <button className="bv green" onClick={save}>حفظ</button>
      </div>
      <div className="scroll tall" onKeyDown={(e) => enterNav(e)}>
        <table className="grid">
          <thead><tr><th>رقم الصنف</th><th>اسم الصنف</th><th>سعر اليوم</th><th>آخر سعر</th></tr></thead>
          <tbody>{shown.map((r) => (
            <tr key={r.item_id}>
              <td className="calc">{r.item_id}</td><td className="t">{r.name}</td>
              <td style={{ width: 180 }}><MoneyInput value={r.price ?? 0} onChange={(v) => setRows((rs) => rs.map((x) => (x.item_id === r.item_id ? { ...x, price: v || null } : x)))} /></td>
              <td className="money">{r.last_price ? fmt(r.last_price) : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="note">في فاتورة المبيع، السعر يُعبّأ تلقائياً من أسعار اليوم عند اختيار الصنف (ويمكن تغييره).</p>
    </Win>
  );
}

/* ================= إقفال الصندوق اليومي ================= */
export function CashClose() {
  const toast = useToast();
  const [date, setDate] = useState(todayISO());
  const [d, setD] = useState<any>(null);
  const [counted, setCounted] = useState(0);
  const [note, setNote] = useState('');
  const load = () => api.get(`/api/cash-closing?date=${date}`).then((r) => { setD(r); setCounted(r.record?.counted ?? 0); setNote(r.record?.note ?? ''); });
  useEffect(() => { load(); }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <div className="loading">...</div>;
  const diff = counted - d.expected;
  const save = async () => {
    try { await api.post('/api/cash-closing', { date, counted, note }); toast('تم إقفال الصندوق'); load(); } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="إقفال الصندوق اليومي">
      <div className="filters"><Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair><button className="bv" onClick={() => go('sales-day')}>حركة الصندوق اليوم</button></div>
      <div className="lower" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }}>
        <div className="box totals">
          <div className="lbl">المفروض بالصندوق</div><MoneyInput readOnly value={d.expected} />
          <div className="lbl">النقد المعدود</div><MoneyInput value={counted} className="white" onChange={setCounted} />
          <div className="lbl">الفرق</div><div className="net"><MoneyInput readOnly value={diff} className={diff < 0 ? 'neg' : ''} /></div>
          <div className="lbl">ملاحظة</div><input className="white" value={note} onChange={(e) => setNote(e.target.value)} />
          <div /><button className="bv green" onClick={save}>{d.record ? 'تعديل الإقفال' : 'إقفال الصندوق'}</button>
        </div>
        <div className="box">
          <h3>آخر الإقفالات</h3>
          <div className="scroll" style={{ maxHeight: 300 }}>
            <table className="grid">
              <thead><tr><th>التاريخ</th><th>المفروض</th><th>المعدود</th><th>الفرق</th><th>المستخدم</th></tr></thead>
              <tbody>{d.history.map((h: any) => <tr key={h.id}><td className="calc">{showDate(h.date)}</td><Money v={h.expected} /><Money v={h.counted} /><Money v={h.difference} /><td className="t">{h.username}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </div>
      <p className="note">الفرق (زيادة أو نقص) يُسجَّل تلقائياً على حساب «فروقات صندوق» حتى يبقى رصيد الصندوق مطابقاً للنقد الفعلي.</p>
    </Win>
  );
}

/* ================= استلام وتسليم فراغة ================= */
export function EmptiesMove() {
  const { boot } = useBoot();
  const toast = useToast();
  const { user } = useAuth();
  const [date, setDate] = useState(todayISO());
  const [acct, setAcct] = useState<Account | null>(null);
  const [type, setType] = useState(boot.empty_types[0]?.id ?? 1);
  const [given, setGiven] = useState(0);
  const [returned, setReturned] = useState(0);
  const [broken, setBroken] = useState(0);
  const [price, setPrice] = useState(boot.empty_types[0]?.price ?? 0);
  const [note, setNote] = useState('');
  const [moves, setMoves] = useState<any[]>([]);
  const [pk, setPk] = useState(0);
  const [del, setDel] = useState<number | null>(null);
  const load = () => api.get(`/api/empties/moves?from=${date}&to=${date}`).then(setMoves);
  useEffect(() => { load(); }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!acct) { toast('اختر الحساب', true); return; }
    try {
      await api.post('/api/empties', { date, account_id: acct.id, empty_type_id: type, given, returned, broken, price, note });
      toast('تم تسجيل حركة الفراغة'); setAcct(null); setPk((k) => k + 1); setGiven(0); setReturned(0); setBroken(0); setNote(''); load();
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="استلام وتسليم فراغة">
      <div className="hdr" onKeyDown={(e) => enterNav(e, save)}>
        <Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair>
        <Pair label="الحساب"><AccountPicker key={pk} kind="all" id="em-acc" value={acct} onPick={setAcct} placeholder="زبون أو مورد" /></Pair>
        <Pair label="النوع"><select value={type} onChange={(e) => { setType(+e.target.value); setPrice(boot.empty_types.find((x) => x.id === +e.target.value)?.price ?? 0); }}>{boot.empty_types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Pair>
        <Pair label="تسليم (له)"><MoneyInput value={given} onChange={setGiven} className="white" /></Pair>
        <Pair label="استلام (منه)"><MoneyInput value={returned} onChange={setReturned} className="white" /></Pair>
        <Pair label="كسر / فقدان"><MoneyInput value={broken} onChange={setBroken} className="white" /></Pair>
        <Pair label="سعر الوحدة"><MoneyInput value={price} onChange={setPrice} className="white" /></Pair>
        <Pair label="ملاحظة"><input className="white" value={note} onChange={(e) => setNote(e.target.value)} /></Pair>
        <div><button className="bv green" style={{ width: '100%' }} onClick={save}>حفظ</button></div>
      </div>
      {acct && <p className="note">رصيد فراغة {acct.name} الحالي: <b>{fmt(acct.empties)}</b></p>}
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>الحساب</th><th>النوع</th><th>تسليم</th><th>استلام</th><th>كسر</th><th>المصدر</th><th>ملاحظة</th><th /></tr></thead>
          <tbody>
            {moves.length === 0 && <tr><td className="t" colSpan={8}>لا يوجد حركات بهذا التاريخ.</td></tr>}
            {moves.map((m) => (
              <tr key={m.id}>
                <td className="t">{m.account_name}</td><td className="t">{m.type_name}</td><td className="calc">{m.given || ''}</td><td className="calc">{m.returned || ''}</td><td className="calc">{m.broken || ''}</td>
                <td className="t">{m.source === 'sale' ? `فاتورة ${m.source_id}` : m.source === 'receipt' ? `استلام ${m.source_id}` : 'يدوي'}</td><td className="t">{m.note}</td>
                <td style={{ width: 30 }}>{m.source === 'manual' && can(user, 'accountant') && <button className="del" aria-label="حذف" onClick={() => setDel(m.id)}>×</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">الكسر يُسجَّل على الحساب بسعر الوحدة. للتسليم والاستلام مع البضاعة استعمل الفاتورة أو الاستلام مباشرة.</p>
      {del && <Confirm text="حذف هذه الحركة؟" onNo={() => setDel(null)} onYes={async () => {
        const d = del; setDel(null);
        try { await api.del(`/api/empties/${d}`); toast('تم الحذف'); load(); } catch (e) { toast((e as Error).message, true); }
      }} />}
    </Win>
  );
}

/* ================= ملف العمال ================= */
export function Workers() {
  const toast = useToast();
  const { user } = useAuth();
  const [rows, setRows] = useState<any[]>([]);
  const [d, setD] = useState({ name: '', phone: '', daily_wage: 0 });
  const [date, setDate] = useState(todayISO());
  const [wages, setWages] = useState<Record<number, number>>({});
  const load = () => api.get<any[]>('/api/workers').then((r) => { setRows(r); setWages(Object.fromEntries(r.filter((w) => w.active).map((w) => [w.id, w.daily_wage]))); });
  useEffect(() => { load(); }, []);
  const add = async () => {
    try { await api.post('/api/workers', d); toast('تمت إضافة العامل'); setD({ name: '', phone: '', daily_wage: 0 }); load(); } catch (e) { toast((e as Error).message, true); }
  };
  const upd = async (id: number, patch: object) => { try { await api.put(`/api/workers/${id}`, patch); load(); } catch (e) { toast((e as Error).message, true); } };
  const record = async () => {
    try {
      const r = await api.post('/api/workers/wages', { date, entries: Object.entries(wages).map(([id, amount]) => ({ worker_id: +id, amount })) });
      toast(`تم تسجيل ${r.count} أجرة`); load();
    } catch (e) { toast((e as Error).message, true); }
  };
  const acctOk = can(user, 'accountant');
  return (
    <Win title="ملف العمال">
      {acctOk && (
        <div className="hdr">
          <Pair label="الاسم"><input className="white" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Pair>
          <Pair label="الهاتف"><input className="num white" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} /></Pair>
          <Pair label="الأجرة اليومية"><MoneyInput value={d.daily_wage} className="white" onChange={(v) => setD({ ...d, daily_wage: v })} /></Pair>
          <div><button className="bv green" style={{ width: '100%' }} onClick={add}>+ إضافة عامل</button></div>
        </div>
      )}
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>رقم الحساب</th><th>الاسم</th><th>الهاتف</th><th>الأجرة اليومية</th><th>الرصيد</th><th>أجرة {showDate(date)}</th><th>فعّال</th></tr></thead>
          <tbody>{rows.map((w) => (
            <tr key={w.id}>
              <td className="calc">{w.code}</td>
              <td><input defaultValue={w.name} readOnly={!acctOk} onBlur={(e) => e.target.value !== w.name && upd(w.id, { name: e.target.value })} /></td>
              <td><input className="num" defaultValue={w.phone} readOnly={!acctOk} onBlur={(e) => e.target.value !== w.phone && upd(w.id, { phone: e.target.value })} /></td>
              <td><MoneyInput value={w.daily_wage} readOnly={!acctOk} onChange={(v) => setRows((rs) => rs.map((x) => (x.id === w.id ? { ...x, daily_wage: v } : x)))} /></td>
              <Money v={w.balance} />
              <td>{w.active ? <MoneyInput value={wages[w.id] ?? 0} onChange={(v) => setWages({ ...wages, [w.id]: v })} className="white" /> : null}</td>
              <td className="t"><input type="checkbox" checked={!!w.active} disabled={!acctOk} onChange={(e) => upd(w.id, { active: e.target.checked ? 1 : 0 })} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {acctOk && (
        <div className="bar">
          <Pair label="تاريخ الأجرة"><DateInput value={date} onChange={setDate} /></Pair>
          <button className="bv green" onClick={record}>تسجيل الأجور</button>
          <button className="bv" onClick={() => rows.forEach((w) => w.daily_wage !== undefined && upd(w.id, { daily_wage: num(w.daily_wage) }))}>حفظ الأجرة اليومية</button>
          <button className="bv" onClick={() => go('vouchers')}>دفع / سلفة لعامل</button>
        </div>
      )}
      <p className="note">تسجيل الأجور يضيف المبلغ لحساب العامل (له). الدفع له أو السلفة تتم من «مقبوضات ومدفوعات» بنوع «دفع». الرصيد السالب = للعامل علينا.</p>
    </Win>
  );
}
