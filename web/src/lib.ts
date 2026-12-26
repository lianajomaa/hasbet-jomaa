import type React from 'react';
/* ---------- formatting ---------- */
export const num = (v: unknown): number => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(x) ? x : 0;
};
export const fmt = (v: unknown, digits = 2) => {
  const x = num(v) || 0;
  return x.toLocaleString('en-US', { maximumFractionDigits: digits });
};
export const roundTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : v);

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** 2026-10-18 -> 18/10/26 (the format the accountant is used to) */
export const showDate = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '');
/** 18/10/26 or 18/10/2026 -> 2026-10-18 ; returns '' when invalid */
export const parseDate = (s: string) => {
  const m = s.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (!m) return /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? s.trim() : '';
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const d = new Date(y, +m[2] - 1, +m[1]);
  if (d.getMonth() !== +m[2] - 1) return '';
  return `${y}-${String(+m[2]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
};

/* ---------- API ---------- */
const TOKEN_KEY = 'jomaa.token';
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; } };
export const setToken = (t: string) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const token = getToken();
  const r = await fetch(url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (r.status === 401 && !url.startsWith('/api/auth/login')) window.dispatchEvent(new Event('jomaa:logout'));
  if (!r.ok) throw new Error(data?.error ?? `خطأ ${r.status}`);
  return data as T;
}
export const api = {
  get: <T = any>(url: string) => call<T>('GET', url),
  post: <T = any>(url: string, body?: unknown) => call<T>('POST', url, body ?? {}),
  put: <T = any>(url: string, body?: unknown) => call<T>('PUT', url, body ?? {}),
  del: <T = any>(url: string) => call<T>('DELETE', url),
};

/* ---------- types ---------- */
export type Settings = {
  shop_name: string; usd_enabled: boolean; usd_rate: number; rounding: number; commission_rate: number; porterage_default: number;
  next_sale_no: number; next_receipt_no: number; lock_date: string;
};
export type Item = { id: number; code: string; name: string; group_id: number | null; min_qty: number; active: number };
export type Region = { id: number; code: string; name: string; seller: string; day: string; branch: string; category: number };
export type Packaging = { id: number; name: string; tare: number; price: number; porterage: number; empty_type_id: number | null };
export type EmptyType = { id: number; name: string; price: number };
export type Named = { id: number; name: string };
export type Boot = {
  settings: Settings; items: Item[]; item_groups: Named[]; packaging: Packaging[]; empty_types: EmptyType[];
  writeoff_reasons: Named[]; bazaars: Named[]; regions: Region[]; trucks: (Named & { driver: string })[];
};
export type Role = 'admin' | 'accountant' | 'cashier';
export type User = { id: number; username: string; name: string; role: Role; active: number };
export const ROLE_LABEL: Record<Role, string> = { admin: 'مدير', accountant: 'محاسب', cashier: 'كاشير' };
/** same rule as the server: admin > accountant > cashier */
export const can = (u: User | null, need: Role = 'cashier') => !!u && (need === 'cashier' || u.role === 'admin' || (need === 'accountant' && u.role === 'accountant'));

/** wa.me link: Lebanese numbers starting with 0 or 8 digits get 961 */
export const waLink = (phone: string, text: string) => {
  let p = phone.replace(/[^0-9]/g, '');
  if (p.startsWith('00')) p = p.slice(2);
  else if (p.startsWith('0')) p = '961' + p.slice(1);
  else if (p.length <= 8) p = '961' + p;
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
};
export type Account = {
  id: number; code: string; name: string; kind: string; address: string; phone: string; region_id: number | null;
  credit_limit: number; commission_rate: number | null; is_system: number; active: number; balance: number; empties: number;
  currency?: string; sell_gross?: number; title?: string; honorific?: string; fax?: string; email?: string; branch?: string;
  porterage_rate?: number | null; plastic_cost?: number; plastic_pricing?: string; partner_commission?: number | null;
  partner_account?: string; supplier_account?: string; region_name?: string; region_code?: string;
};

/** Arabic letters normalised for searching (ى/ي, ة/ه, أ/إ/آ/ا). */
export const normAr = (s: string) => s.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
/**
 * Old program search: last letter of the first name + first letter of the family name ("ي م" finds علي موسى),
 * or any part of the name / number.
 */
export const nameMatches = (name: string, code: string, query: string) => {
  const q = normAr(query);
  if (!q) return true;
  const n = normAr(name);
  if (n.includes(q) || code.startsWith(q.replace(/\s/g, ''))) return true;
  const letters = q.replace(/\s/g, '');
  if (letters.length === 2) {
    const words = n.split(' ').filter(Boolean);
    if (words.length >= 2) {
      const first = words[0], last = words[words.length - 1];
      return first[first.length - 1] === letters[0] && last[0] === letters[1];
    }
  }
  return false;
};

/** Amount in Arabic words, e.g. 660000 → "ستمائة وستون ألف ليرة لبنانية لاغير" */
export function amountInWords(value: number, currency = 'ليرة لبنانية') {
  const n = Math.round(Math.abs(value));
  if (n === 0) return `صفر ${currency} لاغير`;
  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر',
    'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  const below1000 = (x: number) => {
    const parts: string[] = [];
    if (x >= 100) { parts.push(hundreds[Math.floor(x / 100)]); x %= 100; }
    if (x > 0) {
      if (x < 20) parts.push(ones[x]);
      else parts.push(x % 10 ? `${ones[x % 10]} و${tens[Math.floor(x / 10)]}` : tens[Math.floor(x / 10)]);
    }
    return parts.join(' و');
  };
  const scales: [number, string, string, string][] = [
    [1e9, 'مليار', 'ملياران', 'مليارات'], [1e6, 'مليون', 'مليونان', 'ملايين'], [1e3, 'ألف', 'ألفان', 'آلاف'],
  ];
  const parts: string[] = [];
  let rest = n;
  for (const [size, one, two, many] of scales) {
    const c = Math.floor(rest / size);
    rest %= size;
    if (!c) continue;
    if (c === 1) parts.push(one);
    else if (c === 2) parts.push(two);
    else if (c >= 3 && c <= 10) parts.push(`${below1000(c)} ${many}`);
    else parts.push(`${below1000(c)} ${one}`);
  }
  if (rest) parts.push(below1000(rest));
  return `${parts.join(' و')} ${currency} لاغير`;
}
export type Lot = { id: number; receipt_id: number; line_no: number; item_id: number; item_name: string; packaging_id: number | null; qty: number; remaining: number; supplier: string; type: string };

/** Enter moves to the next editable field inside a container; at the end calls onEnd. */
export function enterNav(e: React.KeyboardEvent<HTMLElement>, onEnd?: () => void) {
  if (e.key !== 'Enter' || e.shiftKey) return;
  const t = e.target as HTMLElement;
  if (t.tagName === 'BUTTON' || t.tagName === 'TEXTAREA') return;
  e.preventDefault();
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input:not([readonly]):not([disabled]), select:not([disabled])')).filter(
    (el) => el.offsetParent !== null,
  );
  const i = all.indexOf(t);
  // fire change for the field we leave so totals update before moving
  t.blur();
  const next = all[i + 1];
  if (next) {
    next.focus();
    if (next instanceof HTMLInputElement) next.select();
  } else onEnd?.();
}
