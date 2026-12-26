import { useCallback, useEffect, useState } from 'react';
import { amountInWords, api, fmt, num, showDate, todayISO, type Account } from '../lib';
import { go, useBoot, useToast } from '../ui';
import { AcctBox, Btn, DateIn, DWin, L, MsgBox, NavBar, nextField, NumIn, PrintPreview, Radio, RO, useAccounts, useKey } from '../delphi';

type Mode = 'cash_in' | 'cash_out' | 'cheque_in' | 'cheque_out';
const TITLE: Record<Mode, string> = { cash_in: 'مقبوضات نقدية', cash_out: 'مدفوعات نقدية', cheque_in: 'مقبوضات شكات', cheque_out: 'مدفوعات شكات' };
const NOTE: Record<Mode, string> = { cash_in: 'قبض نقدي', cash_out: 'دفعة نقدية', cheque_in: 'قبض شك', cheque_out: 'دفع شك' };
type Line = { key: number; acct: Account | null; note: string; amount: string; due: string; cheque: string };
let K = 1;

/** ادخال المقبوضات والمدفوعات (photos 44–52) */
export default function Cash() {
  const { boot } = useBoot();
  const toast = useToast();
  const st = boot.settings;
  const rate = st.usd_rate || 1500;
  const { rows: accts, reload: reloadAccts } = useAccounts('all');
  const [ask, setAsk] = useState(true);
  const [mode, setMode] = useState<Mode>('cash_in');
  const [pickMode, setPickMode] = useState<Mode>('cash_in');
  // رقم حساب الصندوق / البنك / شكات مقبوضة (dialog): editable, remembered on this computer
  const BOX_KEY = 'jomaa.cashboxes';
  const [boxes, setBoxes] = useState<{ cash: string; bank: string; cheques: string }>(() => {
    try { return { cash: '53000001', bank: '51200001', cheques: '53100001', ...JSON.parse(localStorage.getItem(BOX_KEY) ?? '{}') }; }
    catch { return { cash: '53000001', bank: '51200001', cheques: '53100001' }; }
  });
  const [ctr, setCtr] = useState('');
  const boxFor = (m: Mode) => (m === 'cheque_in' ? boxes.cheques : m === 'cheque_out' ? boxes.bank : boxes.cash);
  const acctByCode = (c: string) => accts.find((a) => a.code === c) ?? null;
  const [ids, setIds] = useState<number[]>([]);
  const [editId, setEditId] = useState<number | null>(null);
  const [no, setNo] = useState(0);
  const [date, setDate] = useState(todayISO());
  const [docNo, setDocNo] = useState('');
  const [hAmount, setHAmount] = useState(0);
  const [hNote, setHNote] = useState('');
  const [currency, setCurrency] = useState<'LBP' | 'USD'>('LBP');
  const blank = (m: Mode = mode, d = date): Line => ({ key: K++, acct: null, note: NOTE[m], amount: '', due: d, cheque: '' });
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [cur, setCur] = useState(0);
  const [bal, setBal] = useState<number | null>(null);
  const [savedEffect, setSavedEffect] = useState(0);
  const [del, setDel] = useState(false);
  const [print, setPrint] = useState<null | 'voucher' | 'list'>(null);
  const [busy, setBusy] = useState(false);

  const loadIds = () => api.get<number[]>('/api/nav/cash-vouchers').then(setIds);
  const fresh = useCallback(async (m: Mode) => {
    setEditId(null); setMode(m); setNo((await api.get<{ no: number }>('/api/cash-vouchers/next-no')).no);
    setDocNo(''); setHAmount(0); setHNote(''); setCurrency('LBP'); setLines([blank(m, date)]); setCur(0); setSavedEffect(0);
    setTimeout(() => document.querySelector<HTMLInputElement>('#cv-0 input')?.focus(), 60);
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = async (vid: number) => {
    try {
      const v = await api.get<any>(`/api/cash-vouchers/${vid}`);
      setEditId(v.id); setNo(v.id); setMode(v.mode); setCtr(v.counter_code ?? ''); setDate(v.date); setDocNo(v.doc_no ?? ''); setHNote(v.note ?? ''); setCurrency(v.currency); setHAmount(0);
      setLines([...v.lines.map((l: any) => ({ key: K++, acct: accts.find((a) => a.id === l.account_id) ?? ({ id: l.account_id, code: l.account_code, name: l.account_name } as Account),
        note: l.note, amount: String(l.amount), due: l.due_date || v.date, cheque: l.cheque_no ?? '' })), blank(v.mode, v.date)]);
      setCur(0);
    } catch (e) { toast((e as Error).message, true); }
  };
  useEffect(() => { loadIds(); }, []);

  const cl = lines[cur];
  const lineFx = (l: Line) => (currency === 'USD' ? num(l.amount) * rate : num(l.amount));
  const sign = mode === 'cash_in' || mode === 'cheque_in' ? -1 : 1; // receipt lowers the account's balance
  useEffect(() => {
    const a = cl?.acct;
    if (!a?.id) { setBal(null); return; }
    api.get<{ balance: number }>(`/api/accounts/${a.id}/balance`).then((r) => {
      // when looking at a saved voucher, the balance already contains it
      const inside = editId ? lines.filter((l) => l.acct?.id === a.id).reduce((s, l) => s + lineFx(l), 0) * sign : 0;
      setSavedEffect(inside); setBal(r.balance);
    }).catch(() => setBal(null));
  }, [cl?.acct?.id, editId]); // eslint-disable-line react-hooks/exhaustive-deps
  const prev = bal === null ? 0 : bal - savedEffect;
  const after = prev + sign * lines.filter((l) => l.acct?.id === cl?.acct?.id).reduce((s, l) => s + lineFx(l), 0);
  const total = lines.reduce((s, l) => s + num(l.amount), 0);

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
      const next = ls.map((l, j) => (j === i ? { ...l, ...patch } : l));
      if (i === next.length - 1 && next[i].acct) next.push(blank());
      return next;
    });

  const save = async () => {
    if (busy) return;
    const body = {
      date, mode, doc_no: docNo, note: hNote, currency, rate, counter_code: currency === 'USD' && ctr === '53000001' ? '' : ctr, // $ in the main box goes to صندوق دولار
      lines: lines.filter((l) => l.acct && num(l.amount)).map((l) => ({ account_id: l.acct!.id, note: l.note, amount: num(l.amount), due_date: l.due, cheque_no: l.cheque })),
    };
    if (hAmount && Math.abs(hAmount - total) > 0.001) { toast(`المجموع (${fmt(total)}) لا يساوي المبلغ (${fmt(hAmount)})`, true); return; }
    setBusy(true);
    try {
      const r = editId ? await api.put(`/api/cash-vouchers/${editId}`, body) : await api.post('/api/cash-vouchers', body);
      toast(`تم حفظ ${TITLE[mode]} رقم ${r.id}`); await loadIds(); reloadAccts(); await load(r.id);
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const remove = async () => {
    setDel(false);
    try { await api.del(`/api/cash-vouchers/${editId}`); toast('تم الحذف'); await loadIds(); fresh(mode); } catch (e) { toast((e as Error).message, true); }
  };
  useKey('F9', save);
  const pos = editId ? ids.indexOf(editId) : ids.length;
  const nav = (k: number) => { const t = ids[k]; if (t) load(t); };
  const isCheque = mode.startsWith('cheque');

  return (
    <DWin title="ادخال المقبوضات والمدفوعات">
      <div onKeyDown={(e) => nextField(e)} style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 12, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={80}>الفرع</L><select className="d-sel" style={{ width: 110 }}><option>local</option></select></div>
            <div className="d-row"><L w={80}>التاريخ</L><DateIn value={date} onChange={(d) => { setDate(d); setLines((ls) => ls.map((l) => (l.acct ? l : { ...l, due: d }))); }} w={110} /></div>
          </div>
          <div style={{ display: 'grid', justifyItems: 'center', gap: 4 }}>
            <L style={{ fontSize: 22, padding: '4px 30px', minWidth: 260 }}>{TITLE[mode]}</L>
            <RO v={no} w={110} big />
            <span className="d-hint" title="رقم حساب الصندوق / البنك لهذا السند">{ctr ? `${ctr} — ${acctByCode(ctr)?.name ?? ''}` : 'الصندوق: الافتراضي'}</span>
          </div>
          <div style={{ display: 'grid', gap: 3 }}>
            <div className="d-row"><L w={100}>رقم المستند</L><input className="d-in num" style={{ width: 160 }} value={docNo} onChange={(e) => setDocNo(e.target.value)} /></div>
            <div className="d-row"><L w={100}>مبلغ</L><NumIn value={hAmount} onChange={setHAmount} w={160} /></div>
            <div className="d-row"><L w={100}>شرح</L><input className="d-in" style={{ width: 260 }} value={hNote} onChange={(e) => setHNote(e.target.value)} /></div>
          </div>
        </div>
        <div className="d-row" style={{ justifyContent: 'space-between', alignItems: 'end' }}>
          <div className="d-row" style={{ alignItems: 'end' }}>
            <div style={{ display: 'grid', gap: 3 }}>
              <div className="d-row"><L w={80}>العملة</L>
                <select className="d-sel" style={{ width: 80 }} value={currency} onChange={(e) => setCurrency(e.target.value as never)}>
                  <option value="LBP">ل.ل.</option>{st.usd_enabled && <option value="USD">$</option>}
                </select></div>
              <L w={164}>رصيد سابق</L>
            </div>
            <div style={{ display: 'grid', gap: 3 }}><L w={140}>ل.ل.</L><RO v={fmt(prev, 2)} w={140} style={{ direction: 'ltr', textAlign: 'left' }} /></div>
            <div style={{ display: 'grid', gap: 3 }}><L w={120}>دولار</L><RO v={fmt(prev / rate, 2)} w={120} style={{ direction: 'ltr', textAlign: 'left' }} /></div>
          </div>
          <div style={{ display: 'grid', gap: 3 }}><L w={160}>رصيد حالي</L><RO v={cl?.acct ? fmt(after, 2) : ''} w={160} big style={{ direction: 'ltr', textAlign: 'left' }} /></div>
        </div>

        <div className="d-gridwrap" style={{ height: 'calc(100vh - 430px)', minHeight: 200 }}>
          <table className="d-grid">
            <thead><tr>
              <th style={{ width: 16 }} /><th style={{ width: 120 }}>رقم الحساب</th><th>إسم الحساب</th><th style={{ width: 170 }}>شرح</th>
              {isCheque && <th style={{ width: 100 }}>رقم الشك</th>}
              <th style={{ width: 120 }}>المبلغ</th><th style={{ width: 120 }}>مبلغ ل.ل</th><th style={{ width: 100 }}>مبلغ $</th><th style={{ width: 100 }}>إستحقاق</th>
            </tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key} id={`cv-${i}`} className={i === cur ? 'cur' : ''} onFocus={() => setCur(i)} onClick={() => setCur(i)}
                  onKeyDown={(e) => { if (e.ctrlKey && e.key === 'Delete') { e.preventDefault(); setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [blank()])); } }}>
                  <td className="ind">{i === cur ? '◀' : l.acct ? '' : '*'}</td>
                  <td><AcctBox id={`cv-a-${l.key}`} rows={accts} value={l.acct} show="code" onPick={(a) => setLine(i, { acct: a })} title="اسماء الحسابات" /></td>
                  <td className="t">{l.acct?.name}</td>
                  <td><input value={l.note} onChange={(e) => setLine(i, { note: e.target.value })} /></td>
                  {isCheque && <td><input className="num" value={l.cheque} onChange={(e) => setLine(i, { cheque: e.target.value })} /></td>}
                  <td><input className="num" value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} /></td>
                  <td className="n">{l.amount ? fmt(lineFx(l)) : ''}</td>
                  <td className="n">{l.amount ? fmt(lineFx(l) / rate, 2) : ''}</td>
                  <td><DateIn value={l.due} onChange={(d) => setLine(i, { due: d })} w={96} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="d-row" style={{ justifyContent: 'space-between' }}>
          <div className="d-row">
            <Btn onClick={() => go('customers')}>ملف الزبائن</Btn>
            <Btn c="maroon" disabled={!cl?.acct} onClick={() => cl?.acct && go('stmt', cl.acct.id)}>كشف حساب</Btn>
            <Btn disabled title="غير متوفرة">ملف العملات</Btn>
            <L w={90}>المجموع</L><RO v={total} n w={150} big />
          </div>
          <span className="d-hint">إكبس زر SHIFT لاستعراض اسماء الحسابات — Ctrl+Delete يحذف السطر</span>
        </div>
        <div className="d-row" style={{ justifyContent: 'space-between' }}>
          <div className="d-row">
            <Btn c="blue" onClick={() => document.querySelector<HTMLInputElement>('#cv-0 input')?.focus()} disabled={!editId}>تعديل</Btn>
            <Btn c="blue" onClick={() => { setPickMode(mode); setAsk(true); }}>إدخال</Btn>
            <NavBar busy={busy} a={{
              first: ids.length ? () => nav(0) : undefined, prev: pos > 0 ? () => nav(pos - 1) : undefined,
              next: editId && pos < ids.length - 1 ? () => nav(pos + 1) : undefined, last: ids.length ? () => nav(ids.length - 1) : undefined,
              add: () => { setCtr(boxFor(mode)); fresh(mode); }, del: editId ? () => setDel(true) : undefined, post: save, cancel: () => (editId ? load(editId) : fresh(mode)),
            }} />
          </div>
          <div className="d-row">
            <Btn c="maroon" onClick={() => setPrint('voucher')} disabled={!editId || mode !== 'cash_out'}>سند صرف</Btn>
            <Btn c="maroon" onClick={() => setPrint('voucher')} disabled={!editId || mode !== 'cash_in'}>سند قبض</Btn>
            <Btn disabled title="غير متوفرة">طباعة شكات</Btn>
            <Btn c="maroon" onClick={() => setPrint('list')} disabled={!editId}>طباعة</Btn>
            <Btn c="maroon" onClick={() => go('menu')}>خروج</Btn>
          </div>
        </div>
      </div>

      {ask && (
        <div className="d-modal-back">
          <div className="d-dialog" style={{ minWidth: 380 }}>
            {([['cash', 'رقم حساب الصندوق'], ['bank', 'رقم حساب البنك'], ['cheques', 'رقم حساب شكات مقبوضة']] as const).map(([k, t]) => (
              <div className="d-row" key={k}><L w={190}>{t}</L>
                <div style={{ width: 130 }}><AcctBox id={`box-${k}`} rows={accts} show="code" value={acctByCode(boxes[k])} title="اسماء الحسابات"
                  onPick={(a) => setBoxes((b) => ({ ...b, [k]: a?.code ?? '' }))} /></div>
                <RO v={acctByCode(boxes[k])?.name ?? ''} w={170} />
              </div>
            ))}
            <div className="d-hint" style={{ color: 'var(--d-lbl-ink)', fontSize: 11 }}>اكتب رقم الحساب أو اضغط SHIFT للائحة — مثلاً صندوق ثاني 53000002</div>
            <div style={{ display: 'grid', gap: 6, padding: '6px 20px' }}>
              {(Object.keys(TITLE) as Mode[]).map((m) => <Radio key={m} name="cvmode" checked={pickMode === m} onChange={() => setPickMode(m)}>{TITLE[m]}</Radio>)}
            </div>
            <div className="d-row" style={{ justifyContent: 'center' }}>
              <Btn c="green" onClick={() => {
                const code = boxFor(pickMode);
                if (code && !acctByCode(code)) { toast(`رقم الحساب ${code} غير موجود`, true); return; }
                try { localStorage.setItem(BOX_KEY, JSON.stringify(boxes)); } catch { /* ignore */ }
                setAsk(false); setCtr(code); fresh(pickMode);
              }}>متابعة</Btn>
              <Btn c="red" onClick={() => { setAsk(false); if (!no) go('menu'); }}>خروج</Btn>
            </div>
          </div>
        </div>
      )}
      {del && <MsgBox text={`حذف ${TITLE[mode]} رقم ${editId} ؟`} onYes={remove} onNo={() => setDel(false)} />}
      {print && (
        <PrintPreview onClose={() => setPrint(null)}>
          <div className="hdr"><span>{st.shop_name}</span><span>التاريخ: {showDate(date)}</span></div>
          <h1>{print === 'voucher' ? (mode === 'cash_in' ? 'سند قبض' : 'سند صرف') : TITLE[mode]} رقم {no}</h1>
          {hNote && <div className="hdr"><span>{hNote}</span><span>{docNo && `رقم المستند: ${docNo}`}</span></div>}
          <table>
            <thead><tr><th>رقم الحساب</th><th>إسم الحساب</th><th>شرح</th><th className="n">المبلغ</th><th className="n">مبلغ ل.ل</th><th className="n">مبلغ $</th></tr></thead>
            <tbody>
              {lines.filter((l) => l.acct && num(l.amount)).map((l) => (
                <tr key={l.key}><td>{l.acct!.code}</td><td>{l.acct!.name}</td><td>{l.note}</td><td className="n">{fmt(num(l.amount))}</td><td className="n">{fmt(lineFx(l))}</td><td className="n">{fmt(lineFx(l) / rate, 2)}</td></tr>
              ))}
              <tr className="tot"><td colSpan={3}>المجموع</td><td className="n">{fmt(total)}</td><td className="n">{fmt(currency === 'USD' ? total * rate : total)}</td><td className="n">{fmt((currency === 'USD' ? total * rate : total) / rate, 2)}</td></tr>
            </tbody>
          </table>
          <div className="words">{mode === 'cash_in' ? 'وصلنا من' : 'دفعنا إلى'}: {lines.filter((l) => l.acct).map((l) => l.acct!.name).join('، ')} — {amountInWords(total, currency === 'USD' ? 'دولار أميركي' : 'ليرة لبنانية')}</div>
          <div className="hdr" style={{ marginTop: 40 }}><span>المحاسب</span><span>المستلم</span></div>
        </PrintPreview>
      )}
    </DWin>
  );
}
