import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { amountInWords, api, fmt, showDate, todayISO, type Account } from '../lib';
import { go, useBoot, useToast } from '../ui';
import { AcctBox, Btn, DateIn, DWin, L, PasswordPrompt, PrintPreview, Radio, RO, nextField, useAccounts } from '../delphi';
import { ItemBox } from './common';
import Menu from './Menu';
import { Popup } from './Receipt';

/** printed numbers like the old reports: 83 040 000, blank for zero */
const sp = (v: number, d = 0) => (Math.abs(v) < 0.005 ? '' : v.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }).replace(/,/g, ' '));
const qs = (o: Record<string, unknown>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null).map(([k, v]) => [k, String(v)])).toString();
const firstOfYear = () => `${new Date().getFullYear()}-01-01`;
const sumOf = (rs: any[], k: string) => rs.reduce((a, r) => a + (Number(r[k]) || 0), 0);
function groupBy<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return [...m.entries()];
}
const firstOfMonth = () => todayISO().slice(0, 8) + '01';

/** report dialogs open over the main menu, like the old program */
function OverMenu({ children }: { children: ReactNode }) {
  return (
    <>
      <Menu />
      <div className="d-modal-back" style={{ background: 'rgba(0,0,0,.15)' }}>{children}</div>
    </>
  );
}
const Dlg = ({ children, navy, width = 520, title }: { children: ReactNode; navy?: boolean; width?: number; title?: string }) => (
  <div className={'d-dialog' + (navy ? ' navy' : '')} style={{ width: `min(${width}px, 100%)` }} onKeyDown={(e) => nextField(e)}>
    {title && <div className="d-title" style={{ margin: '-12px -12px 4px', height: 28 }}><img src="/logo.svg" alt="" /><div className="t">{title}</div><span className="ctl x" onClick={() => go('menu')}>&#10005;</span></div>}
    {children}
  </div>
);
/** account box with its number next to it */
function AcctRange({ label, rows, value, onPick, id }: { label: string; rows: Account[]; value: Account | null; onPick: (a: Account | null) => void; id: string }) {
  return (
    <div className="d-row"><L w={100}>{label}</L><div style={{ flex: 1 }}><AcctBox id={id} rows={rows} value={value} onPick={onPick} /></div><RO v={value?.code ?? ''} w={110} /></div>
  );
}

/* ============================================================================
   كشف حساب: dialog (16 27) → screen (17) / print (18)
   ============================================================================ */
export function Statement({ id }: { id?: string }) {
  const { boot } = useBoot();
  const toast = useToast();
  const { rows } = useAccounts('all');
  const [cur, setCur] = useState<'LBP' | 'USD'>('LBP');
  const [from, setFrom] = useState(firstOfYear());
  const [to, setTo] = useState(todayISO());
  const [a1, setA1] = useState<Account | null>(null);
  const [a2, setA2] = useState<Account | null>(null);
  const [code, setCode] = useState('');
  const [data, setData] = useState<any[] | null>(null);
  const [view, setView] = useState<null | 'screen' | 'print'>(null);
  const [side, setSide] = useState<null | { t: string; rows: any[]; cols: [string, string][] }>(null);

  useEffect(() => {
    if (id && rows.length && !a1) { const a = rows.find((x) => String(x.id) === id) ?? null; setA1(a); setA2(a); }
  }, [id, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (v: 'screen' | 'print') => {
    const fc = code.trim() || a1?.code, tc = code.trim() || a2?.code || a1?.code;
    if (!fc) { toast('اختر الحساب', true); return; }
    try {
      const r = await api.get<any[]>(`/api/reports/statement2?${qs({ from_code: fc, to_code: tc, from, to, currency: cur })}`);
      if (!r.length) { toast('لا يوجد حسابات', true); return; }
      setData(r); setView(v);
    } catch (e) { toast((e as Error).message, true); }
  };
  const showSide = async (k: 'empties' | 'open' | 'sales') => {
    if (!a1) { toast('اختر الحساب', true); return; }
    if (k === 'empties') {
      const r = await api.get<any[]>(`/api/reports/statement2?${qs({ from_code: a1.code, to_code: a1.code })}`);
      setSide({ t: `أرصدة الفراغة — ${a1.name}`, rows: (r[0]?.empties ?? []).map((e: any) => ({ name: e.name, qty: fmt(e.balance ?? e.qty ?? 0) })), cols: [['name', 'الفراغة'], ['qty', 'الرصيد']] });
    } else if (k === 'open') {
      const r = await api.get<any[]>(`/api/receipts?${qs({ supplier_id: a1.id, status: 'open' })}`);
      setSide({ t: `استلامات غير مسكرة — ${a1.name}`, rows: r.map((x) => ({ id: x.id, date: showDate(x.date), type: x.type === 'purchase' ? 'شراء' : 'أمانة', net: fmt(x.net) })), cols: [['id', 'رقم'], ['date', 'التاريخ'], ['type', 'النوع'], ['net', 'الصافي']] });
    } else {
      const r = await api.get<any[]>(`/api/sales?${qs({ customer_id: a1.id, from, to })}`);
      setSide({ t: `فواتير مبيعات — ${a1.name}`, rows: r.map((x) => ({ id: x.id, date: showDate(x.date), net: fmt(x.net), pay: fmt(x.payment) })), cols: [['id', 'رقم'], ['date', 'التاريخ'], ['net', 'الصافي'], ['pay', 'دفعة']] });
    }
  };

  if (view === 'screen' && data) return <StatementScreen d={data[0]} from={from} to={to} onClose={() => setView(null)} onPrint={() => setView('print')} />;
  return (
    <OverMenu>
      <Dlg navy title="كشف حساب" width={760}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 12 }}>
          <div style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
            <div className="d-row"><Btn onClick={() => showSide('open')}>عرض استلامات غير مسكرة</Btn><Btn onClick={() => showSide('empties')}>عرض أرصدة الفراغة</Btn></div>
            <div className="d-row"><Btn disabled title="غير متوفرة">عرض استلامات غير مطبوعة</Btn><Btn onClick={() => showSide('sales')}>فواتير مبيعات أمانة</Btn></div>
            <fieldset className="d-group" style={{ marginTop: 10 }}><legend>العملات</legend>
              <Radio name="cur" checked={cur === 'USD'} onChange={() => setCur('USD')}><span style={{ color: '#fff' }}>دولار أميركي</span></Radio>
              <Radio name="cur" checked={cur === 'LBP'} onChange={() => setCur('LBP')}><span style={{ color: '#fff' }}>عملة محلية</span></Radio>
              <Radio name="cur" checked={false} onChange={() => setCur('USD')}><span style={{ color: '#fff' }}>عملة أجنبية</span></Radio>
              <Radio name="cur" checked={false} onChange={() => setCur('LBP')}><span style={{ color: '#fff' }}>عملة أجنبيه + عملة محلية</span></Radio>
            </fieldset>
          </div>
          <div style={{ display: 'grid', gap: 4 }}>
            <div className="d-row"><L w={100}>الفرع</L><select className="d-sel" style={{ width: 120 }}><option>****</option><option>local</option></select></div>
            <div className="d-row"><L w={100}>من تاريخ</L><DateIn value={from} onChange={setFrom} w={110} /></div>
            <div className="d-row"><L w={100}>الى تاريخ</L><DateIn value={to} onChange={setTo} w={110} /></div>
            <AcctRange id="st-a1" label="من حساب" rows={rows} value={a1} onPick={(a) => { setA1(a); if (!a2 || a2.code < (a?.code ?? '')) setA2(a); }} />
            <AcctRange id="st-a2" label="الى حساب" rows={rows} value={a2} onPick={setA2} />
            <div className="d-row"><L w={100}>CODE</L><input className="d-in num" style={{ width: 110 }} value={code} placeholder="*" onChange={(e) => setCode(e.target.value)} /></div>
          </div>
        </div>
        <div className="d-row" style={{ justifyContent: 'center' }}>
          <Btn c="maroon" onClick={() => run('screen')}>استعراض</Btn><Btn c="maroon" onClick={() => run('print')}>طباعة</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn>
        </div>
      </Dlg>
      {side && (
        <Popup title={side.t} onClose={() => setSide(null)} width={560}>
          <table className="d-grid"><thead><tr>{side.cols.map(([, t]) => <th key={t}>{t}</th>)}</tr></thead>
            <tbody>{side.rows.map((r, k) => <tr key={k}>{side.cols.map(([c]) => <td key={c} className="t">{r[c]}</td>)}</tr>)}
              {!side.rows.length && <tr><td className="t" colSpan={side.cols.length}>لا يوجد</td></tr>}</tbody></table>
        </Popup>
      )}
      {view === 'print' && data && (
        <PrintPreview onClose={() => setView(null)}>
          {data.map((d, k) => <StatementPage key={d.account.id} d={d} from={from} to={to} shop={boot.settings.shop_name} cur={cur} brk={k > 0} />)}
          {data.length > 1 && <CategoryTotal data={data} from={from} to={to} shop={boot.settings.shop_name} cur={cur} />}
        </PrintPreview>
      )}
    </OverMenu>
  );
}

function StatementScreen({ d, from, to, onClose, onPrint }: { d: any; from: string; to: string; onClose: () => void; onPrint: () => void }) {
  const f2 = (v: number) => (v < 0 ? `${fmt(-v, 2)}-` : fmt(v, 2));
  return (
    <DWin title="كشف حساب" onClose={onClose}>
      <div style={{ background: '#e8e8e8', padding: 8, display: 'grid', gap: 6 }}>
        <div className="d-row" style={{ justifyContent: 'space-between' }}>
          <div className="d-row"><L w={100}>اسم الحساب</L><RO v={`${d.account.name}  —  ${d.account.code}`} w={380} /></div>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={90}>من تاريخ</L><RO v={showDate(from)} w={100} /></div>
            <div className="d-row"><L w={90}>الى تاريخ</L><RO v={showDate(to)} w={100} /></div>
          </div>
        </div>
        <div className="d-gridwrap" style={{ height: 'calc(100vh - 290px)', minHeight: 260 }}>
          <table className="d-grid">
            <thead><tr><th style={{ width: 16 }} /><th style={{ width: 90 }}>التاريخ</th><th style={{ width: 80 }}>المستند</th><th>الشرح</th><th style={{ width: 130 }}>مدين</th><th style={{ width: 130 }}>دائن</th><th style={{ width: 140 }}>رصيد</th></tr></thead>
            <tbody>
              {d.opening ? <tr><td className="ind" /><td className="n">{showDate(from)}</td><td /><td className="t">رصيد سابق</td><td className="n">{d.opening > 0 ? f2(d.opening) : '0.00'}</td><td className="n">{d.opening < 0 ? f2(-d.opening) : '0.00'}</td><td className="n">{f2(d.opening)}</td></tr> : null}
              {d.lines.map((l: any, k: number) => (
                <tr key={k}><td className="ind" /><td className="n">{showDate(l.date)}</td><td className="n">{l.doc}</td><td className="t">{l.description}</td>
                  <td className="n">{f2(l.debit)}</td><td className="n">{f2(l.credit)}</td><td className="n">{f2(l.balance)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="d-row" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={120}>قيمة آخر دفعة</L><RO v={d.last_payment ? fmt(d.last_payment.amount) : ''} w={130} /></div>
            <div className="d-row"><L w={120}>تاريخ آخر دفعة</L><RO v={d.last_payment ? showDate(d.last_payment.date) : '__/__/__'} w={130} /></div>
          </div>
          <div className="d-row"><L w={90}>المجموع</L><RO v={fmt(d.period.debit)} w={130} /><RO v={fmt(d.period.credit)} w={130} /><RO v={fmt(d.period.balance)} w={140} big /></div>
        </div>
        <div className="d-row"><Btn c="maroon" onClick={onPrint}>طباعة</Btn><Btn c="maroon" onClick={onClose}>خروج</Btn></div>
      </div>
    </DWin>
  );
}

/** كشف حساب لعدة حسابات (من حساب … الى حساب / CODE): مجموع الفئة at the end, with the amount in words */
function CategoryTotal({ data, from, to, shop, cur }: { data: any[]; from: string; to: string; shop: string; cur: string }) {
  const s = (f: (d: any) => number) => data.reduce((a, d) => a + f(d), 0);
  const bal = s((d) => d.period.balance);
  return (
    <div style={{ breakBefore: 'page', marginTop: 30 }}>
      <div className="hdr"><span>{shop}</span><span>بتاريخ {showDate(todayISO())}</span></div>
      <h1>مجموع الفئة</h1>
      <div className="hdr"><span>من حساب {data[0].account.code} الى حساب {data[data.length - 1].account.code}</span><span>من تاريخ {showDate(from)} الى تاريخ {showDate(to)}</span></div>
      <table>
        <thead><tr><th>رقم الحساب</th><th>اسم الحساب</th><th className="n">مدين</th><th className="n">دائن</th><th className="n">الرصيد</th></tr></thead>
        <tbody>
          {data.map((d) => <tr key={d.account.id}><td>{d.account.code}</td><td>{d.account.name}</td><td className="n">{sp(d.period.debit + Math.max(0, d.opening))}</td><td className="n">{sp(d.period.credit + Math.max(0, -d.opening))}</td><td className="n">{sp(d.period.balance)}</td></tr>)}
          <tr className="tot"><td colSpan={2}>مجموع الفئة ({data.length})</td><td className="n">{sp(s((d) => d.period.debit + Math.max(0, d.opening)))}</td><td className="n">{sp(s((d) => d.period.credit + Math.max(0, -d.opening)))}</td><td className="n">{sp(bal)}</td></tr>
        </tbody>
      </table>
      <div style={{ marginTop: 10 }}><b>{bal >= 0 ? 'عليهم' : 'لهم'}</b> <span className="box">{fmt(Math.abs(bal))}</span></div>
      <div className="words">{amountInWords(bal, cur === 'USD' ? 'دولار أميركي' : 'ليرة لبنانية')}</div>
    </div>
  );
}

/** printed كشف حساب (batch 2 photos 11 12 14): no shop header, boxed column titles, dashed lines between rows,
 *  مجموع الفترة (its balance = مدين − دائن of the period), مجموع لتاريخ اليوم, then عليه/له [balance] boxed under الرصيد,
 *  the amount in words, and رصيد <empties kind> for every kind on the right */
function StatementPage({ d, from, to, cur, brk }: { d: any; from: string; to: string; shop?: string; cur: string; brk?: boolean }) {
  const bal = d.period.balance;
  const H = ({ t, w }: { t: string; w: number }) => <th style={{ textAlign: 'center' }}><span className="box" style={{ minWidth: w }}>{t}</span></th>;
  return (
    <div style={brk ? { breakBefore: 'page', marginTop: 30 } : { marginTop: 20 }}>
      <h1 style={{ marginBottom: 2 }}>كشف حساب</h1>
      <div className="hdr" style={{ justifyContent: 'center' }}><span>بتاريخ &nbsp; {showDate(todayISO())}</span></div>
      <div className="hdr" style={{ alignItems: 'flex-end' }}>
        <span>السيد/السادة : <b>{d.account.name}</b></span>
        <span><span className="box" style={{ minWidth: 60 }}>العملة</span> <span className="box" style={{ minWidth: 50 }}>{cur === 'USD' ? '$' : 'ل.ل.'}</span></span>
        <span style={{ display: 'grid', gap: 2 }}><span>من تاريخ &nbsp; {showDate(from)}</span><span>إلى تاريخ &nbsp; {showDate(to)}</span></span>
      </div>
      <table className="qr-boxhead">
        <thead><tr><H t="التاريخ" w={60} /><H t="المستند" w={50} /><H t="البيان" w={200} /><H t="مدين" w={110} /><H t="دائن" w={110} /><H t="الرصيد" w={120} /></tr></thead>
        <tbody>
          <tr><td /><td /><td>رصيد ما قبله</td><td className="n">{d.opening > 0 ? sp(d.opening) : ''}</td><td className="n">{d.opening < 0 ? sp(-d.opening) : ''}</td><td className="n">{sp(d.opening) || '0'}</td></tr>
          {d.lines.map((l: any, k: number) => (
            <tr key={k}><td>{showDate(l.date)}</td><td>{l.doc}</td><td>{l.description}</td><td className="n">{sp(l.debit)}</td><td className="n">{sp(l.credit)}</td><td className="n">{sp(l.balance)}</td></tr>
          ))}
          <tr className="nb">
            <td colSpan={2} rowSpan={2} style={{ verticalAlign: 'top', fontSize: 10.5, fontWeight: 700, paddingTop: 4 }}>
              {(d.empties ?? []).map((e: any) => <div key={e.name}>رصيد {e.name} : &nbsp; {Math.round(e.balance ?? e.qty ?? 0)}</div>)}
            </td>
            <td style={{ fontWeight: 700, borderTop: '1px solid #000' }}>مجموع الفترة</td>
            <td className="n" style={{ fontWeight: 700, borderTop: '1px solid #000' }}>{sp(d.period.debit)}</td>
            <td className="n" style={{ fontWeight: 700, borderTop: '1px solid #000' }}>{sp(d.period.credit)}</td>
            <td className="n" style={{ fontWeight: 700, borderTop: '1px solid #000' }}>{sp(d.period.debit - d.period.credit) || '0'}</td>
          </tr>
          <tr className="nb">
            <td style={{ fontWeight: 700 }}>مجموع لتاريخ اليوم</td><td className="n" style={{ fontWeight: 700 }}>{sp(d.to_date.debit)}</td><td className="n" style={{ fontWeight: 700 }}>{sp(d.to_date.credit)}</td>
            <td className="n" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}><span className="box" style={{ minWidth: 100 }}>{Math.round(Math.abs(bal))}</span> {bal >= 0 ? 'عليه' : 'له'}</td>
          </tr>
        </tbody>
      </table>
      <div className="words">{amountInWords(bal, cur === 'USD' ? 'دولار أميركي' : 'ليرة لبنانية')}</div>
      <div className="pno">1</div>
    </div>
  );
}

/* ============================================================================
   كشف تفصيلي/زبون/كميات: dialog (19 20) → print (32)
   ============================================================================ */
export function Detailed() {
  const { boot } = useBoot();
  const toast = useToast();
  const { rows } = useAccounts('party');
  const [acct, setAcct] = useState<Account | null>(null);
  const [item, setItem] = useState<number | null>(null);
  const [from, setFrom] = useState(firstOfYear());
  const [to, setTo] = useState(todayISO());
  const [data, setData] = useState<any[] | null>(null);
  const run = async () => {
    if (!acct) { toast('اختر الزبون (اكتب الاسم واضغط Enter أو SHIFT)', true); document.getElementById('dq-a')?.focus(); return; }
    try {
      const r = await api.get<any[]>(`/api/reports/detailed-qty?${qs({ account_id: acct.id, item_id: item, from, to })}`);
      if (!r.length) { toast(`لا يوجد مبيعات لـ ${acct.name} من ${showDate(from)} الى ${showDate(to)}`, true); return; }
      setData(r);
    } catch (e) { toast((e as Error).message, true); }
  };
  const groups = (data ?? []).reduce<Map<number, any[]>>((m, r) => m.set(r.sale_id, [...(m.get(r.sale_id) ?? []), r]), new Map());
  const sum = (rs: any[], k: string) => rs.reduce((a, r) => a + (r.type === 'return' ? -1 : 1) * (r[k] ?? 0), 0);
  return (
    <OverMenu>
      <Dlg width={520}>
        <div className="d-row"><L w={100}>اسم الزبون</L><div style={{ flex: 1 }}><AcctBox id="dq-a" rows={rows} value={acct} onPick={setAcct} /></div></div>
        <div className="d-row"><L w={100}>الصنف</L><div style={{ flex: 1 }}><ItemBox id="dq-i" items={boot.items} value={item} onPick={setItem} placeholder="*** كل الأصناف — أو اكتب رقم/اسم الصنف" /></div></div>
        <div className="d-row"><L w={100}>من تاريخ</L><DateIn value={from} onChange={setFrom} w={110} /></div>
        <div className="d-row"><L w={100}>الى تاريخ</L><DateIn value={to} onChange={setTo} w={110} /></div>
        <div className="d-row" style={{ justifyContent: 'center', background: 'var(--d-navy)', padding: 6 }}><Btn c="maroon" onClick={run}>طباعة</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn></div>
      </Dlg>
      {data && (
        <PrintPreview onClose={() => setData(null)}>
          <div className="hdr"><span>السيد/السادة: {acct?.name}</span><span>من تاريخ {showDate(from)} &nbsp; إلى تاريخ {showDate(to)} &nbsp; بتاريخ {showDate(todayISO())} &nbsp; صفحة 1</span></div>
          <h1>كشف حساب تفصيلي</h1>
          <table>
            <thead><tr><th>رقم الفاتورة</th><th>التاريخ</th><th>إسم الصنف</th><th>التعبئة</th><th className="n">الكمية</th><th className="n">قائم</th><th className="n">صافي</th><th className="n">السعر</th><th className="n">المجموع</th></tr></thead>
            <tbody>
              {[...groups.entries()].map(([sid, rs]) => (
                <Fragment key={sid}>
                  {rs.map((r, k) => (
                    <tr key={k}><td>{r.sale_id}</td><td>{showDate(r.date)}</td><td>{r.item_name}{r.type === 'return' ? ' (مرتجع)' : ''}</td><td>{r.packaging_name ?? '='}</td>
                      <td className="n">{fmt(r.qty)}</td><td className="n">{fmt(r.gross)}</td><td className="n">{fmt(r.net_weight)}</td><td className="n">{fmt(r.price)}</td><td className="n">{fmt(r.total)}</td></tr>
                  ))}
                  <tr><td colSpan={8} /><td className="n" style={{ fontWeight: 700, borderTop: '1px solid #000' }}>{fmt(sum(rs, 'total'))}</td></tr>
                </Fragment>
              ))}
              <tr className="tot"><td colSpan={4}>مجموع عام</td><td className="n">{fmt(sum(data, 'qty'))}</td><td className="n">{fmt(sum(data, 'gross'))}</td><td className="n">{fmt(sum(data, 'net_weight'))}</td><td /><td className="n">{fmt(sum(data, 'total'))} ل.ل</td></tr>
            </tbody>
          </table>
          <div className="pno">1</div>
        </PrintPreview>
      )}
    </OverMenu>
  );
}

/* ============================================================================
   تقرير موردين: dialog (34 35) → تقرير النقلات (36) and the other three kinds
   ============================================================================ */
const KINDS = [['consignment', 'استلامات أمانة'], ['purchase', 'فواتير شراء'], ['trucks', 'نقلات'], ['bazaars', 'بازارات']] as const;
/** مبيع / تسكير and تقرير موردين open the same dialog in the old program (photos 34 35) and print the same report (36, batch 2 photo 15) */
export function Suppliers() {
  const { rows } = useAccounts('party');
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('consignment');
  const [acct, setAcct] = useState<Account | null>(null);
  const [pw, setPw] = useState(false);
  const [data, setData] = useState<any[] | null>(null);
  const toast = useToast();
  const load = async () => {
    try {
      const r = await api.get<any[]>(`/api/reports/suppliers?${qs({ kind, from, to, account_id: acct?.id })}`);
      if (!r.length) { toast(`لا يوجد استلامات من ${showDate(from)} الى ${showDate(to)}`, true); return; }
      setData(r);
    } catch (e) { toast((e as Error).message, true); }
  };
  const print = () => (kind === 'trucks' ? setPw(true) : load());
  // every kind is grouped by رقم النقلة like the printout; trucks with a number first, رقم النقلة 0 (no truck) last
  const groupKey = (r: any) => (kind === 'bazaars' ? `بازار ${r.bazaar}` : `رقم النقلة ${r.truck_no || 0}`);
  const ordered = [...(data ?? [])].sort((x, y) => (kind === 'bazaars' ? String(x.bazaar).localeCompare(String(y.bazaar), 'ar')
    : (String(x.truck_no) === '0' ? 1 : 0) - (String(y.truck_no) === '0' ? 1 : 0) || String(x.truck_no).localeCompare(String(y.truck_no), undefined, { numeric: true }))
    || x.date.localeCompare(y.date) || x.id - y.id);
  const s = (rs: any[], k: string) => rs.reduce((a, r) => a + (r[k] ?? 0), 0);
  const title = kind === 'trucks' ? 'تقرير النقلات' : kind === 'bazaars' ? 'تقرير البازارات' : kind === 'purchase' ? 'تقرير فواتير الشراء' : 'تقرير استلامات الأمانة';
  const n0 = (v: number) => String(Math.round(v || 0));
  return (
    <OverMenu>
      <Dlg width={420}>
        <div className="d-row"><L w={100}>من تاريخ</L><DateIn value={from} onChange={setFrom} w={110} /></div>
        <div className="d-row"><L w={100}>الى تاريخ</L><DateIn value={to} onChange={setTo} w={110} /></div>
        <div className="d-radios bar" style={{ border: '2px groove #fff', padding: 6 }}>
          {KINDS.map(([k, t]) => <label key={k}><input type="radio" name="sk" checked={kind === k} onChange={() => setKind(k)} />{t}</label>)}
        </div>
        <L>اسم المورد</L>
        <AcctBox id="sr-a" rows={rows} value={acct} onPick={setAcct} />
        <div className="d-row" style={{ justifyContent: 'center' }}><Btn c="maroon" onClick={print}>طبع</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn></div>
      </Dlg>
      {pw && <PasswordPrompt onClose={() => setPw(false)} onOk={() => { setPw(false); load(); }} />}
      {data && (
        <PrintPreview onClose={() => setData(null)}>
          <h1 style={{ marginTop: 30 }}>{title}</h1>
          <div className="hdr" style={{ justifyContent: 'center', gap: 80 }}><span>من تاريخ &nbsp; {showDate(from)}</span><span>الى تاريخ &nbsp; {showDate(to)}</span></div>
          <table className="qr-plain">
            <thead><tr><th>التاريخ</th><th>استلام</th><th>المورد</th><th className="n">مبيع</th><th className="n">شراء</th><th className="n">نقل وعتالة</th><th className="n">ربح/خسارة</th></tr></thead>
            <tbody>
              {groupBy(ordered, groupKey).map(([g, rs]) => (
                <Fragment key={g}>
                  <tr><td colSpan={7} style={{ fontWeight: 700, paddingTop: 14 }}>{g}</td></tr>
                  {rs.map((r) => (
                    <tr key={r.id}><td>{showDate(r.date)}</td><td>{r.id}</td><td>{r.supplier}</td><td className="n">{n0(r.sales)}</td><td className="n">{n0(r.purchase)}</td><td className="n">{n0(r.transport)}</td><td className="n">{n0(r.profit)}</td></tr>
                  ))}
                  <tr><td colSpan={3} />{['sales', 'purchase', 'transport', 'profit'].map((k) => <td key={k} className="n"><span className="box" style={{ minWidth: 90 }}>{n0(s(rs, k))}</span></td>)}</tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </PrintPreview>
      )}
    </OverMenu>
  );
}

/* ============================================================================
   مقارنة استلامات ومبيعات (38): straight to the print preview
   ============================================================================ */
export function Compare() {
  const [data, setData] = useState<any[] | null>(null);
  useEffect(() => { api.get<any[]>('/api/reports/compare-lines').then(setData); }, []);
  return (
    <OverMenu>
      {data && (
        <PrintPreview onClose={() => go('menu')}>
          {/* old printout (batch 2 photos 06 08): title, التاريخ, no row lines, a blank line between suppliers (no subtotals),
              numbers without separators, last line كلفة البضاعة المشتراة الباقية */}
          <h1 style={{ marginTop: 30 }}>مقارنة استلامات ومبيعات</h1>
          <div className="hdr" style={{ justifyContent: 'flex-end', paddingInlineEnd: 60 }}><span>التاريخ &nbsp; {showDate(todayISO())}</span></div>
          <table className="qr-plain">
            <thead><tr><th>التاريخ</th><th>رقم</th><th>اسم المورد</th><th>الصنف</th><th>التعبئة</th><th className="n">مستلم</th><th className="n">مباع</th><th className="n">الباقي</th><th className="n">سعر فردي</th></tr></thead>
            <tbody>
              {groupBy(data, (r) => r.supplier).map(([sup, rs], g) => (
                <Fragment key={sup}>
                  {g > 0 && <tr><td colSpan={9} style={{ height: 14 }} /></tr>}
                  {rs.map((r, k) => (
                    <tr key={k}><td>{showDate(r.date)}</td><td>{r.receipt_id}</td><td>{r.supplier}</td><td>{r.item_name}</td><td>{r.packaging_name ?? '='}</td>
                      <td className="n">{+Number(r.received).toFixed(3)}</td><td className="n">{+Number(r.sold).toFixed(3)}</td><td className="n">{+Number(r.remaining).toFixed(3)}</td><td className="n">{Math.round(r.value)}</td></tr>
                  ))}
                </Fragment>
              ))}
              {!data.length && <tr><td colSpan={9}>لا يوجد بواقي</td></tr>}
              <tr><td colSpan={9} style={{ height: 10 }} /></tr>
              <tr style={{ fontWeight: 700 }}><td colSpan={5} /><td colSpan={3}>كلفة البضاعة المشتراة الباقية</td><td className="n">{Math.round(sumOf(data, 'value'))}</td></tr>
            </tbody>
          </table>
        </PrintPreview>
      )}
    </OverMenu>
  );
}

/* ============================================================================
   أرصدة حسابات (2): dialog (42) → list
   ============================================================================ */
export function Balances2() {
  const { boot } = useBoot();
  const [f, setF] = useState('');
  const [t, setT] = useState('');
  const [code, setCode] = useState('');
  const [sign, setSign] = useState<'ours' | 'theirs' | 'all'>('all');
  const [data, setData] = useState<any[] | null>(null);
  const toast = useToast();
  // accountant's notes: Enter shows everything — empty من/الى حساب = all accounts; CODE = one account or a prefix (e.g. 4111 + region)
  const run = async () => {
    const c = code.trim();
    try {
      const r = await api.get<any[]>(`/api/reports/balances2?${qs({ from_code: c || f.trim(), to_code: c || t.trim(), sign })}`);
      if (!r.length) { toast('لا يوجد أرصدة', true); return; }
      setData(r);
    } catch (e) { toast((e as Error).message, true); }
  };
  const tot = (data ?? []).reduce((a, r) => a + r.balance, 0);
  return (
    <OverMenu>
      <Dlg width={380}>
        <div onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'radio') { e.preventDefault(); e.stopPropagation(); run(); } }}
          style={{ display: 'grid', gap: 4 }}>
          <div className="d-row"><L w={100}>من حساب</L><input className="d-in num" autoFocus value={f} onChange={(e) => setF(e.target.value)} placeholder="الكل" /></div>
          <div className="d-row"><L w={100}>الى حساب</L><input className="d-in num" value={t} onChange={(e) => setT(e.target.value)} placeholder="الكل" /></div>
          <div className="d-row"><L w={100}>CODE</L><input className="d-in num" style={{ width: 110 }} value={code} onChange={(e) => setCode(e.target.value)} placeholder="*" /></div>
        </div>
        <div className="d-hint" style={{ color: 'var(--d-lbl-ink)' }}>Enter = عرض — اتركها فارغة لعرض كل الحسابات</div>
        <div style={{ display: 'grid', gap: 6, padding: '6px 24px' }}>
          <Radio name="sg" checked={sign === 'ours'} onChange={() => setSign('ours')}>أرصدة لنا</Radio>
          <Radio name="sg" checked={sign === 'theirs'} onChange={() => setSign('theirs')}>أرصدة علينا</Radio>
          <Radio name="sg" checked={sign === 'all'} onChange={() => setSign('all')}>جميع الأرصدة</Radio>
        </div>
        <div className="d-row" style={{ justifyContent: 'center' }}><Btn c="maroon" onClick={run}>متابعة</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn></div>
      </Dlg>
      {data && (
        <PrintPreview onClose={() => setData(null)}>
          {/* old printout (batch 2 photos 26 27): title + التاريخ, a full line under every account, المجموع العام with boxed totals */}
          <div className="hdr" style={{ alignItems: 'baseline' }}><span /><h1 style={{ margin: 0 }}>أرصدة الحسابات {sign === 'ours' ? '— أرصدة لنا' : sign === 'theirs' ? '— أرصدة علينا' : ''}</h1><span>التاريخ &nbsp; {showDate(todayISO())}</span></div>
          <table className="qr-solid">
            <thead><tr><th>رقم الحساب</th><th>إسم الحساب</th><th className="n">الرصيد</th>
              {boot.empty_types.map((e) => <th key={e.id} className="n">{e.name}</th>)}<th className="n">مكسر</th><th>هاتف</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}><td>{r.code}</td><td>{r.name}</td><td className="n">{sp(r.balance)}</td>
                  {boot.empty_types.map((e) => { const x = (r.empties ?? []).find((y: any) => y.id === e.id); return <td key={e.id} className="n">{x && x.balance ? fmt(x.balance) : ''}</td>; })}
                  <td /><td>{r.phone}</td></tr>
              ))}
              <tr className="nb"><td /><td style={{ fontWeight: 700 }}>المجموع العام</td><td className="n"><span className="box">{sp(tot) || '0'}</span></td>
                {boot.empty_types.map((e) => { const v = data.reduce((a, r) => a + ((r.empties ?? []).find((y: any) => y.id === e.id)?.balance ?? 0), 0); return <td key={e.id} className="n"><span className="box" style={{ minWidth: 44 }}>{v ? fmt(v) : ' '}</span></td>; })}
                <td className="n"><span className="box" style={{ minWidth: 44 }}>{' '}</span></td><td /></tr>
            </tbody>
          </table>
        </PrintPreview>
      )}
    </OverMenu>
  );
}

