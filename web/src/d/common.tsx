import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { nameMatches, type Item, type Packaging } from '../lib';
import { Lookup, shiftOpens } from '../delphi';

/** item number cell: type the code (text) or press SHIFT for the items list */
export function ItemCodeCell({ items, value, onPick, disabled }: { items: Item[]; value: number | null; onPick: (id: number | null) => void; disabled?: boolean }) {
  const cur = items.find((i) => i.id === value);
  const [text, setText] = useState(cur?.code ?? '');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setText(cur?.code ?? ''), [cur?.code]);
  const resolve = (t: string) => {
    const s = t.trim();
    if (!s) { onPick(null); return; }
    const it = items.find((i) => i.code === s) ?? items.find((i) => i.name === s);
    if (it) { onPick(it.id); setText(it.code); } else setOpen(s);
  };
  const sh = shiftOpens(() => setOpen(''));
  return (
    <>
      <input value={text} disabled={disabled} onChange={(e) => setText(e.target.value)}
        onKeyUp={sh.onKeyUp}
        onKeyDown={(e) => {
          sh.onKeyDown(e);
          if (e.key === 'Enter' && text.trim() && text.trim() !== cur?.code) {
            const s = text.trim();
            if (!items.some((i) => i.code === s || i.name === s)) { e.preventDefault(); e.stopPropagation(); setOpen(s); return; }
            resolve(s);
          }
        }}
        onBlur={() => { if (open === null && text.trim() !== (cur?.code ?? '')) resolve(text); }} />
      {open !== null && (
        <Lookup title="لائحة الأصناف" initial={open} items={items.filter((i) => i.active !== 0).map((i) => ({ id: i.id, code: i.code, name: i.name }))}
          onClose={() => setOpen(null)} onPick={(i) => { setOpen(null); onPick(i.id); setText(i.code); }} />
      )}
    </>
  );
}

const packItems = (packs: Packaging[]) => [...packs].sort((a, b) => a.id - b.id).map((p) => ({ id: p.id, code: String(p.id), name: p.name }));

/** packaging number cell (رقم): 0 by default (= no packaging), type another number to change it, SHIFT = list */
export function PackCell({ packs, value, onPick, disabled }: { packs: Packaging[]; value: number | null; onPick: (id: number | null) => void; disabled?: boolean }) {
  const show = (v: number | null) => (v ? String(v) : '0');
  const [text, setText] = useState(show(value));
  const [open, setOpen] = useState(false);
  useEffect(() => setText(show(value)), [value]);
  const sh = shiftOpens(() => setOpen(true));
  const commit = () => {
    const s = text.trim();
    if (!s || s === '0') { onPick(null); setText('0'); return; }
    const p = packs.find((x) => String(x.id) === s);
    if (p) onPick(p.id); else setText(show(value));
  };
  return (
    <>
      <input className="num" value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()}
        onKeyUp={sh.onKeyUp} onKeyDown={(e) => { sh.onKeyDown(e); if (e.key === 'Enter') commit(); }} onBlur={commit} />
      {open && (
        <Lookup title="وحدات التعبئة" items={packItems(packs)}
          onClose={() => setOpen(false)} onPick={(i) => { setOpen(false); onPick(i.id); setText(String(i.id)); }} />
      )}
    </>
  );
}

/**
 * packaging name cell (التعبئة): type the first letter(s) and the name completes by itself (ش → شرحة, ك → كرتون),
 * Enter accepts; SHIFT shows every packaging.
 */
