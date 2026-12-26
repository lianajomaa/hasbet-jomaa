import { useCallback, useEffect, useState } from 'react';
import { amountInWords, api, fmt, num, showDate, todayISO } from '../lib';
import { go, useAuth, useBoot, useToast } from '../ui';
import { Btn, DWin, L, MsgBox, NumIn, PrintPreview, RO, useKey } from '../delphi';
import { can } from '../lib';

/** تسكير الاستلام (photos 56 57) */
export default function Settle({ id }: { id?: string }) {
  const { boot } = useBoot();
  const { user } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<'receipt' | 'bazaar'>('receipt');
  const [rid, setRid] = useState(id ?? '');
  const [bz, setBz] = useState<number | ''>('');
  const [bzList, setBzList] = useState<any[]>([]);
  const [p, setP] = useState<any>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [transport, setTransport] = useState<number | null>(null);
  const [plastic, setPlastic] = useState<number | null>(null);
  const [carton, setCarton] = useState<number | null>(null);
  const [ask, setAsk] = useState<null | 'settle' | 'unsettle'>(null);
  const [print, setPrint] = useState(false);

  const load = useCallback(async (no = rid, o: Record<string, number | null> = {}) => {
    if (!num(no)) return;
    const q = new URLSearchParams();
    Object.entries(o).forEach(([k, v]) => { if (v !== null && v !== undefined) q.set(k, String(v)); });
    try { setP(await api.get(`/api/receipts/${num(no)}/settlement?${q}`)); } catch (e) { toast((e as Error).message, true); setP(null); }
  }, [rid, toast]);

  useEffect(() => { if (id) load(id); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!p) return;
    const t = setTimeout(() => load(String(p.receipt_id), { commission_rate: rate, transport, plastic, carton }), 250);
    return () => clearTimeout(t);
  }, [rate, transport, plastic, carton]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (mode === 'bazaar' && bz) api.get<any[]>(`/api/receipts?status=open`).then((r) => setBzList(r.filter((x) => x.bazaar_id === bz)));
  }, [mode, bz]);

  const go2 = () => { setRate(null); setTransport(null); setPlastic(null); setCarton(null); load(rid); };
  const closed = p?.status === 'closed';
  const cons = p?.type === 'consignment';

  const doSettle = async () => {
    setAsk(null);
    try {
      await api.post(`/api/receipts/${p.receipt_id}/settle`, { date: todayISO(), commission_rate: p.commission_rate, transport: p.transport, plastic: p.plastic, carton: p.carton });
      toast(`تم تسكير الاستلام ${p.receipt_id}`); load(String(p.receipt_id));
    } catch (e) { toast((e as Error).message, true); }
  };
  const doUnsettle = async () => {
    setAsk(null);
    try { await api.post(`/api/receipts/${p.receipt_id}/unsettle`); toast(`تم إلغاء تسكير الاستلام ${p.receipt_id}`); go2(); } catch (e) { toast((e as Error).message, true); }
  };
  // like the old program (batch 2 photo 17): تسكير before everything is sold shows the error straight away
  const askSettle = () => {
    if (!p || closed) return;
    if (!p.all_sold) { toast('الكمية المباعة لاتساوي الكمية المستلمة', true); return; }
    setAsk('settle');
  };
  useKey('F9', askSettle);

  return (
    <DWin title="تسكير الاستلام" width={1250}>
      {/* ---------- header ---------- */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 300px', gap: 8, alignItems: 'stretch' }}>
        <div className="d-panel" style={{ display: 'grid', gap: 3, background: 'var(--d-navy2)', borderColor: '#6f86c7' }}>
          <div className="d-row"><L w={110}>التاريخ</L><RO v={p ? showDate(p.date) : ''} w={110} /><L w={110}>إسم المورد</L><RO v={p?.supplier_name ?? ''} /></div>
          <div className="d-row"><L w={110}>رقم الاستلام</L><RO v={p?.receipt_id ?? ''} w={110} big /><L w={110}>وضع الاستلام</L>
            <RO v={p ? (closed ? 'مسكر' : 'غير مسكر') : ''} w={110} /><L w={70}>صافي</L><RO v={p?.sales ?? 0} n /></div>
          <div className="d-row"><L w={110}>نوع الاستلام</L><RO v={p ? (cons ? 'امانة' : 'شراء') : ''} w={110} /><L w={110}>تاريخ التسكير</L>
            <RO v={p?.settled_at ? showDate(String(p.settled_at).slice(0, 10)) : ''} w={110} /><L w={70}>قائم</L><RO v={p?.sales ?? 0} n /></div>
        </div>
        <div style={{ background: '#e040c8', padding: '12px 14px', display: 'grid', gap: 14, alignContent: 'center', border: '2px outset #f6a6ec' }}>
          <label className="d-lbl" style={{ background: 'var(--d-navy)', color: '#fff', display: 'flex', gap: 8 }}><input type="radio" checked={mode === 'receipt'} onChange={() => setMode('receipt')} />استلام</label>
          <label className="d-lbl" style={{ background: 'var(--d-navy)', color: '#fff', display: 'flex', gap: 8 }}><input type="radio" checked={mode === 'bazaar'} onChange={() => setMode('bazaar')} />بازار</label>
        </div>
        <div className="d-panel" style={{ display: 'grid', gap: 8, alignContent: 'center', background: 'var(--d-navy2)' }}>
          {mode === 'receipt' ? (
            <div className="d-row"><L w={110}>رقم الاستلام</L><input className="d-in num" autoFocus style={{ width: 110 }} value={rid} onChange={(e) => setRid(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') go2(); }} /></div>
          ) : (
            <div className="d-row"><L w={70}>بازار</L>
              <select className="d-sel" value={bz} onChange={(e) => setBz(e.target.value ? +e.target.value : '')}><option value="" />{boot.bazaars.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              <select className="d-sel" style={{ width: 120 }} value={rid} onChange={(e) => setRid(e.target.value)}><option value="" />{bzList.map((r) => <option key={r.id} value={r.id}>{r.id} {r.supplier_name}</option>)}</select>
            </div>
          )}
          <Btn c="maroon" style={{ height: 36, fontSize: 16 }} onClick={go2}>متابعة</Btn>
        </div>
      </div>

      {/* ---------- body ---------- */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 330px', gap: 8 }}>
        <div style={{ display: 'grid', gridTemplateRows: '1fr auto', gap: 6 }}>
          <div className="d-gridwrap" style={{ height: 'calc(100vh - 470px)', minHeight: 180 }}>
            <table className="d-grid">
              <thead><tr><th style={{ width: 16 }} /><th>اسم الصنف</th><th>التعبئة</th><th>كمية</th><th>وزن صافي</th><th>السعر</th><th>مجموع</th><th>السبب</th></tr></thead>
              <tbody>{(p?.sales_lines ?? []).map((l: any, k: number) => (
                <tr key={k} className="click" onDoubleClick={() => go('sale', l.sale_id)} title={`فاتورة ${l.sale_id} — ${showDate(l.date)}`}>
                  <td className="ind" /><td className="t">{l.item_name}</td><td className="t">{l.packaging_name}</td><td className="n">{fmt(l.qty)}</td>
                  <td className="n">{fmt(l.net_weight)}</td><td className="n">{fmt(l.price)}</td><td className="n">{fmt(l.total)}</td><td className="t">{l.type === 'return' ? 'مرتجع' : l.reason || 'مبيع'}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <div className="d-gridwrap" style={{ height: 150 }}>
            <table className="d-grid">
              <thead><tr><th style={{ width: 16 }} /><th>اسم الصنف</th><th>تعبئة</th><th>كمية مستلمة</th><th>كمية مباعة</th><th>وزن مستلم</th><th>وزن مباع</th></tr></thead>
              <tbody>{(p?.lines ?? []).map((l: any) => (
                <tr key={l.id}><td className="ind">◀</td><td className="t">{l.item_name}</td><td className="t">{l.packaging_name}</td><td className="n">{fmt(l.qty)}</td>
                  <td className="n">{fmt(l.sold_qty)}</td><td className="n">{l.weight ? fmt(l.weight) : ''}</td><td className="n">{fmt(l.sold_weight)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateRows: '1fr auto', gap: 8 }}>
          <div className="d-panel" style={{ background: 'linear-gradient(#d8f1f6, #2a8fb0)', display: 'grid', gap: 4, alignContent: 'start' }}>
            <div className="d-row"><L c="maroon" w={150}>تأكيد المجموع</L><RO v={p?.sales ?? 0} n /></div>
            <div className="d-row"><L c="blue" w={95}>العمولة %</L><NumIn value={p?.commission_rate ?? 0} onChange={setRate} w={52} readOnly={!p || closed} /><RO v={p?.commission ?? 0} n /></div>
            <div className="d-row"><L c="maroon" w={150}>نقل</L><NumIn value={p?.transport ?? 0} onChange={setTransport} readOnly={!p || closed} /></div>
            <div className="d-row"><L c="maroon" w={150}>عتالة</L><RO v={p?.porterage ?? 0} n /></div>
            <div className="d-row"><L c="maroon" w={150}>كلفة بلاستيك</L><NumIn value={p?.plastic ?? 0} onChange={setPlastic} readOnly={!p || closed} /></div>
            <div className="d-row"><L c="maroon" w={150}>ثمن كرتون</L><NumIn value={p?.carton ?? 0} onChange={setCarton} readOnly={!p || closed} /></div>
            <div className="d-row"><L c="maroon" w={150} style={{ background: '#222', color: '#c33' }}>المجموع الصافي</L><RO v={p?.net ?? 0} n big /></div>
            {p && !cons && (
              <div className="d-panel" style={{ display: 'grid', gap: 4, background: '#cfe3ea' }}>
                <div className="d-row"><L w={150} style={{ background: '#222', color: '#c33' }}>كلفة البضاعة</L><RO v={p.cost ?? 0} n style={{ color: '#8b1a3a' }} /></div>
                <div className="d-row"><L w={150} style={{ background: '#f3d34a', color: '#8b1a3a' }}>{(p.profit ?? 0) < 0 ? 'خسارة' : 'ربح'}</L><RO v={Math.abs(p.profit ?? 0)} n style={{ color: '#8b1a3a' }} /></div>
              </div>
            )}
            {p && !p.all_sold && !closed && <div className="d-hint" style={{ color: '#c0182c' }}>الكمية المباعة لاتساوي الكمية المستلمة — لا يمكن التسكير بعد</div>}
          </div>
          <div style={{ background: 'var(--d-navy2)', padding: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <Btn c="maroon" onClick={() => setPrint(true)} disabled={!p}>استعراض</Btn>
            <Btn c="maroon" onClick={() => setPrint(true)} disabled={!p}>طباعة</Btn>
            <Btn c="maroon" onClick={askSettle} disabled={!p || closed || !can(user, 'accountant')}>تسكير</Btn>
            <Btn c="maroon" onClick={() => setAsk('unsettle')} disabled={!p || !closed || !can(user, 'admin')}>الغاء التسكير</Btn>
            <Btn c="maroon" style={{ gridColumn: 'span 2' }} onClick={() => go('menu')}>خروج</Btn>
          </div>
        </div>
      </div>

      {ask === 'settle' && <MsgBox text={`تسكير الاستلام ${p.receipt_id} — المجموع الصافي ${fmt(p.net)} ؟`} onYes={doSettle} onNo={() => setAsk(null)} />}
      {ask === 'unsettle' && <MsgBox text={`إلغاء تسكير الاستلام ${p.receipt_id} ؟`} onYes={doUnsettle} onNo={() => setAsk(null)} />}
      {print && p && (
        <PrintPreview onClose={() => setPrint(false)}>
          <div className="hdr"><span>{boot.settings.shop_name}</span><span>التاريخ: {showDate(p.settled_at ? String(p.settled_at).slice(0, 10) : todayISO())}</span></div>
          <h1>فاتورة شراء رقم 0/{p.receipt_id}</h1>
          <div className="hdr"><span>السيد {p.supplier_name} المحترم</span><span>استلام رقم {p.receipt_id} تاريخ {showDate(p.date)}</span></div>
          <table>
            <thead><tr><th>اسم الصنف</th><th>التعبئة</th><th className="n">كمية</th><th className="n">وزن صافي</th><th className="n">السعر</th><th className="n">مجموع</th></tr></thead>
            <tbody>
              {p.sales_lines.map((l: any, k: number) => (
                <tr key={k}><td>{l.item_name}</td><td>{l.packaging_name}</td><td className="n">{fmt(l.qty)}</td><td className="n">{fmt(l.net_weight)}</td><td className="n">{fmt(l.price)}</td><td className="n">{fmt(l.total)}</td></tr>
              ))}
              <tr className="sub"><td colSpan={5}>المجموع</td><td className="n">{fmt(p.sales)}</td></tr>
              <tr><td colSpan={5}>العمولة {p.commission_rate}%</td><td className="n">{fmt(-p.commission)}</td></tr>
              {p.transport ? <tr><td colSpan={5}>نقل</td><td className="n">{fmt(-p.transport)}</td></tr> : null}
              {p.porterage ? <tr><td colSpan={5}>عتالة</td><td className="n">{fmt(-p.porterage)}</td></tr> : null}
              {p.plastic ? <tr><td colSpan={5}>كلفة بلاستيك</td><td className="n">{fmt(-p.plastic)}</td></tr> : null}
              {p.carton ? <tr><td colSpan={5}>ثمن كرتون</td><td className="n">{fmt(-p.carton)}</td></tr> : null}
              <tr className="tot"><td colSpan={5}>المجموع الصافي</td><td className="n">{fmt(p.net)}</td></tr>
              {!cons && <tr><td colSpan={5}>قيمة الشراء</td><td className="n">{fmt(p.cost)}</td></tr>}
              {!cons && <tr className="sub"><td colSpan={5}>النتيجة للفاتورة: {p.profit < 0 ? 'خسارة' : 'ربح'}</td><td className="n">{fmt(Math.abs(p.profit))}</td></tr>}
            </tbody>
          </table>
          <div className="words">{amountInWords(p.net)}</div>
        </PrintPreview>
      )}
    </DWin>
  );
}

