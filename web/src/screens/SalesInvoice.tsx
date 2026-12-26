import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, can, enterNav, fmt, num, roundTo, showDate, todayISO, type Account, type Lot } from '../lib';
import { AccountPicker, Confirm, DateInput, go, MoneyInput, Pair, useAuth, useBoot, useToast, Win } from '../ui';

type Line = { key: number; item_id: string; packaging_id: number; receipt_line_id: number | ''; qty: string; gross: string; price: string; empties: string; reason: string };
type Emp = { empty_type_id: number; name: string; given: number; returned: number; broken: number; price: number; manual?: boolean };

let K = 1;
const blankLine = (pack = 1): Line => ({ key: K++, item_id: '', packaging_id: pack, receipt_line_id: '', qty: '', gross: '', price: '', empties: '', reason: '' });

export default function SalesInvoice({ id, startType = 'sale' }: { id?: string; startType?: 'sale' | 'return' }) {
  const { boot } = useBoot();
  const { user } = useAuth();
  const toast = useToast();
  const st = boot.settings;
  const [prices, setPrices] = useState<Map<number, number>>(new Map());
  const itemName = useMemo(() => new Map(boot.items.map((i) => [i.id, i.name])), [boot.items]);
  const itemByName = useMemo(() => new Map(boot.items.map((i) => [i.name, i.id])), [boot.items]);
  const pack = useMemo(() => new Map(boot.packaging.map((p) => [p.id, p])), [boot.packaging]);

  const [editId, setEditId] = useState<number | null>(null);
  const [no, setNo] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [type, setType] = useState<'sale' | 'return'>(startType);
  const [currency, setCurrency] = useState<'LBP' | 'USD'>('LBP');
  const [rate, setRate] = useState(st.usd_rate);
  const [cust, setCust] = useState<Account | null>(null);
  const [custBal, setCustBal] = useState(0);
  const [custEmp, setCustEmp] = useState(0);
  const [savedEffect, setSavedEffect] = useState({ money: 0, empties: 0 }); // this invoice's own effect when editing
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [emp, setEmp] = useState<Emp[]>([]);
  const [porterage, setPorterage] = useState(0);
  const [portManual, setPortManual] = useState(false);
  const [deposit, setDeposit] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [payment, setPayment] = useState(0);
  const [note, setNote] = useState('');
  const [lots, setLots] = useState<Lot[]>([]);
  const [today, setToday] = useState<any[] | null>(null);
  const [printData, setPrintData] = useState<any>(null);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  const blankEmp = useCallback(
    () => boot.empty_types.map((e) => ({ empty_type_id: e.id, name: e.name, given: 0, returned: 0, broken: 0, price: e.price })),
    [boot.empty_types],
  );

  const reset = useCallback(async (t: 'sale' | 'return' = startType) => {
    setEditId(null);
    setNo((await api.get<{ no: number }>('/api/sales/next-no')).no);
    setDate(todayISO()); setType(t); setCurrency('LBP'); setRate(st.usd_rate);
    setCust(null); setCustBal(0); setCustEmp(0); setSavedEffect({ money: 0, empties: 0 });
    setLines([blankLine()]); setEmp(blankEmp()); setPorterage(0); setPortManual(false);
    setDeposit(0); setDiscount(0); setPayment(0); setNote('');
    setLots(await api.get<Lot[]>('/api/lots'));
    setTimeout(() => document.getElementById('s-cust')?.focus(), 50);
  }, [blankEmp, st.usd_rate, startType]);

  const load = useCallback(async (sid: number) => {
    try {
      const s = await api.get<any>(`/api/sales/${sid}`);
      setEditId(s.id); setNo(s.id); setDate(s.date); setType(s.type); setCurrency(s.currency); setRate(s.rate);
      const a = await api.get<any>(`/api/accounts/${s.customer_id}`);
      setCust(a);
      const sign = s.type === 'sale' ? 1 : -1;
      const empEffect = s.empties.reduce((x: number, e: any) => x + e.given - e.returned - e.broken, 0);
      setSavedEffect({ money: (s.net - s.payment) * s.rate * sign, empties: empEffect });
      setLines([
        ...s.lines.map((l: any) => ({ key: K++, item_id: String(l.item_id), packaging_id: l.packaging_id ?? 1, receipt_line_id: l.receipt_line_id ?? '',
          qty: l.qty ? String(l.qty) : '', gross: l.gross ? String(l.gross) : '', price: l.price ? String(l.price) : '', empties: l.empties ? String(l.empties) : '', reason: l.reason })),
        blankLine(),
      ]);
      setEmp(blankEmp().map((e) => {
        const m = s.empties.find((x: any) => x.empty_type_id === e.empty_type_id);
        return m ? { ...e, given: m.given, returned: m.returned, broken: m.broken, price: m.price, manual: true } : e;
      }));
      setPorterage(s.porterage); setPortManual(true); setDeposit(s.plastic_deposit); setDiscount(s.discount); setPayment(s.payment); setNote(s.note);
      // lots used by this invoice stay selectable even if they are closed or sold out
      const open = await api.get<Lot[]>('/api/lots');
      const own = s.lines
        .filter((l: any) => l.receipt_line_id && !open.some((o) => o.id === l.receipt_line_id))
        .map((l: any) => ({ id: l.receipt_line_id, receipt_id: l.receipt_id, line_no: l.lot_line, item_id: l.item_id, item_name: l.item_name,
          packaging_id: l.packaging_id, qty: 0, remaining: 0, supplier: 'مسكّر', type: '' }));
      setLots([...open, ...own]);
    } catch (e) {
      toast((e as Error).message, true);
      go('sale');
    }
  }, [blankEmp, toast]);

  useEffect(() => { if (id && /^\d+$/.test(id)) load(+id); else reset(); }, [id, load, reset]);

  // أسعار اليوم for the invoice date
  useEffect(() => {
    api.get<{ item_id: number; price: number | null }[]>(`/api/day-prices?date=${date}`)
      .then((r) => setPrices(new Map(r.filter((x) => x.price).map((x) => [x.item_id, x.price!]))))
      .catch(() => {});
  }, [date]);
  const priceFor = (itemId: string, current: string) => (current === '' && prices.get(+itemId) ? String(prices.get(+itemId)) : current);

  useEffect(() => {
    if (!cust) { setCustBal(0); setCustEmp(0); return; }
    api.get<any>(`/api/accounts/${cust.id}`).then((a) => {
      setCustBal(a.balance);
      setCustEmp(a.empties.reduce((x: number, e: any) => x + e.balance, 0));
    });
  }, [cust]);

  /* ---------- calculations (same rules as the server) ---------- */
  const calc = (l: Line) => {
    const p = pack.get(l.packaging_id);
    const qty = num(l.qty), gross = num(l.gross);
    const net = gross > 0 ? Math.max(0, gross - qty * (p?.tare ?? 0)) : 0;
    const total = (gross > 0 ? net : qty) * num(l.price);
    return { net, total, unitW: qty > 0 && net > 0 ? net / qty : 0 };
  };
  const subtotal = lines.reduce((a, l) => a + calc(l).total, 0);
  const autoPort = lines.reduce((a, l) => a + num(l.qty) * (pack.get(l.packaging_id)?.porterage ?? 0), 0);
  const port = portManual ? porterage : autoPort;

  // crates on the invoice follow the lines unless typed by hand
  const autoGiven = useMemo(() => {
    const m = new Map<number, number>();
    for (const l of lines) {
      const et = pack.get(l.packaging_id)?.empty_type_id;
      if (et) m.set(et, (m.get(et) ?? 0) + num(l.empties));
    }
    return m;
  }, [lines, pack]);
  const empRows = emp.map((e) => (e.manual ? e : { ...e, given: autoGiven.get(e.empty_type_id) ?? 0 }));
  const plastic = empRows.reduce((a, e) => a + e.broken * e.price, 0);
  const raw = subtotal + port + deposit + plastic - discount;
  const net = currency === 'LBP' ? roundTo(raw, st.rounding) : Math.round(raw * 100) / 100;
  const sign = type === 'sale' ? 1 : -1;
  const prevBal = custBal - savedEffect.money;
  const curBal = prevBal + (net - payment) * (currency === 'USD' ? rate : 1) * sign;
  const empAfter = custEmp - savedEffect.empties + empRows.reduce((a, e) => a + e.given - e.returned - e.broken, 0);

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
      const next = ls.map((l, j) => (j === i ? { ...l, ...patch } : l));
      if (i === next.length - 1 && (next[i].item_id || next[i].qty)) next.push(blankLine(next[i].packaging_id));
      return next;
    });

  const onItemNo = (i: number, v: string) => setLine(i, { item_id: v, receipt_line_id: '', price: priceFor(v, lines[i].price) });
  const onItemName = (i: number, v: string) => {
    const idv = itemByName.get(v.trim());
    if (idv) setLine(i, { item_id: String(idv), receipt_line_id: '', price: priceFor(String(idv), lines[i].price) });
  };
  const onLot = (i: number, v: string) => {
    const lot = lots.find((x) => x.id === +v);
    setLine(i, { receipt_line_id: v ? +v : '', ...(lot ? { item_id: String(lot.item_id), packaging_id: lot.packaging_id ?? lines[i].packaging_id, price: priceFor(String(lot.item_id), lines[i].price) } : {}) });
  };
  const onQty = (i: number, v: string) => {
    const l = lines[i];
    const auto = pack.get(l.packaging_id)?.empty_type_id && (l.empties === '' || l.empties === l.qty);
    setLine(i, { qty: v, ...(auto ? { empties: v } : {}) });
  };

  const save = async () => {
    if (busy) return;
    if (!cust) { toast('اختر الزبون أولاً', true); document.getElementById('s-cust')?.focus(); return; }
    const bad = lines.find((l) => l.item_id && !itemName.get(+l.item_id));
    if (bad) { toast(`رقم الصنف ${bad.item_id} غير موجود`, true); return; }
    const body = {
      date, type, customer_id: cust.id, currency, rate, porterage: port, plastic_deposit: deposit, discount, payment, note,
      lines: lines.filter((l) => l.item_id && (num(l.qty) || num(l.gross))).map((l) => ({
        item_id: +l.item_id, packaging_id: l.packaging_id, receipt_line_id: l.receipt_line_id || null,
        qty: num(l.qty), gross: num(l.gross), price: num(l.price), empties: num(l.empties), reason: l.reason,
      })),
      empties: empRows.map((e) => ({ empty_type_id: e.empty_type_id, given: e.given, returned: e.returned, broken: e.broken, price: e.price })),
    };
    setBusy(true);
    try {
      const saved = editId ? await api.put(`/api/sales/${editId}`, body) : await api.post('/api/sales', body);
      setPrintData(saved);
      toast(`تم حفظ الفاتورة رقم ${saved.id}`);
      if (editId) go('sale'); else await reset(type);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setAsk(false);
    if (!editId) return;
    try {
      await api.del(`/api/sales/${editId}`);
      toast(`تم حذف الفاتورة ${editId}`);
      go('sale');
    } catch (e) { toast((e as Error).message, true); }
  };

  const print = async () => {
    const data = editId ? await api.get(`/api/sales/${editId}`) : printData;
    if (!data) { toast('احفظ الفاتورة أولاً ثم اطبعها', true); return; }
    setPrintData(data);
    setTimeout(() => window.print(), 50);
  };

  const showToday = async () => {
    if (today) { setToday(null); return; }
    setToday(await api.get(`/api/sales?date=${date}`));
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'F9') { e.preventDefault(); save(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const lotLabel = (l: Lot) => `${l.receipt_id}/${l.line_no} · ${l.supplier} (${fmt(l.remaining)})`;

  return (
    <>
      <Win title={`${type === 'sale' ? 'فاتورة مبيع' : 'مرتجع مبيع'}${editId ? ` رقم ${editId} — تعديل` : ''}`}>
        <div onKeyDown={(e) => enterNav(e)}>
          <div className="hdr">
            <Pair label="رقم متسلسل" big><input className="num" readOnly value={no} /></Pair>
            <Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair>
            <Pair label="نوع الفاتورة">
              <select value={type} onChange={(e) => setType(e.target.value as 'sale' | 'return')}><option value="sale">مبيع</option><option value="return">مرتجع</option></select>
            </Pair>
            {st.usd_enabled && (
              <Pair label="العملة">
                <select value={currency} onChange={(e) => setCurrency(e.target.value as 'LBP' | 'USD')}><option value="LBP">ل.ل.</option><option value="USD">USD</option></select>
              </Pair>
            )}
            {st.usd_enabled && currency === 'USD' && <Pair label="سعر الصرف"><MoneyInput value={rate} onChange={setRate} className="white" /></Pair>}
            <Pair label="اسم الزبون"><AccountPicker kind="customer" id="s-cust" value={cust} onPick={setCust} /></Pair>
            <Pair label="رقم الحساب"><input className="num" readOnly value={cust?.code ?? ''} /></Pair>
            <Pair label="العنوان"><input readOnly value={cust?.address ?? ''} /></Pair>
            <Pair label="رصيد سابق"><MoneyInput readOnly value={prevBal} /></Pair>
            <Pair label="رصيد حالي"><MoneyInput readOnly value={curBal} className={cust && cust.credit_limit > 0 && curBal > cust.credit_limit ? 'neg' : ''} /></Pair>
            {cust && cust.credit_limit > 0 && curBal > cust.credit_limit && <p className="note" style={{ color: 'var(--bad)', fontWeight: 800 }}>تنبيه: الرصيد تجاوز سقف الدين ({fmt(cust.credit_limit)})</p>}
          </div>

          <div className="scroll tall">
            <table className="grid" style={{ minWidth: 1150 }}>
              <thead>
                <tr>
                  <th>رقم الصنف</th><th>إسم الصنف</th><th>التعبئة</th><th className="hot">استلام</th><th>الكمية</th><th>قائم</th><th>صافي</th>
                  <th>السعر</th><th>إجمالي</th><th>س.فراغة</th><th>السبب</th><th>وزن الوحدة</th><th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const c = calc(l);
                  const badItem = !!l.item_id && !itemName.get(+l.item_id);
                  const opts = lots.filter((x) => (!l.item_id || x.item_id === +l.item_id) && (x.remaining > 0 || x.id === l.receipt_line_id));
                  return (
                    <tr key={l.key} className={badItem ? 'bad' : ''}>
                      <td style={{ width: 80 }}><input className="num" inputMode="numeric" value={l.item_id} onChange={(e) => onItemNo(i, e.target.value)} /></td>
                      <td style={{ minWidth: 150 }}>
                        <input list="dl-items" defaultValue={itemName.get(+l.item_id) ?? ''} key={l.item_id} onBlur={(e) => onItemName(i, e.target.value)} />
                      </td>
                      <td style={{ width: 110 }}>
                        <select value={l.packaging_id} onChange={(e) => setLine(i, { packaging_id: +e.target.value })}>
                          {boot.packaging.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      </td>
                      <td style={{ width: 190 }}>
                        <select value={l.receipt_line_id} onChange={(e) => onLot(i, e.target.value)}>
                          <option value="">—</option>
                          {opts.map((x) => <option key={x.id} value={x.id}>{lotLabel(x)}</option>)}
                        </select>
                      </td>
                      <td style={{ width: 75 }}><input className="num" inputMode="decimal" value={l.qty} onChange={(e) => onQty(i, e.target.value)} /></td>
                      <td style={{ width: 80 }}><input className="num" inputMode="decimal" value={l.gross} onChange={(e) => setLine(i, { gross: e.target.value })} /></td>
                      <td className="calc" style={{ width: 80 }}>{c.net ? fmt(c.net) : ''}</td>
                      <td style={{ width: 100 }}><input className="num" inputMode="decimal" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} /></td>
                      <td className="calc" style={{ width: 120 }}>{c.total ? fmt(c.total) : ''}</td>
                      <td style={{ width: 70 }}><input className="num" inputMode="numeric" value={l.empties} onChange={(e) => setLine(i, { empties: e.target.value })} /></td>
                      <td style={{ width: 110 }}>
                        <input list="dl-reasons" value={l.reason} onChange={(e) => setLine(i, { reason: e.target.value })} />
                      </td>
                      <td className="calc" style={{ width: 80 }}>{c.unitW ? fmt(c.unitW) : ''}</td>
                      <td style={{ width: 30 }}>
                        {i < lines.length - 1 && <button className="del" tabIndex={-1} aria-label="حذف السطر" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>×</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <datalist id="dl-items">{boot.items.map((i) => <option key={i.id} value={i.name}>{i.id}</option>)}</datalist>
          <datalist id="dl-reasons">{boot.writeoff_reasons.map((r) => <option key={r.id} value={r.name} />)}</datalist>
          <p className="note">السعر يُعبّأ من «أسعار اليوم» · Enter ينقل للخانة التالية · F9 حفظ · الصافي = القائم − (الكمية × حسم التعبئة) · الإجمالي = الصافي × السعر، وبدون وزن = الكمية × السعر</p>

          <div className="lower">
            <div className="box">
              <h3>الفراغة</h3>
              <table className="mini">
                <thead><tr><th /><th>فاتورة</th><th>واصل</th><th>باقي</th><th>سعر</th><th>كسر</th></tr></thead>
                <tbody>
                  {empRows.map((e, i) => (
                    <tr key={e.empty_type_id}>
                      <td className="rowlbl">{e.name}</td>
                      <td><input inputMode="numeric" value={e.given} onChange={(ev) => setEmp((xs) => xs.map((x, j) => (j === i ? { ...empRows[i], given: num(ev.target.value), manual: true } : x)))} /></td>
                      <td><input inputMode="numeric" value={e.returned} onChange={(ev) => setEmp((xs) => xs.map((x, j) => (j === i ? { ...x, returned: num(ev.target.value) } : x)))} /></td>
                      <td className="calc">{e.given - e.returned}</td>
                      <td><input inputMode="numeric" value={e.price} onChange={(ev) => setEmp((xs) => xs.map((x, j) => (j === i ? { ...x, price: num(ev.target.value) } : x)))} /></td>
                      <td><input inputMode="numeric" value={e.broken} onChange={(ev) => setEmp((xs) => xs.map((x, j) => (j === i ? { ...x, broken: num(ev.target.value) } : x)))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="note" style={{ fontWeight: 700 }}>رصيد فراغة الزبون بعد الفاتورة: {fmt(empAfter)}</p>
            </div>
            <div className="box">
              <h3>شاشات مرتبطة</h3>
              <div className="side">
                <button className="bv" onClick={() => go('receipt')}>ادخال استلام</button>
                <button className="bv" onClick={() => go('vouchers')}>مقبوضات ومدفوعات</button>
                <button className="bv" onClick={() => cust ? go('statement', cust.id) : go('statement')}>كشف حساب</button>
                <button className="bv" onClick={() => go('receipts')}>بواقي الاستلامات</button>
                <button className="bv" onClick={() => go('m', 'items')}>إدخال صنف</button>
                <button className="bv" onClick={() => go('parties', 'customer')}>ملف الزبائن</button>
              </div>
              <div style={{ marginTop: 8 }}><Pair label="شرح"><input className="white" value={note} onChange={(e) => setNote(e.target.value)} /></Pair></div>
            </div>
            <div className="box totals">
              <div className="lbl">المجموع</div><MoneyInput readOnly value={subtotal} />
              <div className="lbl">عتالة ونقل</div><MoneyInput value={port} className="white" onChange={(v) => { setPortManual(true); setPorterage(v); }} />
              <div className="lbl">رهن بلاستيك</div><MoneyInput value={deposit} className="white" onChange={setDeposit} />
              <div className="lbl">ثمن بلاستيك</div><MoneyInput readOnly value={plastic} />
              <div className="lbl">حسم</div><MoneyInput value={discount} className="white" onChange={setDiscount} />
              <div className="lbl">الصافي</div><div className="net"><MoneyInput readOnly value={net * sign} /></div>
              <div className="lbl">دفعة</div><MoneyInput id="s-pay" value={payment} className="white" onChange={setPayment} />
            </div>
          </div>
        </div>

        <div className="bar">
          <button className="bv green" onClick={save} disabled={busy}>حفظ (F9)</button>
          <button className="bv" onClick={() => (editId ? go('sale') : reset(type))}>جديد</button>
          <button className="bv" onClick={() => go('sale', Math.max(1, no - 1))}>◀ السابقة</button>
          <button className="bv" onClick={() => go('sale', no + 1)}>التالية ▶</button>
          <button className="bv" onClick={showToday}>ف.اليوم</button>
          <button className="bv" onClick={print}>طباعة</button>
          {editId && can(user, 'accountant') && <button className="bv maroon" onClick={() => setAsk(true)}>حذف</button>}
          <span className="grow" />
          <button className="bv maroon" onClick={() => go('menu')}>خروج</button>
        </div>

        {today && (
          <div className="box" style={{ marginTop: 10 }}>
            <h3>فواتير {showDate(date)} — اضغط على فاتورة لفتحها</h3>
            <div className="scroll">
              <table className="grid">
                <thead><tr><th>رقم</th><th>النوع</th><th>الزبون</th><th>الأصناف</th><th>الصافي</th><th>دفعة</th></tr></thead>
                <tbody>
                  {today.length === 0 && <tr><td className="t" colSpan={6}>لا يوجد فواتير بهذا التاريخ.</td></tr>}
                  {today.map((s) => (
                    <tr key={s.id} className="click" onClick={() => { setToday(null); go('sale', s.id); }}>
                      <td className="calc">{s.id}</td><td className="t">{s.type === 'sale' ? 'مبيع' : 'مرتجع'}</td><td className="t">{s.customer_name}</td>
                      <td className="calc">{s.line_count}</td><td className="money">{fmt(s.net)}</td><td className="money">{fmt(s.payment)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Win>
      {ask && <Confirm text={`حذف الفاتورة رقم ${editId}؟ سيتم إلغاء قيودها وحركة الفراغة.`} onYes={remove} onNo={() => setAsk(false)} />}
      {printData && <PrintSale s={printData} shop={st.shop_name} />}
    </>
  );
}

function PrintSale({ s, shop }: { s: any; shop: string }) {
  return (
    <div className="print-only doc">
      <h1>{shop}</h1>
      <div>{s.type === 'sale' ? 'فاتورة مبيع' : 'مرتجع مبيع'} رقم {s.id}</div>
      <div className="meta">
        <div>التاريخ: {showDate(s.date)}</div><div>الزبون: {s.customer_name}</div>
        <div>رقم الحساب: {s.customer_code}</div><div>العنوان: {s.customer_address}</div>
      </div>
      <table>
        <thead><tr><th>الصنف</th><th>التعبئة</th><th>الكمية</th><th>القائم</th><th>الصافي</th><th>السعر</th><th>الإجمالي</th></tr></thead>
        <tbody>
          {s.lines.map((l: any) => (
            <tr key={l.id}><td>{l.item_name}</td><td>{l.packaging_name}</td><td className="n">{fmt(l.qty)}</td><td className="n">{l.gross ? fmt(l.gross) : ''}</td>
              <td className="n">{l.net_weight ? fmt(l.net_weight) : ''}</td><td className="n">{fmt(l.price)}</td><td className="n">{fmt(l.total)}</td></tr>
          ))}
        </tbody>
      </table>
      <table className="tot">
        <tbody>
          <tr><td>المجموع</td><td className="n">{fmt(s.subtotal)}</td></tr>
          {s.porterage ? <tr><td>عتالة ونقل</td><td className="n">{fmt(s.porterage)}</td></tr> : null}
          {s.plastic_deposit ? <tr><td>رهن بلاستيك</td><td className="n">{fmt(s.plastic_deposit)}</td></tr> : null}
          {s.plastic_price ? <tr><td>ثمن بلاستيك</td><td className="n">{fmt(s.plastic_price)}</td></tr> : null}
          {s.discount ? <tr><td>حسم</td><td className="n">{fmt(s.discount)}</td></tr> : null}
          <tr><td><b>الصافي</b></td><td className="n"><b>{fmt(s.net)} {s.currency === 'USD' ? '$' : 'ل.ل.'}</b></td></tr>
          {s.payment ? <tr><td>دفعة</td><td className="n">{fmt(s.payment)}</td></tr> : null}
        </tbody>
      </table>
      <div className="foot">شكراً لتعاملكم</div>
    </div>
  );
}
