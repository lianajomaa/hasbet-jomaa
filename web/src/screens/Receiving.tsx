import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, can, enterNav, fmt, num, roundTo, showDate, todayISO, type Account } from '../lib';
import { AccountPicker, Confirm, DateInput, go, MoneyInput, Pair, useAuth, useBoot, useToast, Win } from '../ui';

type Line = { key: number; id?: number; item_id: string; packaging_id: number; qty: string; weight: string; price: string; sold: number };
type Emp = { empty_type_id: number; name: string; received: number; delivered: number; broken: number; price: number };
let K = 1;
const blank = (pack = 1): Line => ({ key: K++, item_id: '', packaging_id: pack, qty: '', weight: '', price: '', sold: 0 });
const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export default function Receiving({ id }: { id?: string }) {
  const { boot } = useBoot();
  const { user } = useAuth();
  const toast = useToast();
  const st = boot.settings;
  const itemName = useMemo(() => new Map(boot.items.map((i) => [i.id, i.name])), [boot.items]);
  const itemByName = useMemo(() => new Map(boot.items.map((i) => [i.name, i.id])), [boot.items]);
  const pack = useMemo(() => new Map(boot.packaging.map((p) => [p.id, p])), [boot.packaging]);

  const [editId, setEditId] = useState<number | null>(null);
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [no, setNo] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState(nowTime());
  const [type, setType] = useState<'consignment' | 'purchase'>('consignment');
  const [sup, setSup] = useState<Account | null>(null);
  const [supBal, setSupBal] = useState(0);
  const [supInv, setSupInv] = useState('');
  const [truck, setTruck] = useState('');
  const [bazaar, setBazaar] = useState<number | ''>('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [emp, setEmp] = useState<Emp[]>([]);
  const [porterage, setPorterage] = useState(0);
  const [portManual, setPortManual] = useState(false);
  const [payment, setPayment] = useState(0);
  const [note, setNote] = useState('');
  const [list, setList] = useState<any[] | null>(null);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  const blankEmp = useCallback(() => boot.empty_types.map((e) => ({ empty_type_id: e.id, name: e.name, received: 0, delivered: 0, broken: 0, price: e.price })), [boot.empty_types]);

  const reset = useCallback(async () => {
    setEditId(null); setStatus('open');
    setNo((await api.get<{ no: number }>('/api/receipts/next-no')).no);
    setDate(todayISO()); setTime(nowTime()); setType('consignment'); setSup(null); setSupInv(''); setTruck(''); setBazaar('');
    setLines([blank()]); setEmp(blankEmp()); setPorterage(0); setPortManual(false); setPayment(0); setNote('');
    setTimeout(() => document.getElementById('r-sup')?.focus(), 50);
  }, [blankEmp]);

  const load = useCallback(async (rid: number) => {
    try {
      const r = await api.get<any>(`/api/receipts/${rid}`);
      setEditId(r.id); setNo(r.id); setStatus(r.status); setDate(r.date); setTime(r.time); setType(r.type);
      setSup(await api.get(`/api/accounts/${r.supplier_id}`)); setSupInv(r.supplier_invoice_no); setTruck(r.truck_no); setBazaar(r.bazaar_id ?? '');
      setLines([...r.lines.map((l: any) => ({ key: K++, id: l.id, item_id: String(l.item_id), packaging_id: l.packaging_id ?? 1, qty: String(l.qty),
        weight: l.weight ? String(l.weight) : '', price: l.price ? String(l.price) : '', sold: l.sold })), blank()]);
      setEmp(blankEmp().map((e) => {
        const m = r.empties.find((x: any) => x.empty_type_id === e.empty_type_id);
        return m ? { ...e, received: m.returned, delivered: m.given, broken: m.broken, price: m.price } : e;
      }));
      setPorterage(r.porterage); setPortManual(true); setPayment(r.payment); setNote(r.note);
    } catch (e) { toast((e as Error).message, true); go('receipt'); }
  }, [blankEmp, toast]);

  useEffect(() => { if (id && /^\d+$/.test(id)) load(+id); else reset(); }, [id, load, reset]);
  useEffect(() => { if (sup) api.get<any>(`/api/accounts/${sup.id}`).then((a) => setSupBal(a.balance)); else setSupBal(0); }, [sup]);

  const tot = (l: Line) => (num(l.weight) > 0 ? num(l.weight) : num(l.qty)) * num(l.price);
  const subtotal = lines.reduce((a, l) => a + tot(l), 0);
  const autoPort = lines.reduce((a, l) => a + num(l.qty) * (pack.get(l.packaging_id)?.porterage ?? 0), 0);
  const port = portManual ? porterage : autoPort;
  const plastic = emp.reduce((a, e) => a + e.broken * e.price, 0);
  const cons = type === 'consignment';
  const net = cons ? 0 : roundTo(subtotal - port - plastic, st.rounding);
  const locked = status === 'closed';

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
      const next = ls.map((l, j) => (j === i ? { ...l, ...patch } : l));
      if (i === next.length - 1 && (next[i].item_id || next[i].qty)) next.push(blank(next[i].packaging_id));
      return next;
    });

  const save = async () => {
    if (busy || locked) return;
    if (!sup) { toast('اختر المورد أولاً', true); document.getElementById('r-sup')?.focus(); return; }
    const badL = lines.find((l) => l.item_id && !itemName.get(+l.item_id));
    if (badL) { toast(`رقم الصنف ${badL.item_id} غير موجود`, true); return; }
    const body = {
      date, time, type, supplier_id: sup.id, supplier_invoice_no: supInv, truck_no: truck, bazaar_id: bazaar || null, porterage: port, payment, note,
      lines: lines.filter((l) => l.item_id && num(l.qty)).map((l) => ({ id: l.id, item_id: +l.item_id, packaging_id: l.packaging_id, qty: num(l.qty), weight: num(l.weight), price: num(l.price) })),
      empties: emp.map((e) => ({ empty_type_id: e.empty_type_id, received: e.received, delivered: e.delivered, broken: e.broken, price: e.price })),
    };
    setBusy(true);
    try {
      const r = editId ? await api.put(`/api/receipts/${editId}`, body) : await api.post('/api/receipts', body);
      toast(`تم حفظ الاستلام رقم ${r.id} — أصنافه صارت متاحة في فاتورة المبيع`);
      if (editId) go('receipt'); else await reset();
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };

  const remove = async () => {
    setAsk(false);
    try { await api.del(`/api/receipts/${editId}`); toast(`تم حذف الاستلام ${editId}`); go('receipt'); } catch (e) { toast((e as Error).message, true); }
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'F9') { e.preventDefault(); save(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  return (
    <Win title={`استلام بضاعة${editId ? ` رقم ${editId}` : ''}${locked ? ' — مسكّر (للعرض فقط)' : ''}`}>
      <div onKeyDown={(e) => enterNav(e)}>
        <div className="hdr">
          <Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair>
          <Pair label="نوع الاستلام">
            <select value={type} onChange={(e) => setType(e.target.value as any)} disabled={!!editId && lines.some((l) => l.sold)}>
              <option value="consignment">أمانة</option><option value="purchase">شراء</option>
            </select>
          </Pair>
          <Pair label="رقم الاستلام" big><input className="num" readOnly value={no} /></Pair>
          <Pair label="اسم المورد"><AccountPicker kind="supplier" id="r-sup" value={sup} onPick={setSup} /></Pair>
          <Pair label="رقم الحساب"><input className="num" readOnly value={sup?.code ?? ''} /></Pair>
          <Pair label="رصيد"><MoneyInput readOnly value={supBal} /></Pair>
          <Pair label="رقم ف.المورد"><input className="num white" value={supInv} onChange={(e) => setSupInv(e.target.value)} /></Pair>
          <Pair label="رقم النقلة"><input className="num white" list="dl-trucks" value={truck} onChange={(e) => setTruck(e.target.value)} /></Pair>
          <datalist id="dl-trucks">{boot.trucks.map((t) => <option key={t.id} value={t.name}>{t.driver}</option>)}</datalist>
          <Pair label="الوقت"><input className="num" value={time} onChange={(e) => setTime(e.target.value)} /></Pair>
          <Pair label="العنوان"><input readOnly value={sup?.address ?? ''} /></Pair>
          <Pair label="بازار">
            <select value={bazaar} onChange={(e) => setBazaar(e.target.value ? +e.target.value : '')}>
              <option value="">—</option>{boot.bazaars.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Pair>
        </div>

        <div className="scroll tall">
          <table className="grid" style={{ minWidth: 920 }}>
            <thead><tr><th>رقم الصنف</th><th>إسم الصنف</th><th>رقم</th><th>التعبئة</th><th>الكمية</th><th>الوزن/كلغ</th><th>السعر</th><th>إجمالي</th><th>كمية مباعة</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key} className={l.item_id && !itemName.get(+l.item_id) ? 'bad' : ''}>
                  <td style={{ width: 80 }}><input className="num" inputMode="numeric" value={l.item_id} readOnly={locked} onChange={(e) => setLine(i, { item_id: e.target.value })} /></td>
                  <td style={{ minWidth: 150 }}>
                    <input list="dl-items-r" key={l.item_id} defaultValue={itemName.get(+l.item_id) ?? ''} readOnly={locked}
                      onBlur={(e) => { const v = itemByName.get(e.target.value.trim()); if (v) setLine(i, { item_id: String(v) }); }} />
                  </td>
                  <td className="calc" style={{ width: 50 }}>{l.item_id ? i + 1 : ''}</td>
                  <td style={{ width: 110 }}>
                    <select value={l.packaging_id} disabled={locked} onChange={(e) => setLine(i, { packaging_id: +e.target.value })}>
                      {boot.packaging.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </td>
                  <td style={{ width: 80 }}><input className="num" inputMode="decimal" value={l.qty} readOnly={locked} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                  <td style={{ width: 90 }}><input className="num" inputMode="decimal" value={l.weight} readOnly={locked} onChange={(e) => setLine(i, { weight: e.target.value })} /></td>
                  <td style={{ width: 100 }}><input className="num" inputMode="decimal" value={l.price} readOnly={locked} onChange={(e) => setLine(i, { price: e.target.value })} /></td>
                  <td className="calc" style={{ width: 120 }}>{tot(l) ? fmt(tot(l)) : ''}</td>
                  <td className="calc" style={{ width: 80 }}>{l.sold ? fmt(l.sold) : l.item_id ? 0 : ''}</td>
                  <td style={{ width: 30 }}>{i < lines.length - 1 && !locked && !l.sold && <button className="del" tabIndex={-1} aria-label="حذف السطر" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <datalist id="dl-items-r">{boot.items.map((i) => <option key={i.id} value={i.name}>{i.id}</option>)}</datalist>
        <p className="note">أمانة: السعر اختياري، المورد يُحاسَب عند التسكير (المبيع − الكمسيون − العتالة − البلاستيك). شراء: المبلغ يُسجَّل على حساب المورد فوراً. كل سطر يصبح «استلام» في فاتورة المبيع.</p>

        <div className="lower">
          <div className="box">
            <h3>الفراغة</h3>
            <table className="mini">
              <thead><tr><th /><th>استلام</th><th>واصل</th><th>باقي</th><th>سعر</th><th>كسر</th></tr></thead>
              <tbody>
                {emp.map((e, i) => (
                  <tr key={e.empty_type_id}>
                    <td className="rowlbl">{e.name}</td>
                    {(['received', 'delivered'] as const).map((f) => (
                      <td key={f}><input inputMode="numeric" value={e[f]} readOnly={locked} onChange={(ev) => setEmp((xs) => xs.map((x, j) => (j === i ? { ...x, [f]: num(ev.target.value) } : x)))} /></td>
                    ))}
                    <td className="calc">{e.received - e.delivered}</td>
                    {(['price', 'broken'] as const).map((f) => (
                      <td key={f}><input inputMode="numeric" value={e[f]} readOnly={locked} onChange={(ev) => setEmp((xs) => xs.map((x, j) => (j === i ? { ...x, [f]: num(ev.target.value) } : x)))} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note">استلام = فراغة رجعت مع البضاعة · واصل = فراغة سُلّمت للمورد</p>
          </div>
          <div className="box">
            <h3>شاشات مرتبطة</h3>
            <div className="side">
              <button className="bv" onClick={() => sup ? go('statement', sup.id) : go('statement')}>كشف حساب</button>
              <button className="bv" onClick={() => go('vouchers')}>سند قيد / دفعة</button>
              <button className="bv" onClick={() => go('sale')}>عرض البيع</button>
              <button className="bv" onClick={() => go('receipts')}>بواقي الاستلام</button>
              <button className="bv" onClick={() => go('parties', 'supplier')}>ملف الموردين</button>
              <button className="bv" onClick={() => go('m', 'items')}>إدخال صنف</button>
              {editId && <button className="bv green" onClick={() => go('settle', editId)}>تسكير هذا الاستلام</button>}
              {editId && <button className="bv" onClick={() => go('receipt-sales', editId)}>عرض مبيعات الاستلام</button>}
            </div>
          </div>
          <div className="box totals">
            <div className="lbl">المجموع</div><MoneyInput readOnly value={subtotal} />
            <div className="lbl">نقل وعتالة</div><MoneyInput value={port} className="white" readOnly={locked} onChange={(v) => { setPortManual(true); setPorterage(v); }} />
            <div className="lbl">ثمن بلاستيك</div><MoneyInput readOnly value={plastic} />
            <div className="lbl">الصافي</div><div className="net">{cons ? <input readOnly value="يُحسب عند التسكير" /> : <MoneyInput readOnly value={net} />}</div>
            <div className="lbl">دفعة</div><MoneyInput value={payment} className="white" readOnly={locked} onChange={setPayment} />
            <div className="lbl">شرح</div><input className="white" value={note} readOnly={locked} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
      </div>

      <div className="bar">
        <button className="bv green" onClick={save} disabled={busy || locked}>حفظ (F9)</button>
        <button className="bv" onClick={() => (editId ? go('receipt') : reset())}>جديد</button>
        <button className="bv" onClick={() => go('receipt', Math.max(1, no - 1))}>◀ السابق</button>
        <button className="bv" onClick={() => go('receipt', no + 1)}>التالي ▶</button>
        <button className="bv" onClick={async () => setList(list ? null : await api.get(`/api/receipts?date=${date}`))}>ف.اليوم</button>
        {editId && !locked && can(user, 'accountant') && <button className="bv maroon" onClick={() => setAsk(true)}>حذف</button>}
        <span className="grow" />
        <button className="bv maroon" onClick={() => go('menu')}>خروج</button>
      </div>

      {list && (
        <div className="box" style={{ marginTop: 10 }}>
          <h3>استلامات {showDate(date)}</h3>
          <div className="scroll">
            <table className="grid">
              <thead><tr><th>رقم</th><th>المورد</th><th>النوع</th><th>الأصناف</th><th>رقم النقلة</th><th>الحالة</th></tr></thead>
              <tbody>
                {list.length === 0 && <tr><td className="t" colSpan={6}>لا يوجد استلامات بهذا التاريخ.</td></tr>}
                {list.map((r) => (
                  <tr key={r.id} className="click" onClick={() => { setList(null); go('receipt', r.id); }}>
                    <td className="calc">{r.id}</td><td className="t">{r.supplier_name}</td><td className="t">{r.type === 'consignment' ? 'أمانة' : 'شراء'}</td>
                    <td className="calc">{r.line_count}</td><td className="calc">{r.truck_no}</td>
                    <td className="t"><span className={'status ' + r.status}>{r.status === 'open' ? 'مفتوح' : 'مسكّر'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {ask && <Confirm text={`حذف الاستلام رقم ${editId}؟`} onYes={remove} onNo={() => setAsk(false)} />}
    </Win>
  );
}
