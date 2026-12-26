import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, fmt, num, parseDate, showDate, type Account, type Boot, type User } from './lib';

/* ---------- navigation (hash based so a reload keeps the screen) ---------- */
export type Route = { name: string; id?: string };
export const parseHash = (): Route => {
  const [name = 'menu', id] = location.hash.replace(/^#\/?/, '').split('/');
  return { name: name || 'menu', id };
};
export const go = (name: string, id?: string | number) => {
  location.hash = `/${name}${id !== undefined && id !== '' ? '/' + id : ''}`;
};

/* ---------- boot data ---------- */
type BootCtx = { boot: Boot; reload: () => Promise<void> };
export const BootContext = createContext<BootCtx>(null as never);
export const useBoot = () => useContext(BootContext);

/* ---------- signed-in user ---------- */
type AuthCtx = { user: User; logout: () => void };
export const AuthContext = createContext<AuthCtx>(null as never);
export const useAuth = () => useContext(AuthContext);

/* ---------- toast ---------- */
type ToastFn = (msg: string, err?: boolean) => void;
export const ToastContext = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastHost({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; err?: boolean } | null>(null);
  const timer = useRef<number>(0);
  const show = useCallback<ToastFn>((msg, err) => {
    setT({ msg, err });
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setT(null), err ? 7000 : 2800);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {t && <div className={'toast' + (t.err ? ' err' : '')} role="status" onClick={() => setT(null)} title="اضغط للإغلاق">{t.err ? '⚠ ' : '✓ '}{t.msg}</div>}
    </ToastContext.Provider>
  );
}

/* ---------- window chrome ---------- */
export function Win({ title, children, onClose = () => go('menu'), wide }: { title: string; children: ReactNode; onClose?: () => void; wide?: boolean }) {
  return (
    <section className="win" style={wide ? { maxWidth: 'none' } : undefined}>
      <div className="titlebar">
        <img src="/logo.svg" alt="" />
        <div className="grow">{title}</div>
        <button className="x" onClick={onClose} aria-label="إغلاق">×</button>
      </div>
      <div className="wbody">{children}</div>
    </section>
  );
}

export function Pair({ label, children, big }: { label: string; children: ReactNode; big?: boolean }) {
  return (
    <div className={'pair' + (big ? ' big' : '')}>
      <div className="lbl">{label}</div>
      {children}
    </div>
  );
}

/** Number field that shows 1,250,000 when not focused. */
export function MoneyInput({ value, onChange, readOnly, className = '', id }: { value: number; onChange?: (v: number) => void; readOnly?: boolean; className?: string; id?: string }) {
  const [focus, setFocus] = useState(false);
  const [text, setText] = useState('');
  return (
    <input
      id={id}
      className={'num ' + className}
      inputMode="decimal"
      readOnly={readOnly}
      value={focus ? text : fmt(value)}
      onFocus={(e) => { if (readOnly) return; setFocus(true); setText(value ? String(value) : ''); requestAnimationFrame(() => e.target.select()); }}
      onBlur={() => setFocus(false)}
      onChange={(e) => { setText(e.target.value); onChange?.(num(e.target.value)); }}
    />
  );
}

/** Date field typed as dd/mm/yy, stored as ISO. */
export function DateInput({ value, onChange, id }: { value: string; onChange: (iso: string) => void; id?: string }) {
  const [text, setText] = useState(showDate(value));
  useEffect(() => setText(showDate(value)), [value]);
  return (
    <input
      id={id}
      className="num"
      value={text}
      placeholder="dd/mm/yy"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const iso = parseDate(text);
        if (iso) onChange(iso);
        else setText(showDate(value));
      }}
    />
  );
}

/** Account picker: type a name or number; shows matches from a datalist. */
export function AccountPicker({ kind, value, onPick, id, placeholder }: { kind: string; value: Account | null; onPick: (a: Account | null) => void; id?: string; placeholder?: string }) {
  const [list, setList] = useState<Account[]>([]);
  const [text, setText] = useState(value?.name ?? '');
  useEffect(() => { api.get<Account[]>(`/api/accounts?kind=${kind}`).then(setList).catch(() => {}); }, [kind]);
  useEffect(() => setText(value?.name ?? ''), [value]);
  const dl = `dl-acc-${kind}-${id ?? ''}`;
  const pick = (t: string) => {
    const s = t.trim();
    const a = list.find((x) => x.name === s || x.code === s || String(x.id) === s) ?? null;
    onPick(a);
    if (a) setText(a.name);
  };
  return (
    <>
      <input id={id} list={dl} value={text} placeholder={placeholder ?? 'اكتب الاسم أو الرقم'} onChange={(e) => setText(e.target.value)} onBlur={(e) => pick(e.target.value)} />
      <datalist id={dl}>{list.filter((a) => a.active).map((a) => <option key={a.id} value={a.name}>{a.code}</option>)}</datalist>
    </>
  );
}

/** In-page confirmation (no browser confirm dialogs). */
export function Confirm({ text, onYes, onNo }: { text: string; onYes: () => void; onNo: () => void }) {
  return (
    <div className="modal-back" onClick={onNo}>
      <div className="win modal" onClick={(e) => e.stopPropagation()}>
        <div className="titlebar"><div className="grow">تأكيد</div></div>
        <div className="wbody">
          <p style={{ fontWeight: 700 }}>{text}</p>
          <div className="bar"><button className="bv maroon" onClick={onYes} autoFocus>نعم</button><button className="bv" onClick={onNo}>لا</button></div>
        </div>
      </div>
    </div>
  );
}

export const Money = ({ v, className = '' }: { v: number; className?: string }) => (
  <td className={'money ' + className + (v < 0 ? ' neg' : '')}>{fmt(v)}</td>
);
