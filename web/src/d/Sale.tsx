import { useCallback, useEffect, useMemo, useState } from 'react';
import { amountInWords, api, fmt, num, showDate, todayISO, type Account, type Lot } from '../lib';
import { go, useBoot, useToast } from '../ui';
import { AcctBox, Btn, DateIn, DWin, L, MsgBox, NavBar, nextField, NumIn, PrintPreview, RO, useAccounts, useKey } from '../delphi';
import { emptiesFromLines, ItemCodeCell, PackNameCell, portRate } from './common';
import { Popup } from './Receipt';

type OLot = Lot & { item_code: string; packaging_name: string | null; weight: number; price: number; remaining_weight: number; date: string };
type Line = {
  key: number; item_id: number | null; packaging_id: number | null; lot: number | null; receipt_id: number | null; lot_qty: number; lot_sup: string;
  qty: string; gross: string; net: string; price: string; empties: string; reason: string;
};
type Emp = { empty_type_id: number; name: string; given: number; returned: number; broken: number; price: number };
let K = 1;
const blank = (): Line => ({ key: K++, item_id: null, packaging_id: null, lot: null, receipt_id: null, lot_qty: 0, lot_sup: '', qty: '', gross: '', net: '', price: '', empties: '', reason: 'مبيع' });

/** فاتورة مبيع (photos 14 15 24 26 40 53) */
export default function Sale({ id }: { id?: string }) {
  const { boot } = useBoot();
  const toast = useToast();
  const st = boot.settings;
  const { rows: allAccts, reload: reloadAccts } = useAccounts('all');
  const accts = useMemo(() => allAccts.filter((a) => a.kind === 'customer' || a.kind === 'supplier' || a.kind === 'cash'), [allAccts]);
  const items = boot.items;
  const itemOf = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const packOf = useMemo(() => new Map(boot.packaging.map((p) => [p.id, p])), [boot.packaging]);

  const [ids, setIds] = useState<number[]>([]);
  const [editId, setEditId] = useState<number | null>(null);
  const [no, setNo] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [type, setType] = useState<'sale' | 'return'>('sale');
  const [currency, setCurrency] = useState<'LBP' | 'USD'>('LBP');
  const [cust, setCust] = useState<Account | null>(null);
  const [bal, setBal] = useState(0);
  const [savedEffect, setSavedEffect] = useState(0); // this invoice's effect already inside the balance
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [emp, setEmp] = useState<Emp[]>([]);
  const [deposit, setDeposit] = useState(0);
  const [portManual, setPortManual] = useState<number | null>(null); // عتالة ونقل typed by hand (else automatic)
  const [empManual, setEmpManual] = useState<Set<number>>(new Set()); // فاتورة column typed by hand
  const [payment, setPayment] = useState(0);
  const [discount, setDiscount] = useState(0);
  const [cur, setCur] = useState(0);
  const [lots, setLots] = useState<OLot[]>([]);
  const [pick, setPick] = useState<{ row: number; item: number | null } | null>(null);
  const [pop, setPop] = useState<null | 'today' | 'search' | 'print'>(null);
  const [popRows, setPopRows] = useState<any[]>([]);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [findCust, setFindCust] = useState<Account | null>(null);
  const [findNo, setFindNo] = useState('');

  const blankEmp = useCallback(() => boot.empty_types.map((e) => ({ empty_type_id: e.id, name: e.name, given: 0, returned: 0, broken: 0, price: e.price })), [boot.empty_types]);
  const loadIds = () => api.get<number[]>('/api/nav/sales').then(setIds);
  const loadLots = () => api.get<OLot[]>('/api/lots').then(setLots);

  const reset = useCallback(async () => {
    setEditId(null); setNo((await api.get<{ no: number }>('/api/sales/next-no')).no);
    setDate(todayISO()); setType('sale'); setCurrency('LBP'); setCust(null); setSavedEffect(0);
    setLines([blank()]); setEmp(blankEmp()); setDeposit(0); setPayment(0); setDiscount(0); setCur(0); setPortManual(null); setEmpManual(new Set());
    loadLots();
    setTimeout(() => document.getElementById('s-cust')?.focus(), 60);
  }, [blankEmp]);

  const load = useCallback(async (sid: number) => {
    try {
      const s = await api.get<any>(`/api/sales/${sid}`);
      setEditId(s.id); setNo(s.id); setDate(s.date); setType(s.type); setCurrency(s.currency);
      setCust(await api.get(`/api/accounts/${s.customer_id}`));
      setLines([...s.lines.map((l: any) => ({
        key: K++, item_id: l.item_id, packaging_id: l.packaging_id, lot: l.receipt_line_id, receipt_id: l.receipt_id, lot_qty: l.lot_qty ?? 0, lot_sup: l.lot_supplier ?? '',
        qty: l.qty ? String(l.qty) : '', gross: l.gross ? String(l.gross) : '', net: l.net_weight ? String(l.net_weight) : '', price: l.price ? String(l.price) : '',
        empties: l.empties ? String(l.empties) : '', reason: l.reason || 'مبيع',
      })), blank()]);
      setEmp(blankEmp().map((e) => {
        const m = s.empties.find((x: any) => x.empty_type_id === e.empty_type_id);
        return m ? { ...e, given: m.given, returned: m.returned, broken: m.broken, price: m.price } : e;
      }));
      setDeposit(s.plastic_deposit); setPayment(s.payment); setDiscount(s.discount); setCur(0); setPortManual(s.porterage); setEmpManual(new Set(s.empties.map((x: any) => x.empty_type_id)));
      const sign = s.type === 'return' ? -1 : 1;
      setSavedEffect(sign * (s.net - s.payment) * (s.rate || 1));
      loadLots();
    } catch (e) { toast((e as Error).message, true); }
  }, [blankEmp, toast]);

  useEffect(() => { loadIds(); if (id && /^\d+$/.test(id)) load(+id); else reset(); }, [id, load, reset]);
  useEffect(() => { if (cust) api.get<any>(`/api/accounts/${cust.id}/balance`).then((a) => setBal(a.balance)).catch(() => setBal(0)); else setBal(0); }, [cust, editId]);

  // فاتورة (empties leaving with the customer) = number of packages of each kind, unless typed by hand
  const autoEmp = emptiesFromLines(lines.filter((l) => l.item_id), boot.packaging, boot.empty_types);
  const autoKey = [...autoEmp.entries()].join('|');
  useEffect(() => {
    setEmp((x) => x.map((e) => (empManual.has(e.empty_type_id) ? e : { ...e, given: autoEmp.get(e.empty_type_id) ?? 0 })));
  }, [autoKey, empManual]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- calculations (all automatic) ---------- */
  const netW = (l: Line) => {
    const g = num(l.gross);
    if (g > 0) return cust?.sell_gross ? g : Math.max(0, g - num(l.qty) * (packOf.get(l.packaging_id ?? 0)?.tare ?? 0));
    return num(l.net);
  };
  const total = (l: Line) => (netW(l) > 0 ? netW(l) : num(l.qty)) * num(l.price);
  const used = lines.filter((l) => l.item_id);
  const subtotal = used.reduce((a, l) => a + total(l), 0);
  // عتالة ونقل: automatic = packages × عتالة الطرد of the customer (or of the packaging); can be typed by hand
  const autoPort = used.reduce((a, l) => a + num(l.qty) * portRate(cust?.porterage_rate, packOf.get(l.packaging_id ?? 0), 0), 0);
  const porterage = portManual ?? autoPort;
  const plastic = emp.reduce((a, e) => a + e.broken * e.price, 0);
  const net = subtotal + porterage + deposit + plastic - discount;
  const rate = currency === 'USD' ? st.usd_rate : 1;
  const sign = type === 'return' ? -1 : 1;
  const prevBal = bal - savedEffect;
  const nowBal = prevBal + sign * (net - payment) * rate;
  const curLine = lines[cur];

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
      const next = ls.map((l, j) => (j === i ? { ...l, ...patch } : l));
      if (i === next.length - 1 && next[i].item_id) next.push(blank());
      return next;
    });
  const delLine = (i: number) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()]));

  const pickItem = (i: number, itemId: number | null) => {
    setLine(i, { item_id: itemId, lot: null, receipt_id: null, lot_sup: '', lot_qty: 0 });
    const open = itemId ? lots.filter((x) => x.item_id === itemId && x.remaining > 0) : [];
    if (open.length === 1) applyLot(i, open[0]); // only one receipt has this item: take it (رقم الاستلام والتعبئة مثل الاستلام)
    else if (open.length > 1) setPick({ row: i, item: itemId });
  };
  const applyLot = (row: number, l: OLot) => {
    setLine(row, { item_id: l.item_id, lot: l.id, receipt_id: l.receipt_id, packaging_id: l.packaging_id, lot_qty: l.qty, lot_sup: l.supplier, price: lines[row]?.price || (l.price ? String(l.price) : '') });
    setPick(null);
    setTimeout(() => document.querySelector<HTMLInputElement>(`#sl-${row} .q`)?.focus(), 30);
  };

  const save = async () => {
    if (busy) return;
    if (!cust) { toast('اختر الزبون أولاً', true); document.getElementById('s-cust')?.focus(); return; }
    // every line must come from a receipt (استلام) when that item has open receipts
    const noLot = lines.findIndex((l) => l.item_id && !l.lot && lots.some((x) => x.item_id === l.item_id && x.remaining > 0));
    if (noLot >= 0) { toast(`السطر ${noLot + 1}: اختر رقم الاستلام`, true); setPick({ row: noLot, item: lines[noLot].item_id }); return; }
    const body = {
      date, type, customer_id: cust.id, currency, rate, porterage: portManual, plastic_deposit: deposit, discount, payment,
      lines: used.map((l) => ({ item_id: l.item_id, packaging_id: l.packaging_id, receipt_line_id: l.lot, qty: num(l.qty), gross: num(l.gross), net_weight: num(l.gross) > 0 ? 0 : num(l.net), price: num(l.price), empties: num(l.empties), reason: l.reason })),
      empties: emp.map((e) => ({ empty_type_id: e.empty_type_id, given: e.given, returned: e.returned, broken: e.broken, price: e.price })),
    };
    setBusy(true);
    try {
      const r = editId ? await api.put(`/api/sales/${editId}`, body) : await api.post('/api/sales', body);
      toast(`تم حفظ الفاتورة رقم ${r.id}`);
      await loadIds(); await load(r.id); reloadAccts();
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const remove = async () => {
    setAsk(false);
    try { await api.del(`/api/sales/${editId}`); toast(`تم حذف الفاتورة ${editId}`); await loadIds(); reset(); } catch (e) { toast((e as Error).message, true); }
  };
  useKey('F9', save);

  const pos = editId ? ids.indexOf(editId) : ids.length;
  const nav = (k: number) => { const t = ids[k]; if (t) load(t); };
  const doSearch = async () => {
    if (findNo.trim()) { const n = num(findNo); if (n) { load(n); setFindNo(''); } return; }
    if (findCust) { setPopRows(await api.get(`/api/sales?customer_id=${findCust.id}`)); setPop('search'); }
  };
  const lotList = pick ? lots.filter((x) => x.remaining > 0 && (pick.item === null || x.item_id === pick.item)) : [];

  return (
    <DWin title="فاتورة مبيع">
      <div onKeyDown={(e) => nextField(e)} style={{ display: 'grid', gap: 6 }}>
        {/* ---------- header ---------- */}
        <div style={{ display: 'grid', gridTemplateColumns: 'auto auto auto 1fr', gap: 10, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={70}>الفرع</L><select className="d-sel" style={{ width: 80 }}><option>local</option></select><L w={120}>رقم متسلسل</L><RO v={no} w={80} /></div>
            <div className="d-row"><L w={70}>العملة</L>
              <select className="d-sel" style={{ width: 80 }} value={currency} onChange={(e) => setCurrency(e.target.value as never)}>
                <option value="LBP">ل.ل.</option>{st.usd_enabled && <option value="USD">$</option>}
              </select>
              <L w={120}>فاتورة مبيع رقم</L><RO v={no} w={80} big /></div>
          </div>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={110}>التاريخ</L><L w={110}>نوع الفاتورة</L></div>
            <div className="d-row"><DateIn value={date} onChange={setDate} w={110} />
              <select className="d-sel" style={{ width: 110 }} value={type} onChange={(e) => setType(e.target.value as never)}><option value="sale">مبيع</option><option value="return">مرتجع</option></select></div>
          </div>
          <Btn style={{ height: 58, width: 130, fontSize: 16 }} onClick={() => setPick({ row: lines.length - 1, item: null })}>بيع البواقي</Btn>
          <div style={{ display: 'grid', gap: 3, justifyItems: 'end' }}>
            <div className="d-row"><L w={100}>اسم الزبون</L><div style={{ width: 240 }}><AcctBox id="s-find" rows={accts} value={findCust} onPick={setFindCust} /></div></div>
            <div className="d-row"><L w={100}>رقم</L><input className="d-in num" style={{ width: 130 }} value={findNo} onChange={(e) => setFindNo(e.target.value)} placeholder="رقم الفاتورة" />
              <Btn c="maroon" onClick={doSearch} style={{ width: 100 }}>بحث</Btn></div>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={100}>إسم الزبون</L><div style={{ width: 300 }}><AcctBox id="s-cust" rows={accts} value={cust} onPick={setCust} title="لائحة الزبائن" /></div>
              <L w={80}>العنوان</L><RO v={cust?.address ?? ''} w={260} /></div>
            <div className="d-row"><span className="d-navybox" style={{ width: 100 }} /><RO v={curLine?.lot_sup ?? ''} w={300} /><RO v={curLine?.lot ? fmt(curLine.lot_qty) : ''} w={80} n /></div>
          </div>
          <div style={{ display: 'grid', gap: 3, justifyItems: 'end' }}>
            <div className="d-row" title="اكتب رقم الحساب يدوياً — مثلاً 53000001 للمبيع النقدي"><L w={100}>رقم الحساب</L><div style={{ width: 150 }}><AcctBox id="s-code" rows={accts} value={cust} onPick={setCust} show="code" title="لائحة الحسابات" /></div></div>
            <div className="d-row"><Btn disabled style={{ width: 90 }} title="غير متوفرة">الصفحة</Btn><L w={100}>رصيد سابق</L><RO v={prevBal} n w={150} /></div>
            <div className="d-row"><L w={100}>رصيد حالي</L><RO v={nowBal} n w={150} big /></div>
          </div>
        </div>

        {/* ---------- lines ---------- */}
        <div className="d-gridwrap" style={{ height: 'calc(100vh - 500px)', minHeight: 160 }}>
          <table className="d-grid">
            <thead><tr>
              <th style={{ width: 16 }} /><th style={{ width: 80 }}>رقم الصنف</th><th>إسم الصنف</th><th style={{ width: 90 }}>التعبئة</th><th style={{ width: 70 }}>استلام</th>
              <th style={{ width: 70 }}>الكمية</th><th style={{ width: 75 }}>قائم</th><th style={{ width: 75 }}>صافي</th><th style={{ width: 90 }}>السعر</th>
              <th style={{ width: 115 }}>إجمالي</th><th style={{ width: 70 }}>س.فراغة</th><th style={{ width: 80 }}>السبب</th><th style={{ width: 80 }}>وزن الوحدة</th>
            </tr></thead>
            <tbody>
              {lines.map((l, i) => {
                const nw = netW(l);
                return (
                  <tr key={l.key} id={`sl-${i}`} className={i === cur ? 'cur' : ''} onFocus={() => setCur(i)} onClick={() => setCur(i)}
                    onKeyDown={(e) => { if (e.ctrlKey && e.key === 'Delete') { e.preventDefault(); delLine(i); } }}>
                    <td className="ind">{i === cur ? '◀' : ''}</td>
                    <td><ItemCodeCell items={items} value={l.item_id} onPick={(v) => pickItem(i, v)} /></td>
                    <td className="t">{l.item_id ? itemOf.get(l.item_id)?.name : ''}</td>
                    <td>
                      <PackNameCell packs={boot.packaging} value={l.packaging_id} disabled={!!l.lot} onPick={(v) => setLine(i, { packaging_id: v })} />
                    </td>
                    <td className="n click" style={{ cursor: 'pointer' }} title="اختيار الاستلام" onClick={() => l.item_id && setPick({ row: i, item: l.item_id })}>{l.receipt_id ?? ''}</td>
                    <td><input className="num q" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                    <td><input className="num" value={l.gross} placeholder={l.item_id ? '0' : ''} onChange={(e) => setLine(i, { gross: e.target.value })} /></td>
                    <td>{num(l.gross) > 0 ? <span className="t" style={{ display: 'block', direction: 'ltr', textAlign: 'left', padding: '0 5px' }}>{fmt(nw)}</span>
                      : <input className="num" value={l.net} onChange={(e) => setLine(i, { net: e.target.value })} />}</td>
                    <td><input className="num" value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} /></td>
                    <td className="n">{l.item_id ? fmt(total(l)) : ''}</td>
                    <td><input className="num" value={l.empties} placeholder={l.item_id ? '0' : ''} onChange={(e) => setLine(i, { empties: e.target.value })} /></td>
                    <td><select value={l.reason} onChange={(e) => setLine(i, { reason: e.target.value })}><option>مبيع</option>{boot.writeoff_reasons.map((r) => <option key={r.id}>{r.name}</option>)}</select></td>
                    <td className="n">{l.item_id && nw > 0 && num(l.qty) > 0 ? (nw / num(l.qty)).toFixed(2) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* ---------- bottom ---------- */}
        <div style={{ display: 'grid', gridTemplateColumns: 'auto auto 1fr', gap: 8, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 4 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 130px) 170px', gap: 3 }}>
              <Btn onClick={() => go('receipt')}>ادخال استلام</Btn><Btn disabled title="غير متوفرة">ادخال حركة فراغة</Btn>
              <div className="d-gridwrap" style={{ gridRow: 'span 4', background: '#fff' }}>
                <table className="d-grid"><thead><tr><th>اسم الفراغة</th><th>الكمية</th></tr></thead>
                  <tbody>{emp.filter((e) => e.given - e.returned).map((e) => <tr key={e.empty_type_id}><td className="t">{e.name}</td><td className="n">{fmt(e.given - e.returned)}</td></tr>)}</tbody></table>
              </div>
              <Btn onClick={() => go('cash')}>مقبوضات ومدفوعات</Btn><Btn disabled title="غير متوفرة">عرض حركة فراغة</Btn>
              <Btn onClick={() => go('compare')}>بواقي الاستلامات</Btn><Btn c="maroon" onClick={() => cust && go('stmt', cust.id)} disabled={!cust}>كشف حساب</Btn>
              <Btn onClick={() => go('items')}>ادخال صنف</Btn>
              <div className="d-row" style={{ gap: 3 }}><Btn onClick={() => go('jv')} style={{ flex: 1 }}>سند قيد</Btn><Btn onClick={() => go('customers')} style={{ flex: 1 }}>ملف الزبائن</Btn></div>
            </div>
            <div className="d-row">
              <Btn c="blue" onClick={() => document.querySelector<HTMLInputElement>('.d-grid tbody input')?.focus()}>تعديل</Btn>
              <Btn c="maroon" onClick={async () => { setPopRows(await api.get(`/api/sales?date=${date}`)); setPop('today'); }}>ف.اليوم</Btn>
              <NavBar busy={busy} a={{
                first: ids.length ? () => nav(0) : undefined, prev: pos > 0 ? () => nav(pos - 1) : undefined,
                next: editId && pos < ids.length - 1 ? () => nav(pos + 1) : undefined, last: ids.length ? () => nav(ids.length - 1) : undefined,
                add: reset, del: editId ? () => setAsk(true) : undefined, post: save, cancel: () => (editId ? load(editId) : reset()),
              }} />
            </div>
            <div className="d-row">
              <Btn c="maroon" onClick={() => setPop('print')}>طباعة</Btn><Btn c="maroon" onClick={() => setPop('print')}>استعراض</Btn>
              <Btn c="maroon" onClick={() => go('menu')}>خروج</Btn>
            </div>
          </div>

          <div style={{ display: 'grid', gap: 3 }}>
            <table className="d-mini">
              <thead><tr><th /><th>فاتورة</th><th>واصل</th><th>باقي</th><th>سعر</th><th>كسر</th></tr></thead>
              <tbody>
                {emp.map((e, k) => (
                  <tr key={e.empty_type_id}>
                    <td className="h">{e.name}</td>
                    {(['given', 'returned'] as const).map((f) => (
                      <td key={f}><input value={e[f] || ''} onChange={(ev) => {
                        if (f === 'given') setEmpManual((m) => new Set(m).add(e.empty_type_id));
                        setEmp((x) => x.map((y, j) => (j === k ? { ...y, [f]: num(ev.target.value) } : y)));
                      }} /></td>
                    ))}
                    <td className="c">{fmt(e.given - e.returned)}</td>
                    <td><input value={e.price || ''} onChange={(ev) => setEmp((x) => x.map((y, j) => (j === k ? { ...y, price: num(ev.target.value) } : y)))} /></td>
                    <td><input value={e.broken || ''} onChange={(ev) => setEmp((x) => x.map((y, j) => (j === k ? { ...y, broken: num(ev.target.value) } : y)))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="d-row"><L c="blue" w={120}>مجموع بلاستيك</L><RO v={emp.reduce((a, e) => a + e.given - e.returned, 0)} n w={80} /></div>
          </div>

          <div style={{ display: 'grid', gap: 3, justifyItems: 'end' }}>
            <div className="d-row"><L c="maroon" w={110}>المجموع</L><RO v={subtotal} n w={150} /></div>
            <div className="d-row" title={portManual === null ? 'محسوبة: عدد الطرود × عتالة الطرد — اكتب مبلغاً لتغييرها' : 'مكتوبة يدوياً'}>
              <L c="maroon" w={110}>عتالة ونقل</L><NumIn value={porterage} onChange={(v) => setPortManual(v || v === 0 ? v : null)} w={150} /></div>
            <div className="d-row"><L c="blue" w={110}>رهن بلاستيك</L><NumIn value={deposit} onChange={setDeposit} w={150} /></div>
            <div className="d-row"><L c="blue" w={110}>ثمن بلاستيك</L><RO v={plastic} n w={150} /></div>
            <div className="d-row"><L c="maroon" w={110}>الصافي</L><RO v={net} n w={150} big /></div>
            <div className="d-row"><L c="maroon" w={110}>دفعة</L><NumIn value={payment} onChange={setPayment} w={150} /></div>
            <div className="d-row"><L c="maroon" w={110}>حسم</L><NumIn value={discount} onChange={setDiscount} w={150} /></div>
          </div>
        </div>
      </div>

      {pick && (
        <Popup title={pick.item ? `استلامات ${itemOf.get(pick.item)?.name ?? ''}` : 'بيع البواقي'} onClose={() => setPick(null)} width={820}>
          <LotTable rows={lotList} showItem={!pick.item} onPick={(l) => {
            const row = pick.item === null ? lines.findIndex((x) => !x.item_id) : pick.row;
            applyLot(row < 0 ? lines.length - 1 : row, l);
          }} />
        </Popup>
      )}
      {(pop === 'today' || pop === 'search') && (
        <Popup title={pop === 'today' ? `فواتير ${showDate(date)}` : 'فواتير الزبون'} onClose={() => setPop(null)}>
          <table className="d-grid"><thead><tr><th>رقم</th><th>التاريخ</th><th>الزبون</th><th>الصافي</th><th>دفعة</th></tr></thead>
            <tbody>{popRows.map((r) => (
              <tr key={r.id} className="click" onClick={() => { setPop(null); load(r.id); }}>
                <td className="n">{r.id}</td><td className="n">{showDate(r.date)}</td><td className="t">{r.customer_name}{r.type === 'return' ? ' (مرتجع)' : ''}</td>
                <td className="n">{fmt(r.net)}</td><td className="n">{fmt(r.payment)}</td></tr>
            ))}{!popRows.length && <tr><td className="t" colSpan={5}>لا يوجد</td></tr>}</tbody></table>
        </Popup>
      )}
      {pop === 'print' && (
        <PrintPreview onClose={() => setPop(null)}>
          <div className="hdr"><span>{st.shop_name}</span><span>التاريخ: {showDate(date)}</span></div>
          <h1>{type === 'return' ? 'فاتورة مرتجع' : 'فاتورة مبيع'} رقم {no}</h1>
          <div className="hdr"><span>{cust?.title ?? 'السيد'} {cust?.name} {cust?.honorific ?? 'المحترم'}</span><span>رقم الحساب: {cust?.code}</span></div>
          <table>
            <thead><tr><th>الصنف</th><th>التعبئة</th><th className="n">الكمية</th><th className="n">قائم</th><th className="n">صافي</th><th className="n">السعر</th><th className="n">إجمالي</th></tr></thead>
            <tbody>
              {used.map((l) => (
                <tr key={l.key}><td>{itemOf.get(l.item_id!)?.name}</td><td>{packOf.get(l.packaging_id ?? 0)?.name}</td><td className="n">{fmt(num(l.qty))}</td>
                  <td className="n">{fmt(num(l.gross))}</td><td className="n">{fmt(netW(l))}</td><td className="n">{fmt(num(l.price))}</td><td className="n">{fmt(total(l))}</td></tr>
              ))}
              <tr className="sub"><td colSpan={6}>المجموع</td><td className="n">{fmt(subtotal)}</td></tr>
              {porterage ? <tr><td colSpan={6}>عتالة ونقل</td><td className="n">{fmt(porterage)}</td></tr> : null}
              {deposit ? <tr><td colSpan={6}>رهن بلاستيك</td><td className="n">{fmt(deposit)}</td></tr> : null}
              {plastic ? <tr><td colSpan={6}>ثمن بلاستيك</td><td className="n">{fmt(plastic)}</td></tr> : null}
              {discount ? <tr><td colSpan={6}>حسم</td><td className="n">{fmt(-discount)}</td></tr> : null}
              <tr className="tot"><td colSpan={6}>الصافي</td><td className="n">{fmt(net)}</td></tr>
              {payment ? <tr><td colSpan={6}>دفعة</td><td className="n">{fmt(payment)}</td></tr> : null}
            </tbody>
          </table>
          <div className="words">{amountInWords(net, currency === 'USD' ? 'دولار أميركي' : 'ليرة لبنانية')}</div>
          <div className="hdr" style={{ marginTop: 10 }}><span>رصيد سابق: {fmt(prevBal)}</span><span>رصيد حالي: {fmt(nowBal)}</span></div>
        </PrintPreview>
      )}
      {ask && <MsgBox text={`حذف الفاتورة رقم ${editId} ؟`} onYes={remove} onNo={() => setAsk(false)} />}
    </DWin>
  );
}

/** lot picker (photo 40): اسم المورد · التعبئة · استلام · تاريخ · كمية باقية · وزن باقي · السعر */
function LotTable({ rows, onPick, showItem }: { rows: OLot[]; onPick: (l: OLot) => void; showItem?: boolean }) {
  const [on, setOn] = useState(0);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setOn((x) => Math.min(x + 1, rows.length - 1)); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setOn((x) => Math.max(x - 1, 0)); }
      if (e.key === 'Enter' && rows[on]) { e.preventDefault(); e.stopPropagation(); onPick(rows[on]); }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [rows, on, onPick]);
  return (
    <table className="d-grid">
      <thead><tr>{showItem && <th>الصنف</th>}<th>اسم المورد</th><th>التعبئة</th><th>استلام</th><th>تاريخ</th><th>كمية باقية</th><th>وزن باقي</th><th>السعر</th></tr></thead>
      <tbody>
        {rows.map((l, k) => (
          <tr key={l.id} className={'click' + (k === on ? ' sel' : '')} onMouseEnter={() => setOn(k)} onClick={() => onPick(l)}>
            {showItem && <td className="t">{l.item_code} {l.item_name}</td>}
            <td className="t">{l.supplier}</td><td className="t">{l.packaging_name}</td><td className="n">{l.receipt_id}</td><td className="n">{showDate(l.date)}</td>
            <td className="n">{fmt(l.remaining)}</td><td className="n">{l.remaining_weight == null ? "" : fmt(l.remaining_weight)}</td><td className="n">{l.price ? fmt(l.price) : ''}</td>
          </tr>
        ))}
        {!rows.length && <tr><td className="t" colSpan={8}>لا يوجد بواقي</td></tr>}
      </tbody>
    </table>
  );
}
