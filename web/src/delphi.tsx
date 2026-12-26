/* Shared building blocks that reproduce the old program's screens (window, labels, fields, navigator,
   SHIFT names list, print preview). Our own code — only the look and the way of working are copied. */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { api, fmt, nameMatches, num, parseDate, showDate, type Account } from './lib';
import { go } from './ui';

/* ---------- window ---------- */
export function DWin({ title, children, onClose = () => go('menu'), width, className = '' }: { title: string; children: ReactNode; onClose?: () => void; width?: number; className?: string }) {
  return (
    <section className={'d-win ' + className} style={width ? { maxWidth: width } : undefined}>
      <div className="d-title">
        <img src="/logo.svg" alt="" />
        <div className="t">{title}</div>
        <span className="ctl">&#8212;</span>
        <span className="ctl">&#9633;</span>
        <span className="ctl x" onClick={onClose} title="خروج">&#10005;</span>
      </div>
      <div className="d-body">{children}</div>
    </section>
  );
}

export const L = ({ children, c = '', w, style }: { children: ReactNode; c?: string; w?: number; style?: CSSProperties }) => (
  <span className={'d-lbl ' + c} style={{ ...(w ? { width: w } : {}), ...style }}>{children}</span>
);

/** label + control on one row */
export function F({ l, children, lw = 110, c = '', style }: { l: ReactNode; children: ReactNode; lw?: number; c?: string; style?: CSSProperties }) {
  return (
    <div className="d-f" style={{ ['--lw' as string]: lw + 'px', ...style }}>
      <L c={c}>{l}</L>
      <div className="d-row">{children}</div>
    </div>
  );
}

export function RO({ v, n, w, big, style }: { v: unknown; n?: boolean; w?: number; big?: boolean; style?: CSSProperties }) {
  const text = n ? fmt(v as number) : String(v ?? '');
  return <input className={'d-in' + (n ? ' num' : '') + (big ? ' big' : '')} readOnly tabIndex={-1} value={text} style={{ ...(w ? { width: w } : {}), ...style }} />;
}

/** number box: shows 1,250,000 when not focused */
export function NumIn({ value, onChange, w, id, readOnly, digits = 2, style }: { value: number; onChange?: (v: number) => void; w?: number; id?: string; readOnly?: boolean; digits?: number; style?: CSSProperties }) {
  const [focus, setFocus] = useState(false);
  const [text, setText] = useState('');
  return (
    <input id={id} className="d-in num" inputMode="decimal" readOnly={readOnly} tabIndex={readOnly ? -1 : undefined}
      style={{ ...(w ? { width: w } : {}), ...style }}
      value={focus ? text : value ? fmt(value, digits) : readOnly ? '0' : ''}
      onFocus={(e) => { if (readOnly) return; setFocus(true); setText(value ? String(value) : ''); requestAnimationFrame(() => e.target.select()); }}
      onBlur={() => setFocus(false)}
      onChange={(e) => { setText(e.target.value); onChange?.(num(e.target.value)); }} />
  );
}

export function DateIn({ value, onChange, w = 96, id }: { value: string; onChange: (iso: string) => void; w?: number; id?: string }) {
  const [text, setText] = useState(showDate(value));
  useEffect(() => setText(showDate(value)), [value]);
  return (
    <input id={id} className="d-in num" style={{ width: w }} value={text} placeholder="dd/mm/yy"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { const iso = parseDate(text); if (iso) onChange(iso); else setText(showDate(value)); }} />
  );
}

export const Btn = ({ children, onClick, c = '', disabled, style, title }: { children: ReactNode; onClick?: () => void; c?: string; disabled?: boolean; style?: CSSProperties; title?: string }) => (
  <button type="button" className={'d-btn ' + c} onClick={onClick} disabled={disabled} style={style} title={title}>{children}</button>
);

/* ---------- DBNavigator ---------- */
export type NavActs = { first?: () => void; prev?: () => void; next?: () => void; last?: () => void; add?: () => void; del?: () => void; edit?: () => void; post?: () => void; cancel?: () => void };
export function NavBar({ a, busy }: { a: NavActs; busy?: boolean }) {
  const b = (t: string, f: (() => void) | undefined, title: string) => (
    <button type="button" disabled={!f || busy} onClick={f} title={title}>{t}</button>
  );
  return (
    <div className="d-nav">
      {b('|◀', a.first, 'الأول')}{b('◀', a.prev, 'السابق')}{b('▶', a.next, 'التالي')}{b('▶|', a.last, 'الأخير')}
      {b('+', a.add, 'جديد')}{b('−', a.del, 'حذف')}{b('▲', a.edit, 'تعديل')}{b('✓', a.post, 'حفظ (F9)')}{b('✗', a.cancel, 'إلغاء')}
    </div>
  );
}