/* ============================================================================
   ميزان المراجعة: dialog (60 62) → print (61)
   ============================================================================ */
export function Trial() {
  const { boot } = useBoot();
  const toast = useToast();
  const [from, setFrom] = useState(firstOfYear());
  const [to, setTo] = useState(todayISO());
  const [f, setF] = useState('');
  const [t, setT] = useState('');
  const [code, setCode] = useState('');
  const [cur, setCur] = useState<'USD' | 'LBP'>('LBP');
  const [zero, setZero] = useState(false);
  const [main, setMain] = useState(false);
  const [data, setData] = useState<any | null>(null);
  const run = async () => {
    try {
      const r = await api.get<any>(`/api/reports/trial2?${qs({ from, to, from_code: code || f, to_code: code || t, currency: cur, zero: zero ? 1 : '', main: main ? 1 : '' })}`);
      if (!r.groups.length) { toast(`لا يوجد حركات من ${showDate(from)} الى ${showDate(to)}${f || t || code ? ' لهذه الحسابات' : ''}`, true); return; }
      setData(r);
    } catch (e) { toast((e as Error).message, true); }
  };
  const n2 = (v: number) => (v ? fmt(v, 2) : '0.00');
  return (
    <OverMenu>
      <Dlg navy width={640}>
        <div className="d-row" style={{ justifyContent: 'center' }}><L w={80}>الفرع</L><select className="d-sel" style={{ width: 140 }}><option /><option>local</option></select></div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div style={{ display: 'grid', gap: 4, alignContent: 'start' }}>
            <div className="d-row"><L w={100}>من تاريخ</L><DateIn value={from} onChange={setFrom} w={110} /></div>
            <div className="d-row"><L w={100}>الى تاريخ</L><DateIn value={to} onChange={setTo} w={110} /></div>
            <div className="d-row"><L w={100}>من حساب</L><input className="d-in num" style={{ width: 110 }} value={f} onChange={(e) => setF(e.target.value)} /></div>
            <div className="d-row"><L w={100}>الى حساب</L><input className="d-in num" style={{ width: 110 }} value={t} onChange={(e) => setT(e.target.value)} /></div>
            <div className="d-row"><L w={100}>CODE</L><input className="d-in num" style={{ width: 110 }} value={code} onChange={(e) => setCode(e.target.value)} /></div>
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            <fieldset className="d-group"><legend>نوع العملة</legend>
              <Radio name="tc" checked={cur === 'USD'} onChange={() => setCur('USD')}>عملة أجنبية</Radio>
              <Radio name="tc" checked={cur === 'LBP'} onChange={() => setCur('LBP')}>ليرة لبنانية</Radio>
              <Radio name="tc" checked={false} onChange={() => setCur('LBP')}>عملة أجنبية/ليرة لبنانية</Radio>
            </fieldset>
            <fieldset className="d-group">
              <Radio name="tz" checked={!zero} onChange={() => setZero(false)}>بدون أرصدة صفر</Radio>
              <Radio name="tz" checked={zero} onChange={() => setZero(true)}>مع أرصدة صفر</Radio>
            </fieldset>
            <fieldset className="d-group">
              <Radio name="tm" checked={!main} onChange={() => setMain(false)}>حسابات تفصيلية</Radio>
              <Radio name="tm" checked={main} onChange={() => setMain(true)}>حسابات رئيسية</Radio>
            </fieldset>
          </div>
        </div>
        <div className="d-row" style={{ justifyContent: 'center' }}><Btn c="maroon" onClick={run}>طباعة</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn></div>
      </Dlg>
      {data && (
        <PrintPreview onClose={() => setData(null)}>
          <div className="hdr"><span>{boot.settings.shop_name}</span><span>التاريخ {showDate(todayISO())}</span></div>
          <h1><span className="box" style={{ fontSize: 20 }}>ميزان المراجعة</span></h1>
          <div className="hdr"><span>من تاريخ {showDate(from)}</span><span>الى تاريخ {showDate(to)}</span></div>
          <table>
            <thead><tr><th>رقم الحساب</th><th>اسم الحساب</th><th>العملة</th><th className="n">مجموع مدين</th><th className="n">مجموع دائن</th><th className="n">رصيد مدين</th><th className="n">رصيد دائن</th></tr></thead>
            <tbody>
              {data.groups.map((g: any) => (
                <Fragment key={g.group}>
                  {g.lines.map((r: any) => (
                    <tr key={r.code}><td>{r.code}</td><td>{r.name}</td><td>{cur === 'USD' ? '$' : 'ل.ل.'}</td><td className="n">{n2(r.debit)}</td><td className="n">{n2(r.credit)}</td><td className="n">{r.bal_debit ? n2(r.bal_debit) : ''}</td><td className="n">{r.bal_credit ? n2(r.bal_credit) : ''}</td></tr>
                  ))}
                  <tr className="sub"><td colSpan={3}>مجموع الفئة</td><td className="n">{n2(g.total.debit)}</td><td className="n">{n2(g.total.credit)}</td><td className="n">{n2(g.total.bal_debit)}</td><td className="n">{n2(g.total.bal_credit)}</td></tr>
                </Fragment>
              ))}
              <tr className="tot"><td colSpan={3}>المجموع العام</td><td className="n">{n2(data.total.debit)}</td><td className="n">{n2(data.total.credit)}</td><td className="n">{data.total.bal_debit ? n2(data.total.bal_debit) : ''}</td><td className="n">{data.total.bal_credit ? n2(data.total.bal_credit) : ''}</td></tr>
            </tbody>
          </table>
          <div className="pno">1</div>
        </PrintPreview>
      )}
    </OverMenu>
  );
}

