import { useEffect, useState } from 'react';
import { api, fmt, showDate, todayISO, type Account } from '../lib';
import { AccountPicker, Confirm, DateInput, go, Money, Pair, useBoot, useToast, Win } from '../ui';

const monthStart = () => todayISO().slice(0, 8) + '01';

function Range({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (s: string) => void; setTo: (s: string) => void }) {
  return (
    <>
      <Pair label="من تاريخ"><DateInput value={from} onChange={setFrom} /></Pair>
      <Pair label="إلى تاريخ"><DateInput value={to} onChange={setTo} /></Pair>
    </>
  );
}
const qs = (o: Record<string, string | number | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');

/* ================= الأرباح والخسائر + الميزانية ================= */
export function PnL() {
  const { boot } = useBoot();
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayISO());
  const [p, setP] = useState<any>(null);
  const [bs, setBs] = useState<any>(null);
  useEffect(() => {
    api.get(`/api/reports/pnl?${qs({ from, to })}`).then(setP);
    api.get(`/api/reports/balance-sheet?${qs({ to })}`).then(setBs);
  }, [from, to]);
  if (!p || !bs) return <div className="loading">...</div>;
  const Table = ({ rows, title, total }: { rows: any[]; title: string; total: number }) => (
    <div className="box">
      <h3>{title}</h3>
      <table className="grid"><tbody>
        {rows.map((r) => <tr key={r.id} className="click" onClick={() => go('statement', r.id)}><td className="t">{r.code} – {r.name}</td><Money v={r.amount} /></tr>)}
        {rows.length === 0 && <tr><td className="t" colSpan={2}>—</td></tr>}
      </tbody><tfoot><tr><td>المجموع</td><td className="money">{fmt(total)}</td></tr></tfoot></table>
    </div>
  );
  return (
    <>
      <Win title="الأرباح والخسائر">
        <div className="filters"><Range from={from} to={to} setFrom={setFrom} setTo={setTo} /><button className="bv" onClick={() => window.print()}>طباعة</button></div>
        <div className="cards">
          <div className="card"><div className="k">الإيرادات</div><div className="v">{fmt(p.total_income)}</div></div>
          <div className="card"><div className="k">المصاريف</div><div className="v">{fmt(p.total_expense)}</div></div>
          <div className="card"><div className="k">صافي الربح</div><div className={'v' + (p.profit < 0 ? ' neg' : '')}>{fmt(p.profit)}</div></div>
        </div>
        <div className="lower" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }}>
          <Table rows={p.income} title="الإيرادات (كمسيون، عتالة، مبيعات، فراغة…)" total={p.total_income} />
          <Table rows={p.expense} title="المصاريف (مشتريات، إيجار، أجور…)" total={p.total_expense} />
        </div>
        <div className="box" style={{ marginTop: 10 }}>
          <h3>الميزانية لغاية {showDate(to)}</h3>
          <table className="grid"><tbody>
            <tr><td className="t">الصندوق</td><Money v={bs.cash} /><td className="t">ديون للموردين</td><Money v={bs.suppliers_payable} /></tr>
            <tr><td className="t">ديون على الزبائن</td><Money v={bs.customers_receivable} /><td className="t">خصوم أخرى (أمانات، رهن، عمال)</td><Money v={bs.other_liabilities} /></tr>
            <tr><td className="t">أصول أخرى</td><Money v={bs.other_assets} /><td className="t">رأس المال والأرصدة الافتتاحية</td><Money v={bs.equity} /></tr>
            <tr><td /><td /><td className="t">الأرباح المتراكمة</td><Money v={bs.profit} /></tr>
          </tbody><tfoot><tr><td>مجموع الأصول</td><td className="money">{fmt(bs.total_assets)}</td><td>مجموع الخصوم وحقوق الملكية</td><td className="money">{fmt(bs.total_liabilities_equity)}</td></tr></tfoot></table>
        </div>
      </Win>
      <div className="print-only doc">
        <h1>{boot.settings.shop_name}</h1>
        <div>الأرباح والخسائر من {showDate(from)} إلى {showDate(to)}</div>
        <table><tbody>
          {p.income.map((r: any) => <tr key={r.id}><td>{r.name}</td><td className="n">{fmt(r.amount)}</td></tr>)}
          <tr><td><b>مجموع الإيرادات</b></td><td className="n"><b>{fmt(p.total_income)}</b></td></tr>
          {p.expense.map((r: any) => <tr key={r.id}><td>{r.name}</td><td className="n">{fmt(r.amount)}</td></tr>)}
          <tr><td><b>مجموع المصاريف</b></td><td className="n"><b>{fmt(p.total_expense)}</b></td></tr>
          <tr><td><b>صافي الربح</b></td><td className="n"><b>{fmt(p.profit)}</b></td></tr>
        </tbody></table>
      </div>
    </>
  );
}

