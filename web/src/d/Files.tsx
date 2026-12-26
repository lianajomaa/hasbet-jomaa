import { useEffect, useMemo, useState } from 'react';
import { api, fmt, num, type Account, type Region } from '../lib';
import { go, useBoot, useToast } from '../ui';
import { Btn, DWin, L, Lookup, MsgBox, NavBar, nextField, PrintPreview, QrHead, RO, accItems, useKey } from '../delphi';

/* ============================================================================
   Grid files: ادخال الأصناف (04), ملف المناطق (08), Form103 ملف وحدات التعبئة (59)
   ============================================================================ */
type Col = { k: string; t: string; w?: number; n?: boolean; italic?: boolean };
const FILES: Record<string, { title: string; table: string; cols: Col[]; sort: (a: any, b: any) => number; width: number }> = {
  items: {
    title: 'ادخال الأصناف', table: 'items', width: 760,
    cols: [{ k: 'code', t: 'رقم الصنف', w: 110 }, { k: 'name', t: 'اسم الصنف', w: 300 }, { k: 'min_qty', t: 'أصغر كمية مقبولة', w: 130, n: true }],
    sort: (a, b) => String(a.code).localeCompare(String(b.code)),
  },
  regions: {
    title: 'ملف المناطق', table: 'regions', width: 900,
    cols: [{ k: 'code', t: 'رمز', w: 70, italic: true }, { k: 'name', t: 'إسم المنطقة', w: 220 }, { k: 'seller', t: 'البائع', w: 140 },
      { k: 'day', t: 'اليوم', w: 90 }, { k: 'branch', t: 'الفرع', w: 90 }, { k: 'category', t: 'الفئة', w: 70, n: true }],
    sort: (a, b) => String(a.code).localeCompare(String(b.code)),
  },
  packaging: {
    title: 'Form103', table: 'packaging', width: 820,
    cols: [{ k: 'id', t: 'رقم وحدة التعبئة', w: 120, n: true, italic: true }, { k: 'name', t: 'إسم وحدة التعبئة', w: 220 }, { k: 'tare', t: 'حسم/كلغ', w: 90, n: true },
      { k: 'price', t: 'السعر', w: 110, n: true }, { k: 'porterage', t: 'عتالة', w: 110, n: true }],
    sort: (a, b) => a.id - b.id,
  },
};

