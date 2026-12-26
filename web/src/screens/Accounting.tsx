import { useEffect, useState } from 'react';
import { api, can, enterNav, fmt, showDate, todayISO, waLink, type Account } from '../lib';
import { AccountPicker, Confirm, DateInput, go, Money, MoneyInput, Pair, useAuth, useBoot, useToast, Win } from '../ui';

/* ================= مقبوضات ومدفوعات ================= */
export function Vouchers({ kind: startKind = 'in' }: { kind?: 'in' | 'out' }) {
  const toast = useToast();
  const { user } = useAuth();
  const [date, setDate] = useState(todayISO());
  const [kind, setKind] = useState<'in' | 'out'>(startKind);
  const [acct, setAcct] = useState<Account | null>(null);
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [del, setDel] = useState<number | null>(null);
  const [pickerKey, setPickerKey] = useState(0);
  const load = () => api.get(`/api/vouchers?date=${date}`).then(setRows);
  useEffect(() => { load(); }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!acct) { toast('اختر الحساب', true); return; }
    try {
      const r = await api.post('/api/vouchers', { date, kind, account_id: acct.id, amount, note });
      toast(`تم حفظ ${kind === 'in' ? 'سند القبض' : 'سند الدفع'} رقم ${r.id}`);
      setAcct(null); setAmount(0); setNote(''); setPickerKey((k) => k + 1); load();
      setTimeout(() => document.getElementById('v-acc')?.focus(), 50);
    } catch (e) { toast((e as Error).message, true); }
  };
  const tin = rows.filter((r) => r.kind === 'in').reduce((a, r) => a + r.amount, 0);
  const tout = rows.filter((r) => r.kind === 'out').reduce((a, r) => a + r.amount, 0);
  return (
    <Win title="مقبوضات ومدفوعات">
      <div className="hdr" onKeyDown={(e) => enterNav(e, save)}>
        <Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair>
        <Pair label="النوع">
          <select value={kind} onChange={(e) => setKind(e.target.value as 'in' | 'out')}><option value="in">قبض (من زبون أو غيره)</option><option value="out">دفع (لمورد، مصروف، سلفة)</option></select>
        </Pair>
        <Pair label="الحساب"><AccountPicker key={pickerKey} kind="all" id="v-acc" value={acct} onPick={setAcct} placeholder="زبون، مورد، مصروف…" /></Pair>
        <Pair label="المبلغ ل.ل."><MoneyInput value={amount} onChange={setAmount} className="white" /></Pair>
        <Pair label="شرح"><input className="white" value={note} onChange={(e) => setNote(e.target.value)} /></Pair>
        <div><button className="bv green" style={{ width: '100%' }} onClick={save}>حفظ السند</button></div>
      </div>
      {acct && <p className="note">رصيد {acct.name}: <b>{fmt(acct.balance)}</b> (موجب = عليه لنا، سالب = له علينا)</p>}
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>رقم</th><th>النوع</th><th>الحساب</th><th>المبلغ</th><th>شرح</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="t" colSpan={6}>لا يوجد سندات بهذا التاريخ.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="calc">{r.id}</td><td className="t">{r.kind === 'in' ? 'قبض' : 'دفع'}</td><td className="t">{r.account_code} – {r.account_name}</td>
                <Money v={r.amount} /><td className="t">{r.note}</td>
                <td style={{ width: 30 }}>{can(user, 'accountant') && <button className="del" aria-label="حذف" onClick={() => setDel(r.id)}>×</button>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={6}>مجموع القبض: {fmt(tin)} · مجموع الدفع: {fmt(tout)}</td></tr></tfoot>
        </table>
      </div>
      <p className="note">المصاريف: اختر حساب المصروف (إيجار، مولد، رواتب…) مع نوع «دفع». السلف: اختر المزارع أو العامل مع نوع «دفع».</p>
      {del && <Confirm text={`حذف السند رقم ${del}؟`} onNo={() => setDel(null)} onYes={async () => {
        const d = del; setDel(null);
        try { await api.del(`/api/vouchers/${d}`); toast('تم الحذف'); load(); } catch (e) { toast((e as Error).message, true); }
      }} />}
    </Win>
  );
}