/* ================= حركة مبيع صنف معين ================= */
export function ItemMovement() {
  const { boot } = useBoot();
  const [item, setItem] = useState<number | ''>('');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayISO());
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { if (item) api.get(`/api/reports/item-movement?${qs({ item_id: item, from, to })}`).then(setRows); else setRows([]); }, [item, from, to]);
  const tin = rows.filter((r) => r.dir === 'in').reduce((a, r) => a + r.qty, 0);
  const tout = rows.filter((r) => r.dir === 'out').reduce((a, r) => a + r.qty, 0);
  const sales = rows.filter((r) => r.dir === 'out').reduce((a, r) => a + r.total, 0);
  return (
    <Win title="حركة مبيع صنف معين">
      <div className="filters">
        <Pair label="الصنف"><select value={item} onChange={(e) => setItem(e.target.value ? +e.target.value : '')}><option value="">اختر…</option>{boot.items.map((i) => <option key={i.id} value={i.id}>{i.id} – {i.name}</option>)}</select></Pair>
        <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
      </div>
      {item !== '' && (
        <div className="cards">
          <div className="card"><div className="k">الوارد</div><div className="v">{fmt(tin)}</div></div>
          <div className="card"><div className="k">المباع</div><div className="v">{fmt(tout)}</div></div>
          <div className="card"><div className="k">مبلغ المبيع</div><div className="v">{fmt(sales)}</div></div>
          <div className="card"><div className="k">معدل السعر</div><div className="v">{tout ? fmt(Math.round(sales / tout)) : 0}</div></div>
        </div>
      )}
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>التاريخ</th><th>المستند</th><th>الجهة</th><th>وارد</th><th>صادر</th><th>الوزن</th><th>السعر</th><th>المبلغ</th><th>الرصيد</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i} className="click" onClick={() => go(r.doc_type === 'استلام' ? 'receipt' : 'sale', r.doc)}>
              <td className="calc">{showDate(r.date)}</td><td className="t">{r.doc_type} {r.doc}</td><td className="t">{r.party}</td>
              <td className="calc">{r.dir === 'in' ? fmt(r.qty) : ''}</td><td className="calc">{r.dir === 'out' ? fmt(r.qty) : ''}</td>
              <td className="calc">{r.weight ? fmt(r.weight) : ''}</td><Money v={r.price} /><Money v={r.total} /><td className="calc">{fmt(r.balance)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Win>
  );
}