/* ---------- SHIFT names list ---------- */
export type LItem = { id: number; code: string; name: string; sub?: string };

/** Opens on a lone SHIFT press (like the old program). Returns props to spread on an input. */
export function shiftOpens(open: () => void) {
  let lone = false;
  return {
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => { lone = e.key === 'Shift'; },
    onKeyUp: (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Shift' && lone) { lone = false; open(); } },
  };
}

export function Lookup({ items, title, initial = '', onPick, onClose }: { items: LItem[]; title: string; initial?: string; onPick: (i: LItem) => void; onClose: () => void }) {
  const [q, setQ] = useState(initial);
  const [on, setOn] = useState(0);
  const list = useMemo(() => items.filter((i) => nameMatches(i.name, i.code, q)).slice(0, 400), [items, q]);
  const ul = useRef<HTMLUListElement>(null);
  useEffect(() => { setOn(0); }, [q]);
  useEffect(() => { ul.current?.children[on]?.scrollIntoView({ block: 'nearest' }); }, [on]);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOn((x) => Math.min(x + 1, list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setOn((x) => Math.max(x - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (list[on]) onPick(list[on]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
  };
  return (
    <div className="d-modal-back" onMouseDown={onClose}>
      <div className="d-lookup" onMouseDown={(e) => e.stopPropagation()}>
        <div className="d-title" style={{ height: 26 }}><div className="t">{title}</div><span className="ctl x" onClick={onClose}>&#10005;</span></div>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} placeholder="اكتب جزء من الاسم أو الرقم، أو آخر حرف من الاسم + أول حرف من العائلة (ي م)" />
        <ul ref={ul}>
          {list.map((i, k) => (
            <li key={i.id} className={k === on ? 'on' : ''} onMouseEnter={() => setOn(k)} onClick={() => onPick(i)}>
              <span>{i.name}{i.sub ? <small style={{ fontWeight: 400 }}> — {i.sub}</small> : null}</span><span className="c">{i.code}</span>
            </li>
          ))}
          {!list.length && <li style={{ color: '#888' }}>لا يوجد</li>}
        </ul>
      </div>
    </div>
  );
}

/** cache of accounts for the lookups (refreshed on each screen open) */
export function useAccounts(kind = 'party') {
  const [rows, setRows] = useState<Account[]>([]);
  const reload = () => api.get<Account[]>(`/api/accounts?kind=${kind}`).then(setRows).catch(() => {});
  useEffect(() => { reload(); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  return { rows, reload };
}
export const accItems = (rows: Account[]): LItem[] => rows.filter((a) => a.active).map((a) => ({ id: a.id, code: a.code, name: a.name, sub: a.address || a.region_name }));

/**
 * Account box like the old program: type the number or part of the name and press Enter,
 * or press SHIFT for the names list.
 */
export function AcctBox({ rows, value, onPick, id, w, show = 'name', title = 'لائحة الأسماء', disabled }: {
  rows: Account[]; value: Account | null; onPick: (a: Account | null) => void; id?: string; w?: number; show?: 'name' | 'code'; title?: string; disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setText(value ? (show === 'code' ? value.code : value.name) : ''), [value, show]);
  const resolve = (t: string) => {
    const s = t.trim();
    if (!s) { onPick(null); return true; }
    const exact = rows.find((a) => a.code === s || a.name === s);
    if (exact) { onPick(exact); setText(show === 'code' ? exact.code : exact.name); return true; }
    const m = rows.filter((a) => a.active && nameMatches(a.name, a.code, s));
    if (m.length === 1) { onPick(m[0]); setText(show === 'code' ? m[0].code : m[0].name); return true; }
    setOpen(s);
    return false;
  };
  const sh = shiftOpens(() => setOpen(text === (value ? (show === 'code' ? value.code : value.name) : '') ? '' : text));
  return (
    <>
      <input id={id} className={'d-in' + (show === 'code' ? ' num' : '')} style={w ? { width: w } : undefined} value={text} disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyUp={sh.onKeyUp}
        onKeyDown={(e) => {
          sh.onKeyDown(e);
          if (e.key === 'Enter' && text !== (value ? (show === 'code' ? value.code : value.name) : '')) { if (!resolve(text)) { e.preventDefault(); e.stopPropagation(); } }
        }}
        onBlur={() => { if (!open && text !== (value ? (show === 'code' ? value.code : value.name) : '')) resolve(text); }} />
      {open !== null && (
        <Lookup title={title} items={accItems(rows)} initial={open} onClose={() => { setOpen(null); document.getElementById(id ?? '')?.focus(); }}
          onPick={(i) => {
            const a = rows.find((x) => x.id === i.id) ?? null;
            setOpen(null); onPick(a); setText(a ? (show === 'code' ? a.code : a.name) : '');
            setTimeout(() => { const el = document.getElementById(id ?? ''); if (el) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }, 0);
          }} />
      )}
    </>
  );
}

/* ---------- message box ---------- */
export function MsgBox({ text, onYes, onNo, yes = 'نعم', no = 'لا' }: { text: string; onYes: () => void; onNo?: () => void; yes?: string; no?: string }) {
  return (
    <div className="d-modal-back">
      <div className="d-dialog" style={{ minWidth: 320 }}>
        <div style={{ fontWeight: 700, padding: '6px 4px' }}>{text}</div>
        <div className="d-row" style={{ justifyContent: 'center' }}>
          <Btn c="maroon" onClick={onYes}>{yes}</Btn>
          {onNo && <Btn onClick={onNo}>{no}</Btn>}
        </div>
      </div>
    </div>
  );
}

/** "PASSWORD" prompt used before protected reports (re-enter your own password). */
export function PasswordPrompt({ onOk, onClose }: { onOk: () => void; onClose: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const check = async () => {
    try { await api.post('/api/auth/check-password', { password: pw }); onOk(); } catch (e) { setErr((e as Error).message); setPw(''); }
  };
  return (
    <div className="d-modal-back">
      <div className="d-dialog navy" style={{ minWidth: 300 }}>
        <L>PASSWORD</L>
        <input className="d-in" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') check(); if (e.key === 'Escape') onClose(); }} />
        {err && <div className="d-hint" style={{ color: '#ffb3b3' }}>{err}</div>}
        <div className="d-row" style={{ justifyContent: 'center' }}><Btn c="green" onClick={check}>OK</Btn><Btn c="red" onClick={onClose}>خروج</Btn></div>
      </div>
    </div>
  );
}

/* ---------- print preview (QuickReport style) ---------- */
export function PrintPreview({ children, onClose, title = 'Print Preview' }: { children: ReactNode; onClose: () => void; title?: string }) {
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return (
    <div className="qr-back">
      <div className="qr-bar">
        <b style={{ marginRight: 8 }}>{title}</b>
        <button onClick={() => setZoom(0.6)} title="Zoom to fit">▣</button>
        <button onClick={() => setZoom(1)} title="100 %">100%</button>
        <button onClick={() => setZoom((z) => Math.min(2, z + 0.1))} title="Zoom in">+</button>
        <button onClick={() => setZoom((z) => Math.max(0.3, z - 0.1))} title="Zoom out">−</button>
        <span className="sp" />
        <button disabled>|◀</button><button disabled>◀</button><button disabled>▶</button><button disabled>▶|</button>
        <span className="sp" />
        <button onClick={() => window.print()} title="Print">🖶 Print</button>
        <span className="sp" />
        <button onClick={onClose}>Close</button>
      </div>
      <div className="qr-scroll">
        <div className="qr-page" style={{ transform: `scale(${zoom})` }}>{children}</div>
      </div>
      <div className="qr-status">Page 1 of 1</div>
    </div>
  );
}

/** radio row in the old red-text style */
export function Radio({ checked, onChange, children, name }: { checked: boolean; onChange: () => void; children: ReactNode; name: string }) {
  return (
    <label className="d-radio"><input type="radio" name={name} checked={checked} onChange={onChange} />{children}</label>
  );
}

/** Enter moves to the next field (shared by every screen). */
export function nextField(e: KeyboardEvent<HTMLElement>, onEnd?: () => void) {
  if (e.key !== 'Enter' || e.shiftKey || e.defaultPrevented) return;
  const t = e.target as HTMLElement;
  if (t.tagName === 'BUTTON' || t.tagName === 'TEXTAREA') return;
  e.preventDefault();
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input:not([readonly]):not([disabled]):not([type=radio]):not([type=checkbox]), select:not([disabled])'))
    .filter((el) => el.offsetParent !== null && el.tabIndex >= 0);
  const i = all.indexOf(t);
  const nx = all[i + 1];
  if (nx) { nx.focus(); if (nx instanceof HTMLInputElement) nx.select(); } else onEnd?.();
}

/** global F9 = save, used by the entry screens */
export function useKey(key: string, fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => { if (e.key === key) { e.preventDefault(); ref.current(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [key]);
}

/** the report header used on every printout */
export function QrHead({ shop, title, right, left }: { shop: string; title: string; right?: ReactNode; left?: ReactNode }) {
  return (
    <>
      <div className="hdr"><span>{shop}</span><span>{right}</span></div>
      <h1>{title}</h1>
      {left && <div className="hdr">{left}</div>}
    </>
  );
}