export function GridFile({ which }: { which: string }) {
  const def = FILES[which] ?? FILES.items;
  const { boot, reload } = useBoot();
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [cur, setCur] = useState(0);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [del, setDel] = useState(false);
  const [print, setPrint] = useState(false);
  const load = () => api.get<any[]>(`/api/master/${def.table}`).then((r) => setRows([...r].sort(def.sort)));
  useEffect(() => { load(); }, [which]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveCell = async (row: any, k: string, v: string, n?: boolean) => {
    const val = n ? num(v) : v;
    if (String(row[k] ?? '') === String(val)) return;
    try { await api.put(`/api/master/${def.table}/${row.id}`, { [k]: val }); await load(); reload(); } catch (e) { toast((e as Error).message, true); load(); }
  };
  const add = async () => {
    if (!draft) return;
    const body: Record<string, unknown> = {};
    def.cols.forEach((c) => { if (c.k !== 'id' && draft[c.k] !== undefined) body[c.k] = c.n ? num(draft[c.k]) : draft[c.k]; });
    if (!String(body.name ?? '').trim()) { toast('الاسم مطلوب', true); return; }
    if (which === 'items' && !String(body.code ?? '').trim()) { toast('رقم الصنف مطلوب', true); return; }
    if (which === 'regions' && !String(body.code ?? '').trim()) { toast('الرمز مطلوب', true); return; }
    try { await api.post(`/api/master/${def.table}`, body); setDraft(null); await load(); reload(); toast('تمت الإضافة'); } catch (e) { toast((e as Error).message, true); }
  };
  const remove = async () => {
    setDel(false);
    const r = rows[cur];
    if (!r) return;
    try { await api.del(`/api/master/${def.table}/${r.id}`); await load(); reload(); toast('تم الحذف'); } catch (e) { toast((e as Error).message, true); }
  };
  useKey('F9', add);
  const newRow = () => { setDraft(which === 'regions' ? { branch: 'local' } : which === 'items' ? { min_qty: '1' } : {}); setTimeout(() => document.querySelector<HTMLInputElement>('#gf-new input')?.focus(), 30); };

  return (
    <DWin title={def.title} width={def.width}>
      <div className="d-gridwrap" style={{ height: 'calc(100vh - 150px)', minHeight: 360 }} onKeyDown={(e) => nextField(e)}>
        <table className="d-grid">
          <thead><tr><th style={{ width: 16 }} />{def.cols.map((c) => <th key={c.k} style={{ width: c.w }}>{c.t}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className={i === cur ? 'cur' : ''} onClick={() => setCur(i)}>
                <td className="ind">{i === cur ? '◀' : ''}</td>
                {def.cols.map((c) => (
                  <td key={c.k}>
                    {c.k === 'id' ? <span className="t" style={{ fontStyle: 'italic', padding: '0 5px' }}>{r.id}</span> : (
                      <input className={c.n ? 'num' : ''} style={c.italic ? { fontStyle: 'italic' } : undefined} defaultValue={r[c.k] ?? ''}
                        key={r.id + c.k + String(r[c.k])} onFocus={() => setCur(i)} onBlur={(e) => saveCell(r, c.k, e.target.value, c.n)} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
            {draft && (
              <tr id="gf-new" className="cur">
                <td className="ind">*</td>
                {def.cols.map((c) => (
                  <td key={c.k}>{c.k === 'id' ? null : (
                    <input className={c.n ? 'num' : ''} value={draft[c.k] ?? ''} onChange={(e) => setDraft({ ...draft, [c.k]: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter' && c === def.cols[def.cols.length - 1]) { e.preventDefault(); add(); } }} />
                  )}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="d-row" style={{ justifyContent: 'space-between' }}>
        <NavBar a={{
          first: () => setCur(0), prev: () => setCur((c) => Math.max(0, c - 1)), next: () => setCur((c) => Math.min(rows.length - 1, c + 1)), last: () => setCur(rows.length - 1),
          add: newRow, del: rows[cur] ? () => setDel(true) : undefined, post: draft ? add : undefined, cancel: draft ? () => setDraft(null) : undefined,
        }} />
        <div className="d-row"><Btn c="maroon" onClick={() => setPrint(true)}>طباعة</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn></div>
      </div>
      {del && <MsgBox text={`حذف «${rows[cur]?.name}» ؟`} onYes={remove} onNo={() => setDel(false)} />}
      {print && (
        <PrintPreview onClose={() => setPrint(false)}>
          <QrHead shop={boot.settings.shop_name} title={def.title === 'Form103' ? 'ملف وحدات التعبئة' : def.title} />
          <table>
            <thead><tr>{def.cols.map((c) => <th key={c.k} className={c.n ? 'n' : ''}>{c.t}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id}>{def.cols.map((c) => <td key={c.k} className={c.n ? 'n' : ''}>{c.n ? fmt(r[c.k]) : r[c.k]}</td>)}</tr>)}</tbody>
          </table>
        </PrintPreview>
      )}
    </DWin>
  );
}

/* ============================================================================
   ملف الزبائن (photo 10) — one record per page
   ============================================================================ */
type AForm = Partial<Account> & { region_category?: number };
const EMPTY: AForm = { name: '', currency: 'LBP', sell_gross: 0, title: 'السيد', honorific: 'المحترم', branch: 'local', region_id: null, code: '', credit_limit: 0,
  phone: '', fax: '', email: '', address: '', commission_rate: null, porterage_rate: null, plastic_cost: 0, plastic_pricing: '', partner_commission: null, partner_account: '', supplier_account: '' };

export function Customers() {
  const { boot } = useBoot();
  const toast = useToast();
  const [rows, setRows] = useState<Account[]>([]);
  const [i, setI] = useState(0);
  const [f, setF] = useState<AForm>(EMPTY);
  const [isNew, setIsNew] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [del, setDel] = useState(false);
  const [look, setLook] = useState<string | null>(null);
  const [byNo, setByNo] = useState('');
  const [print, setPrint] = useState(false);
  const regions = boot.regions as Region[];

  const load = async (keepId?: number) => {
    const r = await api.get<Account[]>('/api/accounts?kind=party');
    setRows(r);
    const k = keepId ? r.findIndex((a) => a.id === keepId) : i;
    setI(Math.max(0, Math.min(k, r.length - 1)));
    return r;
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!isNew && rows[i]) { setF({ ...rows[i] }); setDirty(false); } }, [i, rows, isNew]);

  const set = (patch: AForm) => { setF((x) => ({ ...x, ...patch })); setDirty(true); };
  const region = regions.find((r) => r.id === f.region_id);

  const pickRegion = async (rid: number | null) => {
    set({ region_id: rid });
    if (isNew && rid) {
      try { set({ region_id: rid, code: (await api.get<{ code: string }>(`/api/accounts/next-code?region_id=${rid}`)).code }); } catch (e) { toast((e as Error).message, true); }
    }
  };
  const nul = (v: unknown) => (v === '' || v === null || v === undefined ? null : num(v));
  const body = () => ({
    name: f.name, currency: f.currency, sell_gross: f.sell_gross ? 1 : 0, title: f.title, honorific: f.honorific, branch: f.branch, region_id: f.region_id,
    credit_limit: num(f.credit_limit), phone: f.phone, fax: f.fax, email: f.email, address: f.address, commission_rate: nul(f.commission_rate),
    porterage_rate: nul(f.porterage_rate), plastic_cost: num(f.plastic_cost), plastic_pricing: f.plastic_pricing, partner_commission: nul(f.partner_commission),
    partner_account: f.partner_account, supplier_account: f.supplier_account,
    kind: /مورد/.test(region?.name ?? '') ? 'supplier' : 'customer',
  });
  const save = async () => {
    if (!dirty && !isNew) return;
    if (!String(f.name ?? '').trim()) { toast('إسم الزبون/المورد مطلوب', true); return; }
    try {
      if (isNew) {
        if (!f.region_id) { toast('اختر المنطقة أولاً: رقم الحساب يُعطى حسب المنطقة', true); return; }
        const a = await api.post<Account>('/api/accounts', { ...body(), code: f.code });
        setIsNew(false); await load(a.id); toast(`تمت إضافة ${a.name} — رقم الحساب ${a.code}`);
      } else {
        await api.put(`/api/accounts/${f.id}`, body());
        await load(f.id); toast('تم الحفظ');
      }
      setDirty(false);
    } catch (e) { toast((e as Error).message, true); }
  };
  const remove = async () => {
    setDel(false);
    try { await api.del(`/api/accounts/${f.id}`); await load(); toast('تم الحذف'); } catch (e) { toast((e as Error).message, true); }
  };
  useKey('F9', save);
  const move = (k: number) => { if (dirty) save(); setIsNew(false); setI(Math.max(0, Math.min(rows.length - 1, k))); };
  const findNo = () => {
    const s = byNo.trim();
    const k = rows.findIndex((a) => a.code === s || String(a.id) === s);
    if (k >= 0) move(k); else toast('غير موجود', true);
  };

  const txt = (k: keyof Account, w?: number, cls = '') => (
    <input className={'d-in ' + cls} style={w ? { width: w } : undefined} value={String(f[k] ?? '')} onChange={(e) => set({ [k]: e.target.value } as AForm)} />
  );
  const numIn = (k: keyof Account, w = 110) => (
    <input className="d-in num" style={{ width: w }} value={f[k] === null || f[k] === undefined ? '' : String(f[k])} onChange={(e) => set({ [k]: e.target.value } as AForm)} />
  );

  return (
    <DWin title="ملف الزبائن" width={1150}>
      <div onKeyDown={(e) => nextField(e)} style={{ display: 'grid', gap: 10 }}>
        {/* top */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 16, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 4 }}>
            <div className="d-row" style={{ justifyContent: 'flex-start', gap: 4 }}>
              <L w={110}>رقم الزبون</L><RO v={isNew ? '' : f.id} n w={100} />
              <span style={{ width: 20 }} />
              <L w={170}>إسم الزبون/المورد</L><input id="c-name" className="d-in hilite-on" style={{ width: 300 }} value={f.name ?? ''} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <div className="d-row"><L w={110}>العملة</L>
              <select className="d-sel" style={{ width: 100 }} value={f.currency ?? 'LBP'} onChange={(e) => set({ currency: e.target.value })}><option value="LBP">ل.ل.</option><option value="USD">$</option></select>
              <span style={{ width: 70 }} />
              <L w={150}>بيع قائم</L>
              <select className="d-sel" style={{ width: 80 }} value={f.sell_gross ? 1 : 0} onChange={(e) => set({ sell_gross: +e.target.value })}><option value={0}>لا</option><option value={1}>نعم</option></select>
            </div>
            <div className="d-row"><L w={110}>التعريف</L>
              <select className="d-sel" style={{ width: 160 }} value={f.title ?? ''} onChange={(e) => set({ title: e.target.value })}>{['السيد', 'السيدة', 'الشركة', 'المؤسسة', 'الحاج', ''].map((x) => <option key={x}>{x}</option>)}</select></div>
            <div className="d-row"><L w={110}>الصفة</L>
              <select className="d-sel" style={{ width: 160 }} value={f.honorific ?? ''} onChange={(e) => set({ honorific: e.target.value })}>{['المحترم', 'المحترمة', 'المحترمين', ''].map((x) => <option key={x}>{x}</option>)}</select></div>
          </div>
          <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
            <Btn c="red" style={{ width: 140 }} onClick={() => setLook('')}>بحث</Btn>
            <input className="d-in" style={{ width: 420 }} placeholder="اكتب الاسم واضغط Enter (أو SHIFT)" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setLook((e.target as HTMLInputElement).value); } }}
              onKeyUp={(e) => { if (e.key === 'Shift') setLook((e.target as HTMLInputElement).value); }} />
            <select className="d-sel" style={{ width: 420 }} value={f.id ?? ''} onChange={(e) => move(rows.findIndex((a) => a.id === +e.target.value))}>
              <option value="" />{rows.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <Btn c="red" style={{ width: 140, marginTop: 6 }} onClick={findNo}>بحث/رقم</Btn>
            <input className="d-in num" style={{ width: 160 }} value={byNo} onChange={(e) => setByNo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); findNo(); } }} />
          </div>
        </div>

        {/* middle panel */}
        <div className="d-panel" style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: 18 }}>
          <div style={{ display: 'grid', gap: 4, alignContent: 'start' }}>
            <div className="d-row"><L w={110}>الفرع</L><select className="d-sel" style={{ width: 150 }} value={f.branch ?? 'local'} onChange={(e) => set({ branch: e.target.value })}><option>local</option></select>
              <Btn style={{ width: 110 }} onClick={() => go('regions')}>المناطق</Btn></div>
            <div className="d-row"><L w={110}>المنطقة(1)</L>
              <select className="d-sel" style={{ width: 300 }} value={f.region_id ?? ''} onChange={(e) => pickRegion(e.target.value ? +e.target.value : null)}>
                <option value="" />{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select></div>
            <div className="d-row"><L w={110}>الفئة</L><RO v={region?.category ?? 0} n w={110} /></div>
            <div className="d-row"><L w={110}>رقم الحساب</L><RO v={f.code} w={130} style={{ fontSize: 15 }} /></div>
            <div className="d-row"><L w={110}>حد أقصى</L>{numIn('credit_limit', 130)}</div>
          </div>
          <div style={{ display: 'grid', gap: 4, alignContent: 'start' }}>
            <div className="d-row"><L w={120}>هاتف</L>{txt('phone')}</div>
            <div className="d-row"><L w={120}>فاكس</L>{txt('fax')}</div>
            <div className="d-row"><L w={120}>E_mail</L>{txt('email')}</div>
            <div className="d-row"><L w={120}>العنوان</L>{txt('address')}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', gap: 12, marginTop: 14, justifyContent: 'start' }}>
              <div style={{ display: 'grid', gap: 4 }}>
                <div className="d-row"><L w={120}>نسبة العمولة</L>{numIn('commission_rate', 70)}</div>
                <div className="d-row"><L w={120}>عتالة الطرد</L>{numIn('porterage_rate', 70)}</div>
                <div className="d-row"><L w={120}>كلفة البلاستيك</L>{numIn('plastic_cost', 70)}</div>
                <div className="d-row" style={{ marginTop: 10 }}><L w={120}>تسعير بلاستيك</L>{txt('plastic_pricing', 130)}</div>
              </div>
              <div style={{ display: 'grid', gap: 4, alignContent: 'start' }}>
                <div className="d-row"><L w={130}>عمولة الشريك</L>{numIn('partner_commission', 80)}</div>
                <div className="d-row"><L w={130}>رقم حساب الشريك</L>{txt('partner_account', 130, 'num')}</div>
                <div className="d-row"><L w={130}>رقم حساب المورد</L>{txt('supplier_account', 130, 'num')}</div>
                <Btn c="purple" style={{ marginTop: 14 }} onClick={() => f.id && go('stmt', f.id)} disabled={isNew}>كشف حساب</Btn>
              </div>
            </div>
          </div>
        </div>

        <div className="d-row" style={{ justifyContent: 'space-between' }}>
          <NavBar a={{
            first: () => move(0), prev: () => move(i - 1), next: () => move(i + 1), last: () => move(rows.length - 1),
            add: () => { setIsNew(true); setF({ ...EMPTY }); setDirty(false); setTimeout(() => document.getElementById('c-name')?.focus(), 30); },
            del: !isNew && f.id ? () => setDel(true) : undefined, post: dirty || isNew ? save : undefined,
            cancel: dirty || isNew ? () => { setIsNew(false); setDirty(false); if (rows[i]) setF({ ...rows[i] }); } : undefined,
          }} />
          <div className="d-row">
            {(isNew || dirty) && <span className="d-hint">{isNew ? 'زبون جديد — اختر المنطقة ليُعطى رقم الحساب، ثم ✓ (F9)' : 'تعديل — ✓ (F9) للحفظ'}</span>}
            <Btn c="maroon" onClick={() => setPrint(true)}>طباعة لائحة</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn>
          </div>
        </div>
      </div>
      {look !== null && (
        <Lookup title="لائحة الأسماء" items={accItems(rows)} initial={look} onClose={() => setLook(null)}
          onPick={(it) => { setLook(null); move(rows.findIndex((a) => a.id === it.id)); }} />
      )}
      {del && <MsgBox text={`حذف «${f.name}» ؟`} onYes={remove} onNo={() => setDel(false)} />}
      {print && <PartyList rows={rows} shop={boot.settings.shop_name} onClose={() => setPrint(false)} />}
    </DWin>
  );
}

function PartyList({ rows, shop, onClose }: { rows: Account[]; shop: string; onClose: () => void }) {
  const sorted = useMemo(() => [...rows].sort((a, b) => a.code.localeCompare(b.code)), [rows]);
  return (
    <PrintPreview onClose={onClose}>
      <QrHead shop={shop} title="لائحة الزبائن والموردين" />
      <table>
        <thead><tr><th>رقم الحساب</th><th>الإسم</th><th>المنطقة</th><th>العنوان</th><th>هاتف</th><th className="n">الرصيد</th></tr></thead>
        <tbody>{sorted.map((a) => <tr key={a.id}><td>{a.code}</td><td>{a.name}</td><td>{a.region_name}</td><td>{a.address}</td><td>{a.phone}</td><td className="n">{fmt(a.balance)}</td></tr>)}</tbody>
      </table>
    </PrintPreview>
  );
}