/* ================= مسحوبات زبون/كميات + كشف تفصيلي/زبون/كميات ================= */
export function CustomerQty({ id }: { id?: string }) {
  const [acct, setAcct] = useState<Account | null>(null);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayISO());
  const [rows, setRows] = useState<any[]>([]);
  const [lines, setLines] = useState<any[]>([]);
  useEffect(() => { if (id) api.get(`/api/accounts/${id}`).then(setAcct).catch(() => {}); }, [id]);
  useEffect(() => {
    api.get(`/api/reports/customer-qty?${qs({ account_id: acct?.id, from, to })}`).then(setRows);
    if (acct) api.get(`/api/reports/sale-lines?${qs({ customer_id: acct.id, from, to })}`).then(setLines); else setLines([]);
  }, [acct, from, to]);
  return (
    <Win title="مسحوبات زبون / كميات">
      <div className="filters">
        <Pair label="الزبون"><AccountPicker kind="customer" id="cq" value={acct} onPick={setAcct} placeholder="كل الزبائن" /></Pair>
        <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <button className="bv" onClick={() => window.print()}>طباعة</button>
      </div>
      <div className="scroll">
        <table className="grid">
          <thead><tr><th>الصنف</th><th>الكمية</th><th>الوزن</th><th>المبلغ</th><th>عدد الفواتير</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td className="t">{r.name}</td><td className="calc">{fmt(r.qty)}</td><td className="calc">{r.weight ? fmt(r.weight) : ''}</td><Money v={r.total} /><td className="calc">{r.invoices}</td></tr>)}</tbody>
          <tfoot><tr><td>المجموع</td><td className="money">{fmt(rows.reduce((a, r) => a + r.qty, 0))}</td><td /><td className="money">{fmt(rows.reduce((a, r) => a + r.total, 0))}</td><td /></tr></tfoot>
        </table>
      </div>
      {acct && (
        <>
          <h3 style={{ color: 'var(--blue)' }}>التفصيل حسب الفاتورة</h3>
          <div className="scroll tall">
            <table className="grid">
              <thead><tr><th>الفاتورة</th><th>التاريخ</th><th>الصنف</th><th>التعبئة</th><th>الكمية</th><th>الصافي</th><th>السعر</th><th>الإجمالي</th></tr></thead>
              <tbody>{lines.map((l) => (
                <tr key={l.id} className="click" onClick={() => go('sale', l.sale_id)}>
                  <td className="calc">{l.sale_id}{l.type === 'return' ? ' (مرتجع)' : ''}</td><td className="calc">{showDate(l.date)}</td><td className="t">{l.item_name}</td><td className="t">{l.packaging_name}</td>
                  <td className="calc">{fmt(l.qty)}</td><td className="calc">{l.net_weight ? fmt(l.net_weight) : ''}</td><Money v={l.price} /><Money v={l.total} />
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
    </Win>
  );
}

/* ================= مسحوبات من مورد/كميات ================= */
export function SupplierQty() {
  const [acct, setAcct] = useState<Account | null>(null);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayISO());
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get(`/api/reports/supplier-qty?${qs({ account_id: acct?.id, from, to })}`).then(setRows); }, [acct, from, to]);
  return (
    <Win title="مسحوبات من مورد / كميات">
      <div className="filters">
        <Pair label="المورد"><AccountPicker kind="supplier" id="sq" value={acct} onPick={setAcct} placeholder="كل الموردين" /></Pair>
        <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
      </div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>الصنف</th><th>المستلم</th><th>المباع</th><th>الباقي</th><th>مبلغ المبيع</th><th>عدد الاستلامات</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td className="t">{r.name}</td><td className="calc">{fmt(r.received)}</td><td className="calc">{fmt(r.sold)}</td><td className="calc">{fmt(r.received - r.sold)}</td><Money v={r.sales} /><td className="calc">{r.receipts}</td></tr>)}</tbody>
          <tfoot><tr><td>المجموع</td><td className="money">{fmt(rows.reduce((a, r) => a + r.received, 0))}</td><td className="money">{fmt(rows.reduce((a, r) => a + r.sold, 0))}</td><td /><td className="money">{fmt(rows.reduce((a, r) => a + r.sales, 0))}</td><td /></tr></tfoot>
        </table>
      </div>
    </Win>
  );
}