/* ============================================================================
   مبيع / تسكير: same dialog and printout as تقرير موردين in the old program (أمانة · شراء · نقلات · بازارات)
   ============================================================================ */
export const SalesSettle = Suppliers;

/* ============================================================================
   حركة مبيع صنف معين: every sale of one item (who bought, from which receipt, qty, weight, price)
   ============================================================================ */
export function ItemMove() {
  const { boot } = useBoot();
  const toast = useToast();
  const { rows: accts } = useAccounts('party');
  const [item, setItem] = useState<number | null>(null);
  const [cust, setCust] = useState<Account | null>(null);
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(todayISO());
  const [data, setData] = useState<any[] | null>(null);
  const it = boot.items.find((i) => i.id === item);
  const run = async () => {
    if (!item) { toast('اختر الصنف (اكتب رقمه أو اضغط SHIFT)', true); return; }
    try {
      const r = await api.get<any[]>(`/api/reports/detailed-qty?${qs({ item_id: item, account_id: cust?.id, from, to })}`);
      if (!r.length) { toast(`لا يوجد مبيع لـ ${it?.name}${cust ? ` للزبون ${cust.name}` : ''} من ${showDate(from)} الى ${showDate(to)}`, true); return; }
      setData(r);
    } catch (e) { toast((e as Error).message, true); }
  };
  const sg = (r: any) => (r.type === 'return' ? -1 : 1);
  const sum = (k: string) => (data ?? []).reduce((a, r) => a + sg(r) * (r[k] ?? 0), 0);
  const nw = sum('net_weight');
  return (
    <OverMenu>
      <Dlg width={480} title="حركة مبيع صنف معين">
        <div className="d-row"><L w={100}>الصنف</L><div style={{ flex: 1 }}><ItemBox id="im-i" items={boot.items} value={item} onPick={setItem} /></div></div>
        <div className="d-hint" style={{ color: 'var(--d-lbl-ink)' }}>اكتب رقم الصنف أو اسمه (أو جزء منه) واضغط Enter — أو اضغط SHIFT للائحة</div>
        <div className="d-row"><L w={100}>اسم الزبون</L><div style={{ flex: 1 }}><AcctBox id="im-a" rows={accts} value={cust} onPick={setCust} /></div></div>
        <div className="d-hint" style={{ color: 'var(--d-lbl-ink)' }}>اترك اسم الزبون فارغاً لعرض كل الزبائن</div>
        <div className="d-row"><L w={100}>من تاريخ</L><DateIn value={from} onChange={setFrom} w={110} /></div>
        <div className="d-row"><L w={100}>الى تاريخ</L><DateIn value={to} onChange={setTo} w={110} /></div>
        <div className="d-row" style={{ justifyContent: 'center' }}><Btn c="maroon" onClick={run}>طباعة</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn></div>
      </Dlg>
      {data && (
        <PrintPreview onClose={() => setData(null)}>
          {/* old printout (batch 2 photos 13 16): rows by invoice, one block per receipt (dashed line between blocks), boxed totals under الكمية · الوزن · المجموع */}
          <h1>حركة مبيع صنف معين</h1>
          <div className="hdr"><span>الصنف: {it?.code} {it?.name}{cust ? ` — الزبون: ${cust.name}` : ''}</span><span>من تاريخ {showDate(from)} &nbsp; الى تاريخ {showDate(to)}</span></div>
          <table className="qr-plain">
            <thead><tr><th>التاريخ</th><th>رقم الفاتورة</th><th>اسم الزبون</th><th>التعبئة</th><th className="n">الكمية</th><th className="n">الوزن</th><th className="n">السعر</th><th className="n">المجموع</th><th>استلام</th><th>اسم المورد</th></tr></thead>
            <tbody>
              {groupBy([...data].sort((a, b) => a.sale_id - b.sale_id || a.date.localeCompare(b.date)), (r) => String(r.receipt_id ?? '')).map(([rid, rs], g) => (
                <Fragment key={rid}>
                  {g > 0 && <tr><td colSpan={10} style={{ borderTop: '1px dashed #000', height: 2, padding: 0 }} /></tr>}
                  {rs.map((r, k) => (
                    <tr key={k}><td>{showDate(r.date)}</td><td>{r.sale_id}</td><td>{r.customer}{r.type === 'return' ? ' (مرتجع)' : ''}</td><td>{r.packaging_name ?? '='}</td>
                      <td className="n">{sg(r) * r.qty}</td><td className="n">{fmt(sg(r) * r.net_weight)}</td><td className="n">{Math.round(r.price)}</td><td className="n">{Math.round(sg(r) * r.total)}</td>
                      <td>{r.receipt_id ?? ''}</td><td>{r.supplier ?? ''}</td></tr>
                  ))}
                </Fragment>
              ))}
              <tr><td colSpan={4} /><td className="n"><span className="box" style={{ minWidth: 50 }}>{String(+sum('qty').toFixed(2))}</span></td><td className="n"><span className="box" style={{ minWidth: 70 }}>{String(+nw.toFixed(3))}</span></td>
                <td /><td className="n"><span className="box">{Math.round(sum('total'))}</span></td><td colSpan={2} /></tr>
            </tbody>
          </table>
        </PrintPreview>
      )}
    </OverMenu>
  );
}
