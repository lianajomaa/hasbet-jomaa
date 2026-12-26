import { useCallback, useEffect, useState } from 'react';
import { api, can, fmt, showDate, todayISO } from '../lib';
import { Confirm, DateInput, go, Money, MoneyInput, Pair, useAuth, useBoot, useToast, Win } from '../ui';

/** استعراض الاستلامات — list with status, opens a receipt or its settlement */
export function ReceiptsList() {
  const [status, setStatus] = useState('open');
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get(`/api/receipts${status ? `?status=${status}` : ''}`).then(setRows); }, [status]);
  return (
    <Win title="استعراض الاستلامات / تسكير">
      <div className="filters">
        <Pair label="الحالة">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">مفتوحة (لم تُسكّر)</option><option value="closed">مسكّرة</option><option value="">الكل</option>
          </select>
        </Pair>
        <button className="bv green" onClick={() => go('receipt')}>استلام جديد</button>
        <button className="bv" onClick={() => go('auto-settle')}>تسكير تلقائي</button>
        <button className="bv" onClick={() => go('compare')}>مقارنة مبيع واستلامات</button>
      </div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>رقم</th><th>التاريخ</th><th>المورد</th><th>النوع</th><th>الأصناف</th><th>رقم النقلة</th><th>الحالة</th><th>صافي المورد</th><th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="t" colSpan={9}>لا يوجد استلامات.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="calc">{r.id}</td><td className="calc">{showDate(r.date)}</td><td className="t">{r.supplier_name}</td>
                <td className="t">{r.type === 'consignment' ? 'أمانة' : 'شراء'}</td><td className="calc">{r.line_count}</td><td className="calc">{r.truck_no}</td>
                <td className="t"><span className={'status ' + r.status}>{r.status === 'open' ? 'مفتوح' : 'مسكّر'}</span></td>
                <Money v={r.settled_net ?? r.net} />
                <td className="t" style={{ whiteSpace: 'nowrap' }}>
                  <button className="bv" onClick={() => go('receipt', r.id)}>فتح</button>{' '}
                  <button className="bv green" onClick={() => go('settle', r.id)}>{r.status === 'open' ? 'تسكير' : 'كشف'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Win>
  );
}