/* ================= مقارنة مبيع واستلامات ================= */
export function Compare() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayISO());
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get(`/api/reports/compare?${qs({ from, to, status })}`).then(setRows); }, [from, to, status]);
  return (
    <Win title="مقارنة مبيع واستلامات">
      <div className="filters">
        <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <Pair label="الحالة"><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">الكل</option><option value="open">مفتوح</option><option value="closed">مسكّر</option></select></Pair>
      </div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>الاستلام</th><th>التاريخ</th><th>المورد</th><th>النوع</th><th>المستلم</th><th>المباع</th><th>الباقي</th><th>%</th><th>مبلغ المبيع</th><th>الحالة</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className={'click' + (r.received - r.sold > 0 && r.status === 'closed' ? ' bad' : '')} onClick={() => go('receipt-sales', r.id)}>
              <td className="calc">{r.id}</td><td className="calc">{showDate(r.date)}</td><td className="t">{r.supplier}</td><td className="t">{r.type === 'consignment' ? 'أمانة' : 'شراء'}</td>
              <td className="calc">{fmt(r.received)}</td><td className="calc">{fmt(r.sold)}</td><td className="calc">{fmt(r.received - r.sold)}</td>
              <td className="calc">{r.received ? Math.round((r.sold / r.received) * 100) : 0}%</td><Money v={r.sales} />
              <td className="t"><span className={'status ' + r.status}>{r.status === 'open' ? 'مفتوح' : 'مسكّر'}</span></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="note">اضغط على استلام لعرض فواتير المبيع منه.</p>
    </Win>
  );
}