export function PackNameCell({ packs, value, onPick, disabled }: { packs: Packaging[]; value: number | null; onPick: (id: number | null) => void; disabled?: boolean }) {
  const name = (v: number | null) => packs.find((p) => p.id === v)?.name ?? '';
  const [text, setText] = useState(name(value));
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setText(name(value)), [value, packs]); // eslint-disable-line react-hooks/exhaustive-deps
  const sorted = [...packs].sort((a, b) => a.id - b.id);
  const sh = shiftOpens(() => setOpen(''));
  const commit = (): boolean => {
    const s = text.trim();
    if (!s) { onPick(null); return true; }
    const p = sorted.find((x) => x.name === s) ?? sorted.find((x) => x.name.startsWith(s));
    if (p) { onPick(p.id); setText(p.name); return true; }
    setOpen(s);
    return false;
  };
  // the completed part of the name stays selected, so the next letter typed replaces it (applied right after the render, before the next key)
  const inp = useRef<HTMLInputElement>(null);
  const sel = useRef<[number, number] | null>(null);
  useLayoutEffect(() => { if (sel.current && inp.current) { inp.current.setSelectionRange(...sel.current); sel.current = null; } });
  return (
    <>
      <input ref={inp} value={text} disabled={disabled} onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const v = e.target.value;
          const typing = (e.nativeEvent as InputEvent).inputType?.startsWith('insert');
          const p = typing && v.trim() ? sorted.find((x) => x.name.startsWith(v)) : undefined;
          if (p && p.name !== v) { sel.current = [v.length, p.name.length]; setText(p.name); } else setText(v);
        }}
        onKeyUp={sh.onKeyUp}
        onKeyDown={(e) => { sh.onKeyDown(e); if (e.key === 'Enter' && !commit()) { e.preventDefault(); e.stopPropagation(); } }}
        onBlur={() => { if (open === null && text !== name(value)) commit(); }} />
      {open !== null && (
        <Lookup title="وحدات التعبئة" initial={open} items={packItems(packs)}
          onClose={() => { setOpen(null); setText(name(value)); }} onPick={(i) => { setOpen(null); onPick(i.id); setText(i.name); }} />
      )}
    </>
  );
}

/** porterage per package: account rate, else packaging, else the default from the settings */
export const portRate = (acctRate: number | null | undefined, pack: Packaging | undefined, def: number) =>
  acctRate && acctRate > 0 ? acctRate : pack && pack.porterage > 0 ? pack.porterage : def;

/** Item box for report dialogs: type the item NUMBER or its NAME (or part of it) and press Enter, or SHIFT for the list. */
export function ItemBox({ items, value, onPick, id, placeholder = 'رقم الصنف أو اسمه' }: { items: Item[]; value: number | null; onPick: (id: number | null) => void; id?: string; placeholder?: string }) {
  const cur = items.find((i) => i.id === value);
  const label = cur ? `${cur.code} - ${cur.name}` : '';
  const [text, setText] = useState(label);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setText(label), [label]);
  const resolve = (t: string): boolean => {
    const s = t.trim();
    if (!s) { onPick(null); return true; }
    if (s === label) return true;
    const exact = items.find((i) => i.code === s) ?? items.find((i) => i.name === s);
    if (exact) { onPick(exact.id); return true; }
    const m = items.filter((i) => i.active !== 0 && nameMatches(i.name, i.code, s));
    if (m.length === 1) { onPick(m[0].id); return true; }
    setOpen(s);
    return false;
  };
  const sh = shiftOpens(() => setOpen(text === label ? '' : text));
  return (
    <>
      <input id={id} className="d-in" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyUp={sh.onKeyUp}
        onKeyDown={(e) => { sh.onKeyDown(e); if (e.key === 'Enter' && !resolve(text)) { e.preventDefault(); e.stopPropagation(); } }}
        onBlur={() => { if (open === null && text !== label) resolve(text); }} />
      {open !== null && (
        <Lookup title="لائحة الأصناف" initial={open} items={items.filter((i) => i.active !== 0).map((i) => ({ id: i.id, code: i.code, name: i.name }))}
          onClose={() => { setOpen(null); setText(label); }} onPick={(i) => { setOpen(null); onPick(i.id); }} />
      )}
    </>
  );
}

/**
 * Which empty (فراغة) row a packaging fills: the packaging's own setting, else by name
 * (قفص → قفص, شرحة → شرحة.ك, فرش → فرش.ك). Old program: فاتورة/استلام column = number of packages.
 */
export function emptyOf(pack: Packaging | undefined, types: { id: number; name: string }[]): number | null {
  if (!pack) return null;
  if (pack.empty_type_id && types.some((t) => t.id === pack.empty_type_id)) return pack.empty_type_id;
  const n = pack.name.trim();
  const t = types.find((x) => x.name === n) ?? types.find((x) => x.name.startsWith(n + '.')) ?? types.find((x) => x.name.startsWith(n));
  return t ? t.id : null;
}
/** packages per empty type for a list of lines */
export function emptiesFromLines(lines: { packaging_id: number | null; qty: string | number }[], packs: Packaging[], types: { id: number; name: string }[]) {
  const out = new Map<number, number>();
  for (const l of lines) {
    const t = emptyOf(packs.find((p) => p.id === l.packaging_id), types);
    const q = Number(String(l.qty ?? '').replace(/,/g, '')) || 0;
    if (t && q) out.set(t, (out.get(t) ?? 0) + q);
  }
  return out;
}