/** تسكير استلام: sales of the lot minus commission and deductions = farmer's net */
export default function Settlement({ id }: { id?: string }) {
  const { boot } = useBoot();
  const { user } = useAuth();
  const toast = useToast();
  const [p, setP] = useState<any>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [port, setPort] = useState<number | null>(null);
  const [date, setDate] = useState(todayISO());
  const [ask, setAsk] = useState<'' | 'settle' | 'open'>('');

  const load = useCallback(async () => {
    if (!id) return;
    const q = new URLSearchParams();
    if (rate !== null) q.set('commission_rate', String(rate));
    if (port !== null) q.set('porterage', String(port));
    try { setP(await api.get(`/api/receipts/${id}/settlement?${q}`)); } catch (e) { toast((e as Error).message, true); }
  }, [id, rate, port, toast]);
  useEffect(() => { load(); }, [load]);

  if (!id) return <ReceiptsList />;
  if (!p) return <div className="loading">...</div>;
  const closed = p.status === 'closed';

  const doSettle = async () => {
    setAsk('');
    try { await api.post(`/api/receipts/${id}/settle`, { date, commission_rate: p.commission_rate, porterage: p.porterage }); toast(`تم تسكير الاستلام ${id}`); load(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const doOpen = async () => {
    setAsk('');
    try { await api.post(`/api/receipts/${id}/unsettle`); toast(`تم فتح الاستلام ${id}`); setRate(null); setPort(null); load(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const unsold = p.lines.some((l: any) => l.remaining > 0);

  return (
    <>
      <Win title={`تسكير استلام رقم ${id} — ${p.supplier_name}`} onClose={() => go('receipts')}>
        <div className="cards">
          <div className="card"><div className="k">الحالة</div><div className="v" style={{ textAlign: 'start' }}><span className={'status ' + p.status}>{closed ? 'مسكّر' : 'مفتوح'}</span></div></div>
          <div className="card"><div className="k">نوع الاستلام</div><div className="v" style={{ textAlign: 'start' }}>{p.type === 'consignment' ? 'أمانة' : 'شراء'}</div></div>
          <div className="card"><div className="k">مجموع المبيع</div><div className="v">{fmt(p.sales)}</div></div>
          <div className="card"><div className="k">صافي المورد</div><div className="v">{fmt(p.net)}</div></div>
        </div>
        <div className="scroll">
          <table className="grid">
            <thead><tr><th>رقم</th><th>الصنف</th><th>الكمية المستلمة</th><th>المباع</th><th>الباقي</th><th>الوزن المباع</th><th>معدل السعر</th><th>مبلغ المبيع</th></tr></thead>
            <tbody>
              {p.lines.map((l: any) => (
                <tr key={l.id} className={l.remaining > 0 ? 'bad' : ''}>
                  <td className="calc">{l.line_no}</td><td className="t">{l.item_name}</td><td className="calc">{fmt(l.qty)}</td><td className="calc">{fmt(l.sold_qty)}</td>
                  <td className="calc">{fmt(l.remaining)}</td><td className="calc">{l.sold_weight ? fmt(l.sold_weight) : ''}</td><Money v={l.avg_price} /><Money v={l.sales} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {unsold && !closed && <p className="note" style={{ color: 'var(--bad)', fontWeight: 700 }}>في كميات باقية لم تُبع (بالأحمر). إذا سكّرت الآن لن تقدر تبيع منها بعد التسكير.</p>}
        {p.type === 'consignment' ? (
          <div className="lower" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }}>
            <div className="box totals">
              <div className="lbl">نسبة الكمسيون %</div><MoneyInput value={p.commission_rate} readOnly={closed} className="white" onChange={setRate} />
              <div className="lbl">نقل وعتالة</div><MoneyInput value={p.porterage} readOnly={closed} className="white" onChange={setPort} />
              <div className="lbl">تاريخ التسكير</div><DateInput value={date} onChange={setDate} />
            </div>
            <div className="box totals">
              <div className="lbl">مجموع المبيع</div><MoneyInput readOnly value={p.sales} />
              <div className="lbl">الكمسيون</div><MoneyInput readOnly value={-p.commission} />
              <div className="lbl">نقل وعتالة</div><MoneyInput readOnly value={-p.porterage} />
              <div className="lbl">ثمن بلاستيك</div><MoneyInput readOnly value={-p.plastic} />
              <div className="lbl">صافي المورد</div><div className="net"><MoneyInput readOnly value={p.net} /></div>
              <div className="lbl">دُفع سابقاً</div><MoneyInput readOnly value={p.payment} />
            </div>
          </div>
        ) : (
          <p className="note">استلام شراء: المبلغ مسجّل على حساب المورد عند الحفظ. التسكير هنا يقفل الكميات فقط.</p>
        )}
        <div className="bar">
          {!closed && can(user, 'accountant') && <button className="bv green" onClick={() => setAsk('settle')}>تسكير</button>}
          {closed && can(user, 'admin') && <button className="bv maroon" onClick={() => setAsk('open')}>فتح التسكير</button>}
          <button className="bv" onClick={() => go('receipt-sales', id)}>فواتير المبيع</button>
          <button className="bv" onClick={() => window.print()}>طباعة كشف المزارع</button>
          <button className="bv" onClick={() => go('receipt', id)}>فتح الاستلام</button>
          <button className="bv" onClick={() => go('statement', p.supplier_id)}>كشف حساب المورد</button>
          <span className="grow" />
          <button className="bv maroon" onClick={() => go('receipts')}>خروج</button>
        </div>
      </Win>
      {ask === 'settle' && <Confirm text={`تسكير الاستلام ${id}؟ سيُسجَّل ${fmt(p.net)} ل.ل. لحساب ${p.supplier_name}.`} onYes={doSettle} onNo={() => setAsk('')} />}
      {ask === 'open' && <Confirm text={`فتح تسكير الاستلام ${id}؟ سيُلغى قيد التسكير.`} onYes={doOpen} onNo={() => setAsk('')} />}
      <div className="print-only doc">
        <h1>{boot.settings.shop_name}</h1>
        <div>كشف تسكير استلام رقم {id}</div>
        <div className="meta"><div>المورد: {p.supplier_name}</div><div>تاريخ الاستلام: {showDate(p.date)}</div></div>
        <table>
          <thead><tr><th>الصنف</th><th>الكمية</th><th>المباع</th><th>الوزن</th><th>معدل السعر</th><th>المبلغ</th></tr></thead>
          <tbody>{p.lines.map((l: any) => <tr key={l.id}><td>{l.item_name}</td><td className="n">{fmt(l.qty)}</td><td className="n">{fmt(l.sold_qty)}</td><td className="n">{l.sold_weight ? fmt(l.sold_weight) : ''}</td><td className="n">{fmt(l.avg_price)}</td><td className="n">{fmt(l.sales)}</td></tr>)}</tbody>
        </table>
        <table className="tot"><tbody>
          <tr><td>مجموع المبيع</td><td className="n">{fmt(p.sales)}</td></tr>
          <tr><td>الكمسيون {p.commission_rate}%</td><td className="n">{fmt(p.commission)}</td></tr>
          <tr><td>نقل وعتالة</td><td className="n">{fmt(p.porterage)}</td></tr>
          {p.plastic ? <tr><td>ثمن بلاستيك</td><td className="n">{fmt(p.plastic)}</td></tr> : null}
          <tr><td><b>الصافي للمورد</b></td><td className="n"><b>{fmt(p.net)} ل.ل.</b></td></tr>
        </tbody></table>
      </div>
    </>
  );
}