/* ================= عرض مبيعات استلام ================= */
export function ReceiptSales({ id }: { id?: string }) {
  const [no, setNo] = useState(id ?? '');
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { if (id) api.get(`/api/receipts/${id}/sales`).then(setRows).catch(() => setRows([])); }, [id]);
  return (
    <Win title={`عرض مبيعات استلام${id ? ' رقم ' + id : ''}`}>
      <div className="filters">
        <Pair label="رقم الاستلام"><input className="num white" value={no} onChange={(e) => setNo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go('receipt-sales', no)} /></Pair>
        <button className="bv" onClick={() => go('receipt-sales', no)}>عرض</button>
        {id && <button className="bv green" onClick={() => go('settle', id)}>تسكير / كشف المزارع</button>}
      </div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>الفاتورة</th><th>التاريخ</th><th>الزبون</th><th>سطر</th><th>الصنف</th><th>الكمية</th><th>الصافي</th><th>السعر</th><th>المبلغ</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="t" colSpan={9}>لا يوجد مبيع من هذا الاستلام.</td></tr>}
            {rows.map((r, i) => (
              <tr key={i} className="click" onClick={() => go('sale', r.sale_id)}>
                <td className="calc">{r.sale_id}{r.type === 'return' ? ' (مرتجع)' : ''}</td><td className="calc">{showDate(r.date)}</td><td className="t">{r.customer}</td><td className="calc">{r.line_no}</td>
                <td className="t">{r.item_name}</td><td className="calc">{fmt(r.qty)}</td><td className="calc">{r.net_weight ? fmt(r.net_weight) : ''}</td><Money v={r.price} /><Money v={r.total} />
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={5}>المجموع</td><td className="money">{fmt(rows.reduce((a, r) => a + (r.type === 'sale' ? r.qty : -r.qty), 0))}</td><td colSpan={2} /><td className="money">{fmt(rows.reduce((a, r) => a + (r.type === 'sale' ? r.total : -r.total), 0))}</td></tr></tfoot>
        </table>
      </div>
    </Win>
  );
}

/* ================= تسكير استلامات تلقائي ================= */
export function AutoSettle() {
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [date, setDate] = useState(todayISO());
  const [ask, setAsk] = useState(false);
  const load = () => api.get('/api/receipts/auto-settle/preview').then(setRows);
  useEffect(() => { load(); }, []);
  const run = async () => {
    setAsk(false);
    try {
      const r = await api.post('/api/receipts/auto-settle', { date, ids: rows.map((x) => x.receipt_id) });
      toast(`تم تسكير ${r.done.length} استلام${r.failed.length ? ` · تعذّر ${r.failed.length}` : ''}`); load();
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="تسكير استلامات تلقائي">
      <p className="note" style={{ fontSize: 13 }}>هذه استلامات الأمانة المفتوحة التي بيعت كل كمياتها. التسكير يحسب الكمسيون ويسجّل صافي كل مزارع على حسابه.</p>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>الاستلام</th><th>التاريخ</th><th>المورد</th><th>المبيع</th><th>الكمسيون</th><th>العتالة</th><th>الصافي</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="t" colSpan={7}>لا يوجد استلامات مكتملة البيع.</td></tr>}
            {rows.map((r) => (
              <tr key={r.receipt_id} className="click" onClick={() => go('settle', r.receipt_id)}>
                <td className="calc">{r.receipt_id}</td><td className="calc">{showDate(r.date)}</td><td className="t">{r.supplier_name}</td>
                <Money v={r.sales} /><Money v={r.commission} /><Money v={r.porterage} /><Money v={r.net} />
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3}>المجموع</td><td className="money">{fmt(rows.reduce((a, r) => a + r.sales, 0))}</td><td className="money">{fmt(rows.reduce((a, r) => a + r.commission, 0))}</td><td className="money">{fmt(rows.reduce((a, r) => a + r.porterage, 0))}</td><td className="money">{fmt(rows.reduce((a, r) => a + r.net, 0))}</td></tr></tfoot>
        </table>
      </div>
      <div className="bar">
        <Pair label="تاريخ التسكير"><DateInput value={date} onChange={setDate} /></Pair>
        <button className="bv green" disabled={!rows.length} onClick={() => setAsk(true)}>تسكير الكل ({rows.length})</button>
      </div>
      {ask && <Confirm text={`تسكير ${rows.length} استلام؟`} onYes={run} onNo={() => setAsk(false)} />}
    </Win>
  );
}

/* ================= تصفية و طبع بازار ================= */
export function Bazaar() {
  const { boot } = useBoot();
  const toast = useToast();
  const [bid, setBid] = useState<number | ''>(boot.bazaars[0]?.id ?? '');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayISO());
  const [d, setD] = useState<any>(null);
  const [ask, setAsk] = useState(false);
  const load = () => { if (bid) api.get(`/api/reports/bazaar?${qs({ bazaar_id: bid, from, to })}`).then(setD); else setD(null); };
  useEffect(load, [bid, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const openCount = d?.rows.filter((r: any) => r.status === 'open').length ?? 0;
  const settleAll = async () => {
    setAsk(false);
    try { const r = await api.post(`/api/bazaars/${bid}/settle`, { date: to, from, to }); toast(`تم تسكير ${r.done.length} استلام`); load(); } catch (e) { toast((e as Error).message, true); }
  };
  const name = boot.bazaars.find((b) => b.id === bid)?.name ?? '';
  return (
    <>
      <Win title="تصفية و طبع بازار">
        <div className="filters">
          <Pair label="البازار"><select value={bid} onChange={(e) => setBid(e.target.value ? +e.target.value : '')}><option value="">اختر…</option>{boot.bazaars.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Pair>
          <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <button className="bv" onClick={() => window.print()}>طباعة</button>
          {openCount > 0 && <button className="bv green" onClick={() => setAsk(true)}>تسكير المفتوح ({openCount})</button>}
        </div>
        {!boot.bazaars.length && <p className="note">لا يوجد بازارات. أضفها من «إدخال أسماء البازارات»، ثم اختر البازار في شاشة الاستلام.</p>}
        {d && (
          <>
            <div className="cards">
              {(['sales', 'commission', 'porterage', 'net'] as const).map((k) => (
                <div className="card" key={k}><div className="k">{{ sales: 'مجموع المبيع', commission: 'الكمسيون', porterage: 'العتالة', net: 'صافي الموردين' }[k]}</div><div className="v">{fmt(d.totals[k])}</div></div>
              ))}
            </div>
            <div className="scroll tall">
              <table className="grid">
                <thead><tr><th>الاستلام</th><th>التاريخ</th><th>المورد</th><th>الحالة</th><th>المبيع</th><th>الكمسيون</th><th>العتالة</th><th>البلاستيك</th><th>الصافي</th></tr></thead>
                <tbody>{d.rows.map((r: any) => (
                  <tr key={r.receipt_id} className="click" onClick={() => go('settle', r.receipt_id)}>
                    <td className="calc">{r.receipt_id}</td><td className="calc">{showDate(r.date)}</td><td className="t">{r.supplier_name}</td>
                    <td className="t"><span className={'status ' + r.status}>{r.status === 'open' ? 'مفتوح' : 'مسكّر'}</span></td>
                    <Money v={r.sales} /><Money v={r.commission} /><Money v={r.porterage} /><Money v={r.plastic} /><Money v={r.net} />
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
      </Win>
      {ask && <Confirm text={`تسكير ${openCount} استلام مفتوح في ${name}؟`} onYes={settleAll} onNo={() => setAsk(false)} />}
      {d && (
        <div className="print-only doc">
          <h1>{boot.settings.shop_name}</h1>
          <div>تصفية بازار: {name} — من {showDate(from)} إلى {showDate(to)}</div>
          <table>
            <thead><tr><th>الاستلام</th><th>المورد</th><th>المبيع</th><th>الكمسيون</th><th>العتالة</th><th>الصافي</th></tr></thead>
            <tbody>{d.rows.map((r: any) => <tr key={r.receipt_id}><td>{r.receipt_id}</td><td>{r.supplier_name}</td><td className="n">{fmt(r.sales)}</td><td className="n">{fmt(r.commission)}</td><td className="n">{fmt(r.porterage)}</td><td className="n">{fmt(r.net)}</td></tr>)}</tbody>
          </table>
          <div className="foot">المجموع: {fmt(d.totals.sales)} · الكمسيون: {fmt(d.totals.commission)} · الصافي: {fmt(d.totals.net)}</div>
        </div>
      )}
    </>
  );
}

/* ================= كشف فراغة / زبائن ================= */
export function EmptiesStatement({ id }: { id?: string }) {
  const [acct, setAcct] = useState<Account | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { if (id) api.get(`/api/accounts/${id}`).then(setAcct).catch(() => {}); }, [id]);
  useEffect(() => { if (acct) api.get(`/api/empties/moves?account_id=${acct.id}`).then(setRows); else setRows([]); }, [acct]);
  const bal: Record<string, number> = {};
  return (
    <Win title="كشف فراغة">
      <div className="filters">
        <Pair label="الحساب"><AccountPicker kind="all" id="es" value={acct} onPick={setAcct} /></Pair>
        <button className="bv" onClick={() => go('empties-move')}>حركة يدوية</button>
        <button className="bv" onClick={() => go('empties')}>كل الأرصدة</button>
      </div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>التاريخ</th><th>المستند</th><th>النوع</th><th>تسليم</th><th>استلام</th><th>كسر</th><th>الرصيد</th><th>ملاحظة</th></tr></thead>
          <tbody>
            {acct && rows.length === 0 && <tr><td className="t" colSpan={8}>لا يوجد حركات فراغة.</td></tr>}
            {rows.map((m) => {
              bal[m.type_name] = (bal[m.type_name] ?? 0) + m.given - m.returned - m.broken;
              const route = m.source === 'sale' ? 'sale' : m.source === 'receipt' ? 'receipt' : '';
              return (
                <tr key={m.id} className={route ? 'click' : ''} onClick={() => route && go(route, m.source_id)}>
                  <td className="calc">{showDate(m.date)}</td><td className="t">{m.source === 'sale' ? `فاتورة ${m.source_id}` : m.source === 'receipt' ? `استلام ${m.source_id}` : 'يدوي'}</td>
                  <td className="t">{m.type_name}</td><td className="calc">{m.given || ''}</td><td className="calc">{m.returned || ''}</td><td className="calc">{m.broken || ''}</td>
                  <td className="calc">{bal[m.type_name]}</td><td className="t">{m.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Win>
  );
}
