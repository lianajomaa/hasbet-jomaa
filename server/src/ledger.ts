import type { DB } from './db.js';
import { DEFAULT_SETTINGS } from './seed.js';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}
export const bad = (msg: string) => new HttpError(400, msg);
export const notFound = (msg: string) => new HttpError(404, msg);

export type Settings = {
  shop_name: string;
  usd_enabled: boolean;
  usd_rate: number;
  rounding: number;
  commission_rate: number;
  porterage_default: number;
  next_sale_no: number;
  next_receipt_no: number;
  lock_date: string;
};

export function getSettings(db: DB): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = JSON.parse(r.value);
  return out as Settings;
}

export function setSettings(db: DB, patch: Partial<Settings>) {
  const allowed = Object.keys(DEFAULT_SETTINGS);
  const up = db.prepare(
    'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  db.transaction(() => {
    for (const [k, v] of Object.entries(patch)) if (allowed.includes(k)) up.run(k, JSON.stringify(v));
  })();
}

/** Rounds a L.L. amount to the shop's rounding step (e.g. nearest 1,000). */
export function roundMoney(n: number, step: number) {
  const s = step > 0 ? step : 1;
  return Math.round(n / s) * s;
}

const codeCache = new Map<string, number>();
export function acc(db: DB, code: string): number {
  const hit = codeCache.get(code);
  if (hit) return hit;
  const row = db.prepare('SELECT id FROM accounts WHERE code = ?').get(code) as { id: number } | undefined;
  if (!row) throw new Error(`System account ${code} is missing`);
  codeCache.set(code, row.id);
  return row.id;
}

export type PostLine = { account_id: number; debit?: number; credit?: number; note?: string };

/**
 * Writes one balanced journal entry. Amounts are rounded to whole L.L.
 * Zero lines are dropped; a negative debit becomes a credit and vice versa.
 */
export function post(
  db: DB,
  e: { date: string; description: string; source: string; source_id: number | null; lines: PostLine[] },
) {
  const lines = e.lines
    .map((l) => {
      const v = Math.round((l.debit ?? 0) - (l.credit ?? 0));
      return { account_id: l.account_id, debit: v > 0 ? v : 0, credit: v < 0 ? -v : 0, note: l.note ?? '' };
    })
    .filter((l) => l.debit !== 0 || l.credit !== 0);
  if (!lines.length) return null;
  const dr = lines.reduce((a, l) => a + l.debit, 0);
  const cr = lines.reduce((a, l) => a + l.credit, 0);
  if (dr !== cr) throw new Error(`Unbalanced entry (${e.description}): debit ${dr} ≠ credit ${cr}`);
  const j = db
    .prepare('INSERT INTO journal(date, description, source, source_id) VALUES (?, ?, ?, ?)')
    .run(e.date, e.description, e.source, e.source_id);
  const ins = db.prepare('INSERT INTO journal_lines(journal_id, account_id, debit, credit, note) VALUES (?, ?, ?, ?, ?)');
  for (const l of lines) ins.run(j.lastInsertRowid, l.account_id, l.debit, l.credit, l.note);
  return Number(j.lastInsertRowid);
}

export function unpost(db: DB, source: string, source_id: number) {
  db.prepare('DELETE FROM journal WHERE source = ? AND source_id = ?').run(source, source_id);
}

export function balanceOf(db: DB, accountId: number, upTo?: string) {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(l.debit - l.credit), 0) AS bal
         FROM journal_lines l JOIN journal j ON j.id = l.journal_id
        WHERE l.account_id = ? ${upTo ? 'AND j.date <= ?' : ''}`,
    )
    .get(...(upTo ? [accountId, upTo] : [accountId])) as { bal: number };
  return row.bal;
}

export function emptiesBalanceOf(db: DB, accountId: number) {
  return db
    .prepare(
      `SELECT et.id, et.name, COALESCE(SUM(m.given - m.returned - m.broken), 0) AS balance
         FROM empty_types et LEFT JOIN empty_moves m ON m.empty_type_id = et.id AND m.account_id = ?
        GROUP BY et.id ORDER BY et.id`,
    )
    .all(accountId) as { id: number; name: string; balance: number }[];
}

export const isISODate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const n = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(x) ? x : 0;
};

/** Today's date in the PC's local time zone (YYYY-MM-DD). */
export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Refuses any change dated on or before the closing date (إقفال الحسابات). */
export function assertOpen(db: DB, ...dates: (string | null | undefined)[]) {
  const lock = getSettings(db).lock_date;
  if (!lock) return;
  for (const d of dates) {
    if (d && d <= lock) {
      const [y, m, dd] = lock.split('-');
      throw bad(`الحسابات مقفلة لغاية ${dd}/${m}/${y.slice(2)}. لا يمكن إضافة أو تعديل حركات بهذا التاريخ.`);
    }
  }
}