/* ================= كشف حساب ================= */
function waText(shop: string, data: any, from: string, to: string) {
  const last = data.lines.slice(-10).map((l: any) => `${showDate(l.date)}  ${l.description.split(' – ')[0]}  ${l.debit ? '+' + fmt(l.debit) : '-' + fmt(l.credit)}`);
  const emp = data.empties.filter((e: any) => e.balance).map((e: any) => `${e.name}: ${e.balance}`).join('، ');
  return [`${shop}`, `كشف حساب: ${data.account.name}`, from || to ? `من ${showDate(from) || 'البداية'} إلى ${showDate(to) || 'اليوم'}` : '', '', ...last, '',
    `الرصيد: ${fmt(data.closing)} ل.ل.`, emp ? `فراغة: ${emp}` : ''].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
}
const SOURCE_ROUTE: Record<string, string> = { sale: 'sale', receipt: 'receipt', settlement: 'settle' };
export function Statement({ id }: { id?: string }) {
  const { boot } = useBoot();
  const [acct, setAcct] = useState<Account | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<any>(null);
  useEffect(() => { if (id) api.get(`/api/accounts/${id}`).then(setAcct).catch(() => {}); }, [id]);
  useEffect(() => {
    if (!acct) { setData(null); return; }
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    api.get(`/api/reports/statement/${acct.id}?${q}`).then(setData);
  }, [acct, from, to]);
  return (
    <>
      <Win title="كشف حساب">
        <div className="filters">
          <Pair label="الحساب"><AccountPicker kind="all" id="st-acc" value={acct} onPick={setAcct} /></Pair>
          <Pair label="من تاريخ"><DateInput value={from} onChange={setFrom} /></Pair>
          <Pair label="إلى تاريخ"><DateInput value={to} onChange={setTo} /></Pair>
          {(from || to) && <button className="bv" onClick={() => { setFrom(''); setTo(''); }}>كل الفترة</button>}
          {data && <button className="bv" onClick={() => window.print()}>طباعة</button>}
          {data && <button className="bv" onClick={() => go('customer-qty', data.account.id)}>تفصيلي بالأصناف</button>}
          {data && <button className="bv" onClick={() => go('empties-statement', data.account.id)}>كشف فراغة</button>}
          {data && (data.account.phone ? (
            <a className="bv green" style={{ textDecoration: 'none' }} target="_blank" rel="noreferrer" href={waLink(data.account.phone, waText(boot.settings.shop_name, data, from, to))}>إرسال واتساب</a>
          ) : <span className="note">أضف رقم هاتف للحساب لإرسال الكشف على واتساب</span>)}
        </div>
        {data && (
          <>
            <div className="cards">
              <div className="card"><div className="k">رصيد أول المدة</div><div className="v">{fmt(data.opening)}</div></div>
              <div className="card"><div className="k">الرصيد الحالي</div><div className={'v' + (data.closing < 0 ? ' neg' : '')}>{fmt(data.closing)}</div></div>
              {data.empties.filter((e: any) => e.balance).map((e: any) => (
                <div className="card" key={e.id}><div className="k">فراغة: {e.name}</div><div className="v">{fmt(e.balance)}</div></div>
              ))}
            </div>
            <div className="scroll tall">
              <table className="grid">
                <thead><tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
                <tbody>
                  {data.lines.length === 0 && <tr><td className="t" colSpan={5}>لا يوجد حركات.</td></tr>}
                  {data.lines.map((l: any, i: number) => (
                    <tr key={i} className={SOURCE_ROUTE[l.source] ? 'click' : ''} onClick={() => SOURCE_ROUTE[l.source] && go(SOURCE_ROUTE[l.source], l.source_id)}>
                      <td className="calc">{showDate(l.date)}</td><td className="t">{l.description}</td>
                      <Money v={l.debit} /><Money v={l.credit} /><Money v={l.balance} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="note">موجب = الحساب مدين لنا · سالب = نحن مدينون له. اضغط على سطر لفتح الفاتورة أو الاستلام.</p>
          </>
        )}
        {!data && <p className="note">اختر زبوناً أو مورداً أو أي حساب.</p>}
      </Win>
      {data && (
        <div className="print-only doc">
          <h1>{boot.settings.shop_name}</h1>
          <div>كشف حساب: {data.account.code} – {data.account.name}</div>
          <div className="meta"><div>من: {showDate(from) || 'البداية'}</div><div>إلى: {showDate(to) || showDate(todayISO())}</div></div>
          <table>
            <thead><tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
            <tbody>
              <tr><td /><td>رصيد أول المدة</td><td /><td /><td className="n">{fmt(data.opening)}</td></tr>
              {data.lines.map((l: any, i: number) => <tr key={i}><td>{showDate(l.date)}</td><td>{l.description}</td><td className="n">{l.debit ? fmt(l.debit) : ''}</td><td className="n">{l.credit ? fmt(l.credit) : ''}</td><td className="n">{fmt(l.balance)}</td></tr>)}
            </tbody>
          </table>
          <div className="foot">الرصيد النهائي: {fmt(data.closing)} ل.ل.</div>
        </div>
      )}
    </>
  );
}

/* ================= المبيعات اليومية + الصندوق ================= */
export function DailySales() {
  const [date, setDate] = useState(todayISO());
  const [d, setD] = useState<any>(null);
  useEffect(() => { api.get(`/api/reports/daily-sales?date=${date}`).then(setD); }, [date]);
  if (!d) return <div className="loading">...</div>;
  const sales = d.sales.reduce((a: number, s: any) => a + (s.type === 'sale' ? s.net : -s.net), 0);
  return (
    <Win title="عرض المبيعات اليومية والصندوق">
      <div className="filters"><Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair></div>
      <div className="cards">
        <div className="card"><div className="k">صافي المبيعات</div><div className="v">{fmt(sales)}</div></div>
        <div className="card"><div className="k">عدد الفواتير</div><div className="v">{d.sales.length}</div></div>
        <div className="card"><div className="k">الصندوق أول اليوم</div><div className="v">{fmt(d.cash.opening)}</div></div>
        <div className="card"><div className="k">مقبوض اليوم</div><div className="v">{fmt(d.cash.cash_in)}</div></div>
        <div className="card"><div className="k">مدفوع اليوم</div><div className="v">{fmt(d.cash.cash_out)}</div></div>
        <div className="card"><div className="k">الصندوق آخر اليوم (المفروض)</div><div className="v">{fmt(d.cash.closing)}</div></div>
      </div>
      <div className="lower" style={{ gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1fr)' }}>
        <div className="scroll tall">
          <table className="grid">
            <thead><tr><th>رقم</th><th>الزبون</th><th>الصافي</th><th>دفعة</th></tr></thead>
            <tbody>
              {d.sales.map((s: any) => (
                <tr key={s.id} className="click" onClick={() => go('sale', s.id)}>
                  <td className="calc">{s.id}</td><td className="t">{s.type === 'return' ? '(مرتجع) ' : ''}{s.customer_name}</td><Money v={s.net} /><Money v={s.payment} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="scroll tall">
          <table className="grid">
            <thead><tr><th>الصنف</th><th>الكمية</th><th>الوزن</th><th>المبلغ</th></tr></thead>
            <tbody>{d.byItem.map((i: any) => <tr key={i.id}><td className="t">{i.name}</td><td className="calc">{fmt(i.qty)}</td><td className="calc">{i.weight ? fmt(i.weight) : ''}</td><Money v={i.total} /></tr>)}</tbody>
          </table>
        </div>
      </div>
      <p className="note">إقفال الصندوق: عُدّ النقد آخر النهار وقارنه بـ«الصندوق آخر اليوم».</p>
    </Win>
  );
}

/* ================= أرصدة حسابات (زبائن / موردين) + فراغة ================= */
export function Balances({ kind = 'customer' }: { kind?: string }) {
  const [rows, setRows] = useState<Account[]>([]);
  const [hideZero, setHideZero] = useState(true);
  const isEmpties = kind === 'empties';
  useEffect(() => { api.get<Account[]>(`/api/accounts?kind=${isEmpties ? 'all' : kind}`).then(setRows); }, [kind, isEmpties]);
  const shown = rows.filter((r) => (isEmpties ? r.empties !== 0 : !hideZero || r.balance !== 0));
  const total = shown.reduce((a, r) => a + (isEmpties ? r.empties : r.balance), 0);
  const title = isEmpties ? 'أرصدة الفراغة' : kind === 'customer' ? 'أرصدة حسابات الزبائن' : 'أرصدة حسابات الموردين';
  return (
    <Win title={title}>
      <div className="filters">
        {!isEmpties && <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700 }}><input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} /> إخفاء الأرصدة الصفر</label>}
        <button className="bv" onClick={() => go('balances', 'customer')}>الزبائن</button>
        <button className="bv" onClick={() => go('balances', 'supplier')}>الموردون</button>
        <button className="bv" onClick={() => go('empties')}>الفراغة</button>
      </div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>رقم الحساب</th><th>الاسم</th><th>العنوان</th><th>{isEmpties ? 'رصيد الفراغة' : 'الرصيد'}</th>{!isEmpties && <th>فراغة</th>}</tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td className="t" colSpan={5}>لا يوجد أرصدة.</td></tr>}
            {shown.map((r) => (
              <tr key={r.id} className="click" onClick={() => go('statement', r.id)}>
                <td className="calc">{r.code}</td><td className="t">{r.name}</td><td className="t">{r.address}</td>
                {isEmpties ? <td className="calc">{fmt(r.empties)}</td> : <><Money v={r.balance} /><td className="calc">{r.empties || ''}</td></>}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3}>المجموع</td><td className="money">{fmt(total)}</td>{!isEmpties && <td />}</tr></tfoot>
        </table>
      </div>
    </Win>
  );
}

export function Overdue() {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get('/api/reports/overdue').then(setRows); }, []);
  return (
    <Win title="أرصدة الزبائن المتأخرة">
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>رقم الحساب</th><th>الزبون</th><th>الهاتف</th><th>الرصيد</th><th>سقف الدين</th><th>آخر مبيع</th><th>آخر دفعة</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="t" colSpan={7}>لا يوجد زبائن عليهم أرصدة.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className={'click' + (r.credit_limit && r.balance > r.credit_limit ? ' bad' : '')} onClick={() => go('statement', r.id)}>
                <td className="calc">{r.code}</td><td className="t">{r.name}</td><td className="calc">{r.phone}</td><Money v={r.balance} />
                <td className="money">{r.credit_limit ? fmt(r.credit_limit) : ''}</td><td className="calc">{showDate(r.last_sale)}</td><td className="calc">{showDate(r.last_payment)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">بالأحمر: تجاوز سقف الدين.</p>
    </Win>
  );
}

/* ================= ميزان مراجعة ================= */
export function TrialBalance() {
  const [to, setTo] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get(`/api/reports/trial-balance${to ? `?to=${to}` : ''}`).then(setRows); }, [to]);
  const d = rows.reduce((a, r) => a + r.debit, 0), c = rows.reduce((a, r) => a + r.credit, 0);
  return (
    <Win title="ميزان مراجعة">
      <div className="filters"><Pair label="لغاية تاريخ"><DateInput value={to} onChange={setTo} /></Pair></div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>رقم الحساب</th><th>الحساب</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="click" onClick={() => go('statement', r.id)}>
                <td className="calc">{r.code}</td><td className="t">{r.name}</td><Money v={r.debit} /><Money v={r.credit} /><Money v={r.debit - r.credit} />
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={2}>المجموع {d === c ? '✓ متوازن' : '✗ غير متوازن'}</td><td className="money">{fmt(d)}</td><td className="money">{fmt(c)}</td><td className="money">{fmt(d - c)}</td></tr></tfoot>
        </table>
      </div>
    </Win>
  );
}

