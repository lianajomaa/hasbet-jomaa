import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, fmt, num, showDate, todayISO, type Account } from '../lib';
import { go, useBoot, useToast } from '../ui';
import { AcctBox, Btn, DateIn, DWin, L, MsgBox, NavBar, nextField, NumIn, PrintPreview, QrHead, RO, useAccounts, useKey } from '../delphi';
import { emptiesFromLines, ItemCodeCell, PackCell, PackNameCell } from './common';

type Line = { key: number; id?: number; item_id: number | null; packaging_id: number | null; qty: string; weight: string; price: string; sold: number; soldW: number; soldV: number };
type Emp = { empty_type_id: number; name: string; received: number; delivered: number; broken: number; price: number };
let K = 1;
const blank = (pack: number | null = null): Line => ({ key: K++, item_id: null, packaging_id: pack, qty: '', weight: '', price: '', sold: 0, soldW: 0, soldV: 0 });
const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** استلام بضاعة (photos 05 06 21 22 39) */
export default function Receipt({ id }: { id?: string }) {
  const { boot } = useBoot();
  const toast = useToast();
  const { rows: accts, reload: reloadAccts } = useAccounts('party');
  const items = boot.items;
  const packs = boot.packaging;
  const itemOf = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const packOf = useMemo(() => new Map(packs.map((p) => [p.id, p])), [packs]);

  const [ids, setIds] = useState<number[]>([]);
  const [editId, setEditId] = useState<number | null>(null);
  const [status, setStatus] = useState('open');
  const [no, setNo] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState(nowTime());
  const [type, setType] = useState<'consignment' | 'purchase'>('consignment');
  const [sup, setSup] = useState<Account | null>(null);
  const [bal, setBal] = useState(0);
  const [supInv, setSupInv] = useState('');
  const [truck, setTruck] = useState('');
  const [bazaar, setBazaar] = useState<number | ''>('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [emp, setEmp] = useState<Emp[]>([]);
  const [transport, setTransport] = useState(0);
  const [tNote, setTNote] = useState('');
  const [payment, setPayment] = useState(0);
  const [pNote, setPNote] = useState('');
  const [cur, setCur] = useState(0);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pop, setPop] = useState<null | 'today' | 'search' | 'rest' | 'sales' | 'print'>(null);
  const [popRows, setPopRows] = useState<any[]>([]);
  const [findSup, setFindSup] = useState<Account | null>(null);
  const [findNo, setFindNo] = useState('');

  const [empManual, setEmpManual] = useState<Set<number>>(new Set()); // استلام column typed by hand
  // استلام (crates that came with the goods) = number of packages of each kind, unless typed by hand
  const autoEmp = emptiesFromLines(lines.filter((l) => l.item_id), packs, boot.empty_types);
  const autoKey = [...autoEmp.entries()].join('|');
  useEffect(() => {
    setEmp((x) => x.map((e) => (empManual.has(e.empty_type_id) ? e : { ...e, received: autoEmp.get(e.empty_type_id) ?? 0 })));
  }, [autoKey, empManual]); // eslint-disable-line react-hooks/exhaustive-deps
  const blankEmp = useCallback(() => boot.empty_types.map((e) => ({ empty_type_id: e.id, name: e.name, received: 0, delivered: 0, broken: 0, price: e.price })), [boot.empty_types]);
  const loadIds = () => api.get<number[]>('/api/nav/receipts').then(setIds);

  const reset = useCallback(async () => {
    setEditId(null); setStatus('open');
    setNo((await api.get<{ no: number }>('/api/receipts/next-no')).no);
    setDate(todayISO()); setTime(nowTime()); setType('consignment'); setSup(null); setSupInv(''); setTruck(''); setBazaar('');
    setEmpManual(new Set()); setLines([blank()]); setEmp(blankEmp()); setTransport(0); setTNote(''); setPayment(0); setPNote(''); setCur(0);
    setTimeout(() => document.getElementById('r-sup')?.focus(), 60);
  }, [blankEmp]);

  const load = useCallback(async (rid: number) => {
    try {
      const r = await api.get<any>(`/api/receipts/${rid}`);
      setEditId(r.id); setNo(r.id); setStatus(r.status); setDate(r.date); setTime(r.time ?? ''); setType(r.type);
      setSup(await api.get(`/api/accounts/${r.supplier_id}`)); setSupInv(r.supplier_invoice_no ?? ''); setTruck(r.truck_no ?? ''); setBazaar(r.bazaar_id ?? '');
      setLines([...r.lines.map((l: any) => ({ key: K++, id: l.id, item_id: l.item_id, packaging_id: l.packaging_id, qty: String(l.qty),
        weight: l.weight ? String(l.weight) : '', price: l.price ? String(l.price) : '', sold: l.sold ?? 0, soldW: l.sold_weight ?? 0, soldV: l.sold_value ?? 0 })), blank()]);
      setEmp(blankEmp().map((e) => {
        const m = r.empties.find((x: any) => x.empty_type_id === e.empty_type_id);
        return m ? { ...e, received: m.returned, delivered: m.given, broken: m.broken, price: m.price } : e;
      }));
      setEmpManual(new Set(r.empties.map((x: any) => x.empty_type_id))); setTransport(r.porterage); setTNote(r.transport_note ?? ''); setPayment(r.payment); setPNote(r.payment_note ?? ''); setCur(0);
    } catch (e) { toast((e as Error).message, true); }
  }, [blankEmp, toast]);

  useEffect(() => { loadIds(); if (id && /^\d+$/.test(id)) load(+id); else reset(); }, [id, load, reset]);
  useEffect(() => { if (sup) api.get<any>(`/api/accounts/${sup.id}/balance`).then((a) => setBal(a.balance)).catch(() => setBal(sup.balance ?? 0)); else setBal(0); }, [sup, editId]);

  const cons = type === 'consignment';
  // أمانة: weight and price may be typed (optional) but the total comes from the sales; شراء: total = (weight or qty) × price
  const showW = (l: Line) => (cons && !num(l.weight) ? l.soldW : num(l.weight));
  const total = (l: Line) => (cons ? l.soldV : (num(l.weight) > 0 ? num(l.weight) : num(l.qty)) * num(l.price));
  const showP = (l: Line) => (cons && !num(l.price) ? (l.soldW > 0 ? l.soldV / l.soldW : l.sold > 0 ? l.soldV / l.sold : 0) : num(l.price));
  const subtotal = lines.reduce((a, l) => a + total(l), 0);
  const plastic = emp.reduce((a, e) => a + e.broken * e.price, 0);
  const [setNet, setSetNet] = useState<number | null>(null);
  useEffect(() => {
    if (editId && type === 'consignment') api.get<any>(`/api/receipts/${editId}/settlement`).then((p) => setSetNet(p.net)).catch(() => setSetNet(null));
    else setSetNet(null);
  }, [editId, type, lines.length]);
  // شراء: المجموع + ثمن بلاستيك (no نقل وعتالة) ; أمانة: what the farmer gets after commission, نقل, عتالة (as at تسكير)
  const net = cons ? setNet ?? 0 : subtotal + plastic;
  const locked = status === 'closed';
  const empLeft = emp.reduce((a, e) => a + e.received - e.delivered, 0);

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
      const next = ls.map((l, j) => (j === i ? { ...l, ...patch } : l));
      if (i === next.length - 1 && (next[i].item_id || next[i].qty)) next.push(blank(next[i].packaging_id));
      return next;
    });
  const delLine = (i: number) => {
    if (lines[i]?.sold) { toast('لا يمكن حذف سطر بيع منه', true); return; }
    setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()]));
  };

  const save = async () => {
    if (busy || locked) { if (locked) toast('الاستلام مسكّر — افتح التسكير قبل التعديل', true); return; }
    if (!sup) { toast('اختر المورد أولاً', true); document.getElementById('r-sup')?.focus(); return; }
    const body = {
      date, time, type, supplier_id: sup.id, supplier_invoice_no: supInv, truck_no: truck, bazaar_id: bazaar || null,
      porterage: cons ? transport : 0, transport_note: cons ? tNote : '', payment, payment_note: pNote,
      lines: lines.filter((l) => l.item_id && num(l.qty)).map((l) => ({ id: l.id, item_id: l.item_id, packaging_id: l.packaging_id, qty: num(l.qty), weight: num(l.weight), price: num(l.price) })),
      empties: emp.map((e) => ({ empty_type_id: e.empty_type_id, received: e.received, delivered: e.delivered, broken: e.broken, price: e.price })),
    };
    setBusy(true);
    try {
      const r = editId ? await api.put(`/api/receipts/${editId}`, body) : await api.post('/api/receipts', body);
      toast(`تم حفظ الاستلام رقم ${r.id}`);
      await loadIds(); await load(r.id); reloadAccts();
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const remove = async () => {
    setAsk(false);
    try { await api.del(`/api/receipts/${editId}`); toast(`تم حذف الاستلام ${editId}`); await loadIds(); reset(); } catch (e) { toast((e as Error).message, true); }
  };
  useKey('F9', save);

  const pos = editId ? ids.indexOf(editId) : ids.length;
  const nav = (k: number) => { const t = ids[k]; if (t) load(t); };
  const openPop = async (p: typeof pop) => {
    if (p === 'today') setPopRows(await api.get(`/api/receipts?date=${date}`));
    if (p === 'sales' && editId) setPopRows(await api.get(`/api/receipts/${editId}/sales`));
    setPop(p);
  };
  const doSearch = async () => {
    if (findNo.trim()) { const n = num(findNo); if (n) { load(n); setFindNo(''); } return; }
    if (findSup) { setPopRows(await api.get(`/api/receipts?supplier_id=${findSup.id}`)); setPop('search'); }
  };

  return (
    <DWin title="استلام بضاعة">
      <div onKeyDown={(e) => nextField(e)} style={{ display: 'grid', gap: 6 }}>
        {/* ---------- header ---------- */}
        <div style={{ display: 'grid', gridTemplateColumns: 'auto auto 1fr', gap: 10, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={80}>الفرع</L><select className="d-sel" style={{ width: 110 }}><option>local</option></select>
              <L w={110}>نوع الاستلام</L><RO v={type === 'purchase' ? 2 : 1} w={50} /></div>
            <div className="d-row"><L w={80}>التاريخ</L><DateIn value={date} onChange={setDate} w={110} />
              <select className="d-sel" style={{ width: 110 }} value={type} disabled={locked || lines.some((l) => l.sold)} onChange={(e) => setType(e.target.value as never)}>
                <option value="consignment">أمانة</option><option value="purchase">شراء</option>
              </select>
              <L w={100}>رقم الاستلام</L><RO v={no} w={80} big /></div>
            <div className="d-row"><L w={80}>بازار</L>
              <select className="d-sel" style={{ width: 230 }} value={bazaar} onChange={(e) => setBazaar(e.target.value ? +e.target.value : '')}>
                <option value="" />{boot.bazaars.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <Btn c="maroon" onClick={reset} style={{ width: 90 }}>جديد</Btn></div>
            <div className="d-row"><Btn onClick={() => openPop('today')} style={{ width: 80 }}>ف.اليوم</Btn><L w={90}>إسم المورد</L>
              <div style={{ width: 260 }}><AcctBox id="r-sup" rows={accts} value={sup} onPick={setSup} title="لائحة الموردين" /></div></div>
          </div>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={110}>رقم ف.المورد</L><L w={110}>رقم النقلة</L></div>
            <div className="d-row"><input className="d-in num" style={{ width: 110 }} value={supInv} onChange={(e) => setSupInv(e.target.value)} />
              <input className="d-in num" style={{ width: 110 }} value={truck} onChange={(e) => setTruck(e.target.value)} title="رقم النقلة يكتب يدوياً — المزارع الذي ينزل في المحل بدون رقم" /></div>
            <div className="d-row"><L w={110}>الوقت</L><input className="d-in num" style={{ width: 110 }} value={time} onChange={(e) => setTime(e.target.value)} /></div>
            <div className="d-row"><L w={110}>العنوان</L><RO v={sup?.address ?? ''} w={220} /></div>
          </div>
          <div style={{ display: 'grid', gap: 3, justifyItems: 'end' }}>
            <div className="d-row"><L w={100}>اسم المورد</L><div style={{ width: 230 }}><AcctBox id="r-find" rows={accts} value={findSup} onPick={setFindSup} /></div></div>
            <div className="d-row"><L w={100}>رقم</L><input className="d-in num" style={{ width: 120 }} value={findNo} onChange={(e) => setFindNo(e.target.value)} placeholder="رقم الاستلام" />
              <Btn c="maroon" onClick={doSearch} style={{ width: 100 }}>بحث</Btn></div>
            <div className="d-row"><L w={100}>رقم الحساب</L><RO v={sup?.code ?? ''} w={150} big /></div>
            <div className="d-row"><L w={100}>رصيد</L><RO v={bal} n w={150} big /></div>
          </div>
        </div>

        {/* ---------- lines ---------- */}
        <div className="d-gridwrap" style={{ height: 'calc(100vh - 470px)', minHeight: 170 }}>
          <table className="d-grid">
            <thead><tr>
              <th style={{ width: 16 }} /><th style={{ width: 90 }}>رقم الصنف</th><th>إسم الصنف</th><th style={{ width: 50 }}>رقم</th><th style={{ width: 110 }}>التعبئة</th>
              <th style={{ width: 80 }}>الكمية</th><th style={{ width: 95 }}>الوزن/كلغ</th><th style={{ width: 100 }}>السعر</th><th style={{ width: 120 }}>إجمالي</th><th style={{ width: 90 }}>كمية مباعة</th>
            </tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key} className={i === cur ? 'cur' : ''} onFocus={() => setCur(i)}
                  onKeyDown={(e) => { if (e.ctrlKey && e.key === 'Delete') { e.preventDefault(); delLine(i); } }}>
                  <td className="ind">{i === cur ? '◀' : ''}</td>
                  <td><ItemCodeCell items={items} value={l.item_id} disabled={locked || l.sold > 0} onPick={(v) => setLine(i, { item_id: v })} /></td>
                  <td className="t">{l.item_id ? itemOf.get(l.item_id)?.name : ''}</td>
                  <td><PackCell packs={packs} value={l.packaging_id} disabled={locked} onPick={(v) => setLine(i, { packaging_id: v })} /></td>
                  <td><PackNameCell packs={packs} value={l.packaging_id} disabled={locked} onPick={(v) => setLine(i, { packaging_id: v })} /></td>
                  <td><input className="num" value={l.qty} disabled={locked} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                  {/* أمانة: الوزن والسعر are optional but can be typed (the grey hint = what the sales gave so far) */}
                  <td><input className="num" value={l.weight} disabled={locked} placeholder={cons && l.soldW ? fmt(l.soldW) : ''}
                    title={cons ? 'اختياري بالأمانة — الوزن المباع: ' + fmt(l.soldW) : undefined} onChange={(e) => setLine(i, { weight: e.target.value })} /></td>
                  <td><input className="num" value={l.price} disabled={locked} placeholder={cons && showP(l) ? fmt(showP(l)) : ''}
                    title={cons ? 'اختياري بالأمانة — معدل سعر المبيع: ' + fmt(showP(l)) : undefined} onChange={(e) => setLine(i, { price: e.target.value })} /></td>
                  <td className="n">{l.item_id || l.qty ? fmt(total(l)) : ''}</td>
                  <td className="n">{l.item_id ? fmt(l.sold) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* ---------- bottom ---------- */}
        <div style={{ display: 'grid', gridTemplateColumns: 'auto auto 1fr', gap: 8, alignItems: 'start' }}>
          {/* buttons (right) */}
          <div style={{ display: 'grid', gap: 4 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 118px)', gap: 3 }}>
              <Btn style={{ gridRow: 'span 2', whiteSpace: 'normal' }} onClick={() => go('cash')}>مقبوضات ومدفوعات</Btn>
              <Btn c="maroon" onClick={() => sup && go('stmt', sup.id)} disabled={!sup}>كشف حساب</Btn>
              <Btn disabled title="غير متوفرة">إدخال حركة فراغة</Btn><span />
              <Btn onClick={() => go('jv')}>سند قيد</Btn>
              <Btn disabled title="غير متوفرة">عرض حركة فراغة</Btn><span />
              <Btn onClick={() => go('items')}>إدخال صنف</Btn>
              <Btn onClick={() => go('customers')}>ملف الزبائن</Btn>
              <Btn onClick={() => setPop('rest')} disabled={!editId}>بواقي الاستلام</Btn>
              <Btn c="maroon" onClick={() => openPop('sales')} disabled={!editId}>عرض البيع</Btn>
            </div>
            <div className="d-row">
              <Btn c="blue" onClick={() => document.querySelector<HTMLInputElement>('.d-grid tbody input')?.focus()}>تعديل</Btn>
              <NavBar busy={busy} a={{
                first: ids.length ? () => nav(0) : undefined, prev: pos > 0 ? () => nav(pos - 1) : undefined,
                next: editId && pos < ids.length - 1 ? () => nav(pos + 1) : undefined, last: ids.length ? () => nav(ids.length - 1) : undefined,
                add: reset, del: editId && !locked ? () => setAsk(true) : undefined, post: locked ? undefined : save,
                cancel: () => (editId ? load(editId) : reset()),
              }} />
            </div>
            <div className="d-row">
              <Btn c="maroon" onClick={() => setPop('print')}>طباعة</Btn><Btn c="maroon" onClick={() => setPop('print')}>استعراض</Btn>
              <Btn c="maroon" onClick={() => go('menu')}>خروج</Btn>
              {locked && <span className="d-hint">مسكّر — للعرض فقط</span>}
            </div>
          </div>

          {/* empties (middle) */}
          <div style={{ display: 'grid', gap: 3 }}>
            <table className="d-mini">
              <thead><tr><th /><th>استلام</th><th>واصل</th><th>باقي</th><th>سعر</th><th>كسر</th></tr></thead>
              <tbody>
                {emp.map((e, k) => (
                  <tr key={e.empty_type_id}>
                    <td className="h">{e.name}</td>
                    {(['received', 'delivered'] as const).map((f) => (
                      <td key={f}><input value={e[f] || ''} disabled={locked} onChange={(ev) => {
                        if (f === 'received') setEmpManual((m) => new Set(m).add(e.empty_type_id));
                        setEmp((x) => x.map((y, j) => (j === k ? { ...y, [f]: num(ev.target.value) } : y)));
                      }} /></td>
                    ))}
                    <td className="c">{fmt(e.received - e.delivered)}</td>
                    <td><input value={e.price || ''} disabled={locked} onChange={(ev) => setEmp((x) => x.map((y, j) => (j === k ? { ...y, price: num(ev.target.value) } : y)))} /></td>
                    <td><input value={e.broken || ''} disabled={locked} onChange={(ev) => setEmp((x) => x.map((y, j) => (j === k ? { ...y, broken: num(ev.target.value) } : y)))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="d-row"><L c="blue" w={110}>مجموع بلاستيك</L><RO v={empLeft} n w={80} /></div>
            <div className="d-row"><L c="blue" w={110}>سعر الوحدة</L><RO v={emp.find((e) => e.received)?.price ?? 0} n w={80} /></div>
          </div>

          {/* totals (left) */}
          <div style={{ display: 'grid', gap: 3, justifyItems: 'end' }}>
            <div className="d-row"><L c="maroon" w={110}>المجموع</L><RO v={subtotal} n w={150} /></div>
            <div className="d-row"><L c="maroon" w={110}>نقل و عتالة</L><NumIn value={cons ? transport : 0} onChange={setTransport} w={150} readOnly={locked || !cons} /></div>
            {!cons && <div className="d-hint" style={{ fontSize: 11 }}>فاتورة شراء نقدية: بدون نقل وعتالة</div>}
            <div className="d-row"><L w={60}>شرح</L><input className="d-in" style={{ width: 200 }} value={cons ? tNote : ''} disabled={locked || !cons} onChange={(e) => setTNote(e.target.value)} /></div>
            <div className="d-row"><L c="blue" w={110}>ثمن بلاستيك</L><RO v={plastic} n w={150} /></div>
            <div className="d-row" title={cons ? 'أمانة: الصافي للمورد = المبيع − العمولة − نقل وعتالة − عتالة الطرد − بلاستيك (كما في التسكير)' : 'المجموع + ثمن بلاستيك'}>
              <L c="maroon" w={110}>الصافي</L><RO v={net} n w={150} big /></div>
            {cons && <div className="d-hint" style={{ fontSize: 11 }}>أمانة: الوزن والسعر اختياريان — الصافي من المبيع بعد العمولة والعتالة</div>}
            <div className="d-row"><L c="maroon" w={110}>دفعة</L><NumIn value={payment} onChange={setPayment} w={150} readOnly={locked} /></div>
            <div className="d-row"><L w={60}>شرح</L><input className="d-in" style={{ width: 200 }} value={pNote} disabled={locked} onChange={(e) => setPNote(e.target.value)} /></div>
          </div>
        </div>
      </div>

      {ask && <MsgBox text={`حذف الاستلام رقم ${editId} ؟`} onYes={remove} onNo={() => setAsk(false)} />}
      {(pop === 'today' || pop === 'search') && (
        <Popup title={pop === 'today' ? `استلامات ${showDate(date)}` : 'استلامات المورد'} onClose={() => setPop(null)}>
          <table className="d-grid"><thead><tr><th>رقم</th><th>التاريخ</th><th>المورد</th><th>النوع</th><th>الصافي</th><th>الوضع</th></tr></thead>
            <tbody>{popRows.map((r) => (
              <tr key={r.id} className="click" onClick={() => { setPop(null); load(r.id); }}>
                <td className="n">{r.id}</td><td className="n">{showDate(r.date)}</td><td className="t">{r.supplier_name}</td><td className="t">{r.type === 'purchase' ? 'شراء' : 'أمانة'}</td>
                <td className="n">{fmt(r.net)}</td><td className="t">{r.status === 'closed' ? 'مسكر' : 'غير مسكر'}</td></tr>
            ))}{!popRows.length && <tr><td className="t" colSpan={6}>لا يوجد</td></tr>}</tbody></table>
        </Popup>
      )}
      {pop === 'rest' && (
        <Popup title={`بواقي الاستلام ${no}`} onClose={() => setPop(null)}>
          <table className="d-grid"><thead><tr><th>إسم الصنف</th><th>التعبئة</th><th>الكمية</th><th>مباع</th><th>الباقي</th></tr></thead>
            <tbody>{lines.filter((l) => l.item_id).map((l) => (
              <tr key={l.key}><td className="t">{itemOf.get(l.item_id!)?.name}</td><td className="t">{packOf.get(l.packaging_id ?? 0)?.name}</td>
                <td className="n">{fmt(num(l.qty))}</td><td className="n">{fmt(l.sold)}</td><td className="n">{fmt(num(l.qty) - l.sold)}</td></tr>
            ))}</tbody></table>
        </Popup>
      )}
      {pop === 'sales' && (
        <Popup title={`مبيع الاستلام ${no}`} onClose={() => setPop(null)}>
          <table className="d-grid"><thead><tr><th>فاتورة</th><th>التاريخ</th><th>الزبون</th><th>الصنف</th><th>الكمية</th><th>صافي</th><th>السعر</th><th>إجمالي</th></tr></thead>
            <tbody>{popRows.map((r, k) => (
              <tr key={k} className="click" onClick={() => go('sale', r.sale_id)}><td className="n">{r.sale_id}</td><td className="n">{showDate(r.date)}</td><td className="t">{r.customer}</td>
                <td className="t">{r.item_name}</td><td className="n">{fmt(r.qty)}</td><td className="n">{fmt(r.net_weight)}</td><td className="n">{fmt(r.price)}</td><td className="n">{fmt(r.total)}</td></tr>
            ))}{!popRows.length && <tr><td className="t" colSpan={8}>لا يوجد مبيع</td></tr>}</tbody></table>
        </Popup>
      )}
      {pop === 'print' && (
        <PrintPreview onClose={() => setPop(null)}>
          <QrHead shop={boot.settings.shop_name} title={type === 'purchase' ? 'فاتورة شراء' : 'استلام بضاعة - أمانة'}
            right={<>رقم الاستلام: {no} &nbsp; التاريخ: {showDate(date)}</>}
            left={<><span>المورد: {sup?.name} ({sup?.code})</span><span>رقم النقلة: {truck}</span></>} />
          <table>
            <thead><tr><th>رقم الصنف</th><th>إسم الصنف</th><th>التعبئة</th><th className="n">الكمية</th><th className="n">الوزن</th><th className="n">السعر</th><th className="n">إجمالي</th></tr></thead>
            <tbody>
              {lines.filter((l) => l.item_id).map((l) => (
                <tr key={l.key}><td>{itemOf.get(l.item_id!)?.code}</td><td>{itemOf.get(l.item_id!)?.name}</td><td>{packOf.get(l.packaging_id ?? 0)?.name}</td>
                  <td className="n">{fmt(num(l.qty))}</td><td className="n">{fmt(showW(l))}</td><td className="n">{fmt(showP(l))}</td><td className="n">{fmt(total(l))}</td></tr>
              ))}
              <tr className="sub"><td colSpan={6}>المجموع</td><td className="n">{fmt(subtotal)}</td></tr>
              {transport ? <tr><td colSpan={6}>نقل و عتالة {tNote}</td><td className="n">{fmt(transport)}</td></tr> : null}
              {plastic ? <tr><td colSpan={6}>ثمن بلاستيك</td><td className="n">{fmt(plastic)}</td></tr> : null}
              <tr className="tot"><td colSpan={6}>الصافي</td><td className="n">{fmt(net)}</td></tr>
              {payment ? <tr><td colSpan={6}>دفعة {pNote}</td><td className="n">{fmt(payment)}</td></tr> : null}
            </tbody>
          </table>
        </PrintPreview>
      )}
    </DWin>
  );
}

export function Popup({ title, children, onClose, width = 760 }: { title: string; children: React.ReactNode; onClose: () => void; width?: number }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return (
    <div className="d-modal-back" onMouseDown={onClose}>
      <div className="d-win" style={{ width: `min(${width}px, 100%)` }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="d-title"><img src="/logo.svg" alt="" /><div className="t">{title}</div><span className="ctl x" onClick={onClose}>&#10005;</span></div>
        <div className="d-body"><div className="d-gridwrap" style={{ maxHeight: '65vh' }}>{children}</div></div>
      </div>
    </div>
  );
}
