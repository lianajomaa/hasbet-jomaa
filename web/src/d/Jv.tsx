import { useEffect, useState } from 'react';
import { api, fmt, num, showDate, todayISO, type Account } from '../lib';
import { go, useBoot, useToast } from '../ui';
import { AcctBox, Btn, DateIn, DWin, L, MsgBox, NavBar, nextField, NumIn, PrintPreview, RO, useAccounts, useKey } from '../delphi';

/** م = مدين (debit), د = دائن (credit) — like the old program's م/د column */
type Side = 'm' | 'd';
type Line = { key: number; acct: Account | null; note: string; side: Side; amount: string; due: string };
let K = 1;

/** سندات قيد (photo 20): every entry must balance (مجموع مدين = مجموع دائن) */
export default function Jv() {
  const { boot } = useBoot();
  const toast = useToast();
  const st = boot.settings;
  const rate = st.usd_rate || 1500;
  const { rows: accts, reload: reloadAccts } = useAccounts('all');
  const [ids, setIds] = useState<number[]>([]);
  const [editId, setEditId] = useState<number | null>(null);
  const [no, setNo] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [docNo, setDocNo] = useState('');
  const [hAmount, setHAmount] = useState(0);
  const [hNote, setHNote] = useState('');
  const [currency, setCurrency] = useState<'LBP' | 'USD'>('LBP');
  const blank = (side: Side = 'm', d = date): Line => ({ key: K++, acct: null, note: '', side, amount: '', due: d });
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [cur, setCur] = useState(0);
  const [bal, setBal] = useState<number | null>(null);
  const [findNo, setFindNo] = useState('');
  const [del, setDel] = useState(false);
  const [print, setPrint] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadIds = () => api.get<number[]>('/api/nav/jv').then(setIds);
  const fresh = async () => {
    setEditId(null); setNo((await api.get<{ no: number }>('/api/jv/next-no')).no);
    setDocNo(''); setHAmount(0); setHNote(''); setCurrency('LBP'); setLines([blank('m', date)]); setCur(0);
    setTimeout(() => document.querySelector<HTMLInputElement>('#jv-0 input')?.focus(), 60);
  };
  const load = async (id: number) => {
    try {
      const v = await api.get<any>(`/api/jv/${id}`);
      setEditId(v.id); setNo(v.id); setDate(v.date); setDocNo(v.doc_no ?? ''); setHNote(v.note ?? ''); setCurrency('LBP'); setHAmount(0);
      setLines([...v.lines.map((l: any) => ({
        key: K++, acct: accts.find((a) => a.id === l.account_id) ?? ({ id: l.account_id, code: l.code, name: l.name } as Account),
        note: l.note ?? '', side: (l.debit > 0 ? 'm' : 'd') as Side, amount: String(l.debit || l.credit), due: v.date,
      })), blank('m', v.date)]);
      setCur(0);
    } catch (e) { toast((e as Error).message, true); }
  };
  useEffect(() => { loadIds(); fresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const lbp = (l: Line) => (currency === 'USD' ? num(l.amount) * rate : num(l.amount));
  const dr = lines.filter((l) => l.acct && l.side === 'm').reduce((a, l) => a + lbp(l), 0);
  const cr = lines.filter((l) => l.acct && l.side === 'd').reduce((a, l) => a + lbp(l), 0);
  const diff = dr - cr;
  const cl = lines[cur];
  useEffect(() => {
    if (!cl?.acct?.id) { setBal(null); return; }
    api.get<{ balance: number }>(`/api/accounts/${cl.acct.id}/balance`).then((r) => setBal(r.balance)).catch(() => setBal(null));
  }, [cl?.acct?.id]);

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
      const next = ls.map((l, j) => (j === i ? { ...l, ...patch } : l));
      if (i === next.length - 1 && next[i].acct) next.push(blank(diff > 0 ? 'd' : 'm'));
      return next;
    });
  /** a new account line takes the side and the amount that balance the entry */
  const pickAcct = (i: number, a: Account | null) => {
    const l = lines[i];
    if (a && !l.acct && !l.amount && Math.abs(diff) > 0.001) setLine(i, { acct: a, side: diff > 0 ? 'd' : 'm', amount: String(Math.abs(currency === 'USD' ? diff / rate : diff)) });
    else setLine(i, { acct: a });
  };

  const save = async () => {
    if (busy) return;
    if (Math.abs(diff) > 0.001) { toast(`سند القيد غير متوازن: الفرق ${fmt(Math.abs(diff))} ل.ل.`, true); return; }
    if (hAmount && Math.abs(hAmount - dr) > 0.001) { toast(`مجموع مدين (${fmt(dr)}) لا يساوي المبلغ (${fmt(hAmount)})`, true); return; }
    const body = { date, doc_no: docNo, note: hNote, lines: lines.filter((l) => l.acct && num(l.amount)).map((l) => ({ account_id: l.acct!.id, side: l.side, amount: lbp(l), note: l.note })) };
    setBusy(true);
    try {
      const r = editId ? await api.put(`/api/jv/${editId}`, body) : await api.post('/api/jv', body);
      toast(`تم حفظ سند القيد رقم ${r.id}`); await loadIds(); reloadAccts(); await load(r.id);
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const remove = async () => {
    setDel(false);
    try { await api.del(`/api/jv/${editId}`); toast('تم الحذف'); await loadIds(); fresh(); } catch (e) { toast((e as Error).message, true); }
  };
  useKey('F9', save);
  const pos = editId ? ids.indexOf(editId) : ids.length;
  const nav = (k: number) => { const t = ids[k]; if (t) load(t); };
  const usd = (v: number) => fmt(v / rate, 0);

  return (
    <DWin title="سندات قيد">
      <div onKeyDown={(e) => nextField(e)} style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 12, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={80}>الفرع</L><select className="d-sel" style={{ width: 130 }}><option>local</option></select></div>
            <div className="d-row"><L w={80}>التاريخ</L><DateIn value={date} onChange={(d) => { setDate(d); setLines((ls) => ls.map((l) => ({ ...l, due: d }))); }} w={130} /></div>
            <div className="d-row"><Btn c="red" style={{ width: 80 }} onClick={() => { const n = num(findNo); if (n) { load(n); setFindNo(''); } }}>بحث</Btn>
              <input className="d-in num" style={{ width: 130 }} placeholder="رقم السند" value={findNo} onChange={(e) => setFindNo(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const n = num(findNo); if (n) { load(n); setFindNo(''); } } }} /></div>
          </div>
          <div className="d-row" style={{ justifyContent: 'center', alignItems: 'start' }}>
            <RO v={no} w={110} big />
            <L style={{ fontSize: 22, padding: '4px 30px', minWidth: 180 }}>سند قيد</L>
          </div>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={100}>رقم المستند</L><input className="d-in num" style={{ width: 160 }} value={docNo} onChange={(e) => setDocNo(e.target.value)} /></div>
            <div className="d-row"><L w={100}>مبلغ</L><NumIn value={hAmount} onChange={setHAmount} w={160} /></div>
            <div className="d-row"><L w={100}>شرح</L><input className="d-in" style={{ width: 260 }} value={hNote} onChange={(e) => setHNote(e.target.value)} /></div>
          </div>
        </div>
        <div className="d-row" style={{ alignItems: 'end' }}>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={80}>العملة</L>
              <select className="d-sel" style={{ width: 80 }} value={currency} onChange={(e) => setCurrency(e.target.value as never)}>
                <option value="LBP">ل.ل.</option>{st.usd_enabled && <option value="USD">$</option>}
              </select></div>
            <L w={164}>رصيد سابق</L>
          </div>
          <div style={{ display: 'grid', gap: 3 }}><L w={140}>ل.ل.</L><RO v={bal === null ? '' : fmt(bal, 2)} w={140} style={{ direction: 'ltr', textAlign: 'left' }} /></div>
          <div style={{ display: 'grid', gap: 3 }}><L w={120}>دولار</L><RO v={bal === null ? '' : fmt(bal / rate, 2)} w={120} style={{ direction: 'ltr', textAlign: 'left' }} /></div>
        </div>

        <div className="d-gridwrap" style={{ height: 'calc(100vh - 480px)', minHeight: 180 }}>
          <table className="d-grid">
            <thead><tr>
              <th style={{ width: 16 }} /><th style={{ width: 120 }}>رقم الحساب</th><th>إسم الحساب</th><th style={{ width: 170 }}>شرح</th><th style={{ width: 52 }} title="م = مدين ، د = دائن">م/د</th>
              <th style={{ width: 120 }}>المبلغ</th><th style={{ width: 120 }}>مبلغ ل.ل</th><th style={{ width: 90 }}>مبلغ $</th><th style={{ width: 100 }}>إستحقاق</th>
            </tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key} id={`jv-${i}`} className={i === cur ? 'cur' : ''} onFocus={() => setCur(i)} onClick={() => setCur(i)}
                  onKeyDown={(e) => { if (e.ctrlKey && e.key === 'Delete') { e.preventDefault(); setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()])); } }}>
                  <td className="ind">{i === cur ? '◀' : l.acct ? '' : '*'}</td>
                  <td><AcctBox id={`jv-a-${l.key}`} rows={accts} value={l.acct} show="code" onPick={(a) => pickAcct(i, a)} title="اسماء الحسابات" /></td>
                  <td className="t">{l.acct?.name}</td>
                  <td><input value={l.note} onChange={(e) => setLine(i, { note: e.target.value })} /></td>
                  <td><select value={l.side} onChange={(e) => setLine(i, { side: e.target.value as Side })}><option value="m">م</option><option value="d">د</option></select></td>
                  <td><input className="num" value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} /></td>
                  <td className="n">{l.amount ? fmt(lbp(l)) : ''}</td>
                  <td className="n">{l.amount ? usd(lbp(l)) : ''}</td>
                  <td className="n">{showDate(l.due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'auto auto 1fr', gap: 12, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 4 }}>
            <div className="d-row"><Btn onClick={() => go('customers')}>ملف الزبائن</Btn><Btn disabled title="غير متوفرة">ملف العملات</Btn>
              <Btn c="maroon" disabled={!cl?.acct} onClick={() => cl?.acct && go('stmt', cl.acct.id)}>كشف حساب</Btn></div>
            <div className="d-row">
              <Btn c="blue" disabled={!editId} onClick={() => document.querySelector<HTMLInputElement>('#jv-0 input')?.focus()}>تعديل</Btn>
              <NavBar busy={busy} a={{
                first: ids.length ? () => nav(0) : undefined, prev: pos > 0 ? () => nav(pos - 1) : undefined,
                next: editId && pos < ids.length - 1 ? () => nav(pos + 1) : undefined, last: ids.length ? () => nav(ids.length - 1) : undefined,
                add: fresh, del: editId ? () => setDel(true) : undefined, post: save, cancel: () => (editId ? load(editId) : fresh()),
              }} />
            </div>
            <div className="d-row"><Btn disabled title="غير متوفرة">طباعة شكات</Btn><Btn c="maroon" onClick={() => setPrint(true)} disabled={!dr}>طباعة</Btn><Btn c="maroon" onClick={() => go('menu')}>خروج</Btn></div>
          </div>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L c="blue" w={130}>مجموع مدين/ل.ل</L><RO v={dr} n w={150} /></div>
            <div className="d-row"><L c="blue" w={130}>مجموع دائن/ل.ل</L><RO v={cr} n w={150} /></div>
            <div className="d-row"><L c="blue" w={130}>رصيد/ل.ل</L><RO v={diff} n w={150} style={Math.abs(diff) > 0.001 ? { color: '#c0182c' } : undefined} /></div>
          </div>
          <div style={{ display: 'grid', gap: 3, justifyItems: 'end' }}>
            <div className="d-row"><L c="blue" w={130}>مجموع مدين/$</L><RO v={usd(dr)} w={150} /></div>
            <div className="d-row"><L c="blue" w={130}>مجموع دائن/$</L><RO v={usd(cr)} w={150} /></div>
            <div className="d-row"><L c="blue" w={130}>رصيد/$</L><RO v={usd(diff)} w={150} /></div>
            <span className="d-hint">م = مدين ، د = دائن — السند لازم يكون متوازن (رصيد = 0) — SHIFT لاسماء الحسابات</span>
          </div>
        </div>
      </div>
      {del && <MsgBox text={`حذف سند القيد رقم ${editId} ؟`} onYes={remove} onNo={() => setDel(false)} />}
      {print && (
        <PrintPreview onClose={() => setPrint(false)}>
          <div className="hdr"><span>{st.shop_name}</span><span>التاريخ: {showDate(date)}</span></div>
          <h1>سند قيد رقم {no}</h1>
          {(hNote || docNo) && <div className="hdr"><span>{hNote}</span><span>{docNo && `رقم المستند: ${docNo}`}</span></div>}
          <table>
            <thead><tr><th>رقم الحساب</th><th>إسم الحساب</th><th>شرح</th><th className="n">مدين</th><th className="n">دائن</th></tr></thead>
            <tbody>
              {lines.filter((l) => l.acct && num(l.amount)).map((l) => (
                <tr key={l.key}><td>{l.acct!.code}</td><td>{l.acct!.name}</td><td>{l.note}</td><td className="n">{l.side === 'm' ? fmt(lbp(l)) : ''}</td><td className="n">{l.side === 'd' ? fmt(lbp(l)) : ''}</td></tr>
              ))}
              <tr className="tot"><td colSpan={3}>المجموع</td><td className="n">{fmt(dr)}</td><td className="n">{fmt(cr)}</td></tr>
            </tbody>
          </table>
          <div className="hdr" style={{ marginTop: 40 }}><span>المحاسب</span><span>المدير</span></div>
        </PrintPreview>
      )}
    </DWin>
  );
}
