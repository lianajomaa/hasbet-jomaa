import { Fragment, useEffect, useState } from 'react';
import { api, showDate } from '../lib';
import { go, useBoot, useToast } from '../ui';
import { Btn, PrintPreview } from '../delphi';
import Menu from './Menu';

/**
 * طباعة فواتير موردين (photos 22–25): tick the receipts (اختيار الكل / تحرير الكل),
 * then متابعة/استعراض (preview) or متابعة/طباعة (print; they are then marked as printed).
 */
export default function SupInv() {
  const { boot } = useBoot();
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [all, setAll] = useState(false);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [pages, setPages] = useState<any[] | null>(null);
  const load = () => api.get<any[]>('/api/receipts').then((r) => setRows(r.filter((x) => all || !x.printed).sort((a, b) => a.id - b.id)));
  useEffect(() => { load(); }, [all]); // eslint-disable-line react-hooks/exhaustive-deps

  const go2 = async (printIt: boolean) => {
    const ids = rows.filter((r) => sel.has(r.id)).map((r) => r.id);
    if (!ids.length) { toast('اختر استلاماً واحداً على الأقل', true); return; }
    try {
      const ps = await Promise.all(ids.map((id) => api.get<any>(`/api/receipts/${id}/settlement`)));
      const recs = await Promise.all(ids.map((id) => api.get<any>(`/api/receipts/${id}`)));
      setPages(ps.map((p, k) => ({ ...p, receipt: recs[k] })));
      if (printIt) {
        await api.post('/api/receipts-printed', { ids });
        setTimeout(() => window.print(), 400);
        setSel(new Set()); load();
      }
    } catch (e) { toast((e as Error).message, true); }
  };

  return (
    <>
      <Menu />
      <div className="d-modal-back" style={{ background: 'rgba(0,0,0,.15)' }}>
        <div className="d-dialog" style={{ width: 'min(560px, 100%)', background: '#fff', border: '2px solid #0b2a9a' }}>
          <div className="d-row" style={{ justifyContent: 'space-between' }}>
            <Btn onClick={() => setSel(new Set())} style={{ fontSize: 16 }}>تحرير الكل</Btn>
            <Btn onClick={() => setSel(new Set(rows.map((r) => r.id)))} style={{ fontSize: 16 }}>إختيار الكل</Btn>
          </div>
          <div style={{ maxHeight: '58vh', overflow: 'auto', border: '2px inset #ddd', padding: '4px 10px' }}>
            {rows.map((r) => (
              <label key={r.id} style={{ display: 'flex', gap: 12, alignItems: 'center', font: '700 17px var(--d-f)', color: '#0b2a9a', cursor: 'pointer', padding: '1px 0' }}>
                <input type="checkbox" checked={sel.has(r.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} />
                <span style={{ width: 60, direction: 'ltr', textAlign: 'right' }}>{r.id}</span>
                <span>{r.supplier_name}</span>
                <span style={{ marginInlineStart: 'auto', fontSize: 12, color: '#555' }}>{showDate(r.date)} · {r.type === 'purchase' ? 'شراء' : 'أمانة'}{r.status === 'closed' ? '' : ' · غير مسكر'}</span>
              </label>
            ))}
            {!rows.length && <div style={{ padding: 10, color: '#555' }}>لا يوجد استلامات غير مطبوعة</div>}
          </div>
          <label className="d-radio" style={{ color: '#0b2a9a' }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />عرض المطبوعة أيضاً</label>
          <div className="d-row" style={{ justifyContent: 'center' }}>
            <Btn c="blue" onClick={() => go2(false)}>متابعة/استعراض</Btn>
            <Btn c="blue" onClick={() => go2(true)}>متابعة/طباعة</Btn>
            <Btn c="maroon" onClick={() => go('menu')}>خروج</Btn>
          </div>
        </div>
      </div>
      {pages && (
        <PrintPreview onClose={() => setPages(null)}>
          {pages.map((p, k) => <InvoicePage key={p.receipt_id} p={p} shop={boot.settings.shop_name} brk={k > 0} />)}
        </PrintPreview>
      )}
    </>
  );
}

/** one supplier invoice, laid out like the old printout (batch 2 photo 25):
 *  تاريخ / رقم الاستلام top left, السيد/السادة on the right, the lines without a title row,
 *  the totals as a small block on the left (المجموع · العمولة · نقل · عتالة · المجموع الصافي · قيمة الشراء · النتيجة للفاتورة),
 *  دفعة نقدية : ( … ) on the right; numbers without separators */
function InvoicePage({ p, brk }: { p: any; shop?: string; brk?: boolean }) {
  const cons = p.type === 'consignment';
  const n0 = (v: number | null | undefined) => String(Math.round(v ?? 0));
  const q = (v: number | null | undefined) => String(+Number(v ?? 0).toFixed(3));
  const avg = (l: any) => (l.sold_weight > 0 ? l.sales / l.sold_weight : l.sold_qty ? l.sales / l.sold_qty : 0);
  const T = (label: string, v: number | null | undefined) => <tr><td>{label}</td><td className="n">{n0(v)}</td></tr>;
  return (
    <div style={brk ? { breakBefore: 'page', marginTop: 30 } : { marginTop: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <table className="si"><tbody>
          <tr><td>تاريخ الاستلام :</td><td className="n">{showDate(p.date)}</td></tr>
          <tr><td>رقم الاستلام :</td><td className="n">{p.receipt_id}</td></tr>
        </tbody></table>
      </div>
      <div style={{ margin: '40px 0 24px', fontWeight: 700, fontSize: 14 }}>السيد/السادة : &nbsp; {p.supplier_name}</div>
      <table className="qr-plain">
        <tbody>
          {p.lines.map((l: any) => (
            <tr key={l.id}><td>{l.item_name}</td><td>{l.packaging_name ?? '='}</td><td className="n">{q(l.qty)}</td><td className="n">{q(l.sold_qty)}</td>
              <td className="n">{l.sold_weight ? q(l.sold_weight) : ''}</td><td className="n">{n0(avg(l))}</td><td className="n">{n0(l.sales)}</td></tr>
          ))}
        </tbody>
      </table>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 12 }}>
        <div style={{ fontWeight: 700, paddingTop: 40 }}>
          {p.payment ? <div>دفعة نقدية : &nbsp; ( {n0(p.payment)} )</div> : null}
          {p.status !== 'closed' && <div style={{ color: '#c0182c', marginTop: 6 }}>ملاحظة: الاستلام غير مسكر بعد</div>}
        </div>
        <table className="si"><tbody>
          {T('المجموع', p.sales)}
          {T(`العمولة${p.commission_rate ? ` ${p.commission_rate}%` : ''}`, p.commission)}
          {T('نقل', p.transport)}
          {T('عتالة', p.porterage)}
          {p.plastic ? T('كلفة بلاستيك', p.plastic) : null}
          {p.carton ? T('ثمن كرتون', p.carton) : null}
          <tr><td colSpan={2} style={{ height: 14 }} /></tr>
          {T('المجموع الصافي', p.net)}
          {!cons && (
            <Fragment>
              {T('قيمة الشراء', p.cost)}
              {T(`النتيجة للفاتورة : ${p.profit < 0 ? 'خسارة' : 'ربح'}`, Math.abs(p.profit ?? 0))}
            </Fragment>
          )}
        </tbody></table>
      </div>
    </div>
  );
}
