import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DB } from './db.js';
import { bad, HttpError, n, notFound } from './ledger.js';

export type Role = 'admin' | 'accountant' | 'cashier';
export type User = { id: number; username: string; name: string; role: Role; active: number };

declare module 'fastify' {
  interface FastifyRequest {
    user?: User;
  }
}

/* ---------- passwords (scrypt, built into Node) ---------- */
export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
export function verifyPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

/* ---------- permissions ---------- */
const ALL: Role[] = ['admin', 'accountant', 'cashier'];
const ACCT: Role[] = ['admin', 'accountant'];
const ADMIN: Role[] = ['admin'];
type Rule = { m: string[] | '*'; re: RegExp; roles: Role[] };

/** First matching rule wins. Anything not listed is open to every signed-in user. */
const RULES: Rule[] = [
  { m: '*', re: /^\/api\/users/, roles: ADMIN },
  { m: '*', re: /^\/api\/audit/, roles: ADMIN },
  { m: '*', re: /^\/api\/import/, roles: ADMIN },
  { m: '*', re: /^\/api\/system/, roles: ADMIN },
  { m: ['PUT'], re: /^\/api\/settings/, roles: ADMIN },
  { m: ['POST'], re: /^\/api\/period-lock/, roles: ADMIN },
  { m: ['POST'], re: /^\/api\/receipts\/\d+\/unsettle/, roles: ADMIN },
  { m: ['DELETE'], re: /^\/api\//, roles: ACCT },
  { m: '*', re: /^\/api\/journal/, roles: ACCT },
  { m: '*', re: /^\/api\/jv/, roles: ACCT },
  { m: '*', re: /^\/api\/reports\/(trial-balance|trial2|pnl|balance-sheet)/, roles: ACCT },
  { m: ['POST'], re: /^\/api\/receipts\/(\d+\/settle|auto-settle)/, roles: ACCT },
  { m: ['POST'], re: /^\/api\/bazaars\/\d+\/settle/, roles: ACCT },
  { m: ['POST', 'PUT'], re: /^\/api\/master\//, roles: ACCT },
  { m: ['PUT'], re: /^\/api\/accounts\//, roles: ACCT },
  { m: ['POST', 'PUT'], re: /^\/api\/workers/, roles: ACCT },
  { m: ['POST'], re: /^\/api\/backup/, roles: ACCT },
];

export function allowed(role: Role, method: string, path: string) {
  for (const r of RULES) {
    if ((r.m === '*' || r.m.includes(method)) && r.re.test(path)) return r.roles.includes(role);
  }
  return ALL.includes(role);
}

const OPEN = /^\/api\/auth\/(status|setup|login)$/;

/**
 * Public demo (JOMAA_DEMO=1, used by render.yaml): sample data only. Visitors can try every screen,
 * but cannot shut the server down, change logins, back up or import, so the demo stays usable for the next person.
 */
export const DEMO = process.env.JOMAA_DEMO === '1';
const DEMO_BLOCKED = /^\/api\/(system\/shutdown|users(\/.*)?|auth\/(password|setup)|backup|import\/.*)$/;

export function registerAuth(app: FastifyInstance, db: DB) {
  db.prepare("DELETE FROM sessions WHERE last_seen < datetime('now', '-30 days')").run();

  const userBy = db.prepare(
    `SELECT u.id, u.username, u.name, u.role, u.active FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND u.active = 1`,
  );
  const touch = db.prepare("UPDATE sessions SET last_seen = CURRENT_TIMESTAMP WHERE token = ?");

  app.addHook('onRequest', async (req: FastifyRequest) => {
    const path = req.url.split('?')[0];
    if (DEMO && req.method !== 'GET' && DEMO_BLOCKED.test(path)) throw new HttpError(403, 'غير متاح في النسخة التجريبية (Not available in the demo)');
    if (!path.startsWith('/api/') || OPEN.test(path)) return;
    const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const user = token ? (userBy.get(token) as User | undefined) : undefined;
    if (!user) throw new HttpError(401, 'سجّل الدخول من جديد');
    touch.run(token);
    req.user = user;
    if (!allowed(user.role, req.method, path)) throw new HttpError(403, 'ليس لديك صلاحية لهذه العملية');
  });

  // audit every change (not reads)
  const audit = db.prepare('INSERT INTO audit_log(user_id, username, method, url, status, summary) VALUES (?,?,?,?,?,?)');
  app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'GET' || !req.url.startsWith('/api/')) return;
    const path = req.url.split('?')[0];
    if (path === '/api/auth/login' && reply.statusCode !== 200) {
      audit.run(null, String((req.body as { username?: string })?.username ?? ''), req.method, path, reply.statusCode, 'محاولة دخول فاشلة');
      return;
    }
    if (!req.user && path !== '/api/auth/login') return;
    audit.run(req.user?.id ?? null, req.user?.username ?? String((req.body as { username?: string })?.username ?? ''), req.method, path, reply.statusCode, summarize(req));
  });

  /* ---------- auth routes ---------- */
  app.get('/api/auth/status', () => ({ demo: DEMO, needs_setup: (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c === 0 }));

  app.post('/api/auth/setup', (req) => {
    const count = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
    if (count > 0) throw bad('تم إنشاء المدير من قبل');
    const b = req.body as { username?: string; name?: string; password?: string };
    const u = createUser(db, { username: b.username, name: b.name, password: b.password, role: 'admin' });
    return login(db, u.username, b.password!);
  });

  app.post('/api/auth/login', (req) => {
    const b = req.body as { username?: string; password?: string };
    return login(db, String(b.username ?? ''), String(b.password ?? ''));
  });

  app.post('/api/auth/logout', (req) => {
    const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return { ok: true };
  });

  app.get('/api/auth/me', (req) => req.user);

  /** Password prompt of protected reports (e.g. تقرير النقلات): re-enter your own password. */
  app.post('/api/auth/check-password', (req) => {
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
    if (!verifyPassword(String((req.body as { password?: string })?.password ?? ''), row.password_hash)) throw bad('كلمة المرور غير صحيحة');
    return { ok: true };
  });

  app.post('/api/auth/password', (req) => {
    const b = req.body as { old_password?: string; new_password?: string };
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
    if (!verifyPassword(String(b.old_password ?? ''), row.password_hash)) throw bad('كلمة المرور الحالية غير صحيحة');
    checkPassword(b.new_password);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(b.new_password!), req.user!.id);
    return { ok: true };
  });

  /* ---------- users (admin) ---------- */
  app.get('/api/users', () => db.prepare('SELECT id, username, name, role, active, created_at FROM users ORDER BY id').all());
  app.post('/api/users', (req) => createUser(db, req.body as never));
  app.put('/api/users/:id', (req) => {
    const id = n((req.params as { id: string }).id);
    const b = req.body as { name?: string; role?: Role; active?: number; password?: string };
    const u = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id) as { id: number; role: Role } | undefined;
    if (!u) throw notFound('المستخدم غير موجود');
    if (u.id === req.user!.id && ((b.role && b.role !== 'admin') || b.active === 0)) throw bad('لا يمكنك إلغاء صلاحية المدير عن نفسك');
    if (b.role && !ALL.includes(b.role)) throw bad('صلاحية غير معروفة');
    if (b.name !== undefined) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(b.name, id);
    if (b.role) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(b.role, id);
    if (b.active !== undefined) {
      db.prepare('UPDATE users SET active = ? WHERE id = ?').run(b.active ? 1 : 0, id);
      if (!b.active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    if (b.password) {
      checkPassword(b.password);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(b.password), id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    return db.prepare('SELECT id, username, name, role, active FROM users WHERE id = ?').get(id);
  });

  app.get('/api/audit', (req) => {
    const { date } = req.query as { date?: string };
    return db
      .prepare(`SELECT * FROM audit_log ${date ? "WHERE substr(at,1,10) = ?" : ''} ORDER BY id DESC LIMIT 1000`)
      .all(...(date ? [date] : []));
  });
}

function checkPassword(pw: unknown) {
  if (typeof pw !== 'string' || pw.length < 4) throw bad('كلمة المرور يجب أن تكون 4 أحرف على الأقل');
}

function createUser(db: DB, b: { username?: string; name?: string; password?: string; role?: Role }) {
  const username = String(b.username ?? '').trim();
  if (!/^[\w.\-؀-ۿ]{2,30}$/.test(username)) throw bad('اسم المستخدم غير صالح (حرفين على الأقل، بدون مسافات)');
  checkPassword(b.password);
  const role = b.role && ALL.includes(b.role) ? b.role : 'cashier';
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw bad('اسم المستخدم مستعمل');
  const r = db.prepare('INSERT INTO users(username, name, password_hash, role) VALUES (?,?,?,?)').run(username, b.name ?? '', hashPassword(b.password!), role);
  return db.prepare('SELECT id, username, name, role, active FROM users WHERE id = ?').get(r.lastInsertRowid) as User;
}

function login(db: DB, username: string, password: string) {
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim()) as (User & { password_hash: string }) | undefined;
  if (!row || !row.active || !verifyPassword(password, row.password_hash)) throw new HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة');
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token, user_id) VALUES (?, ?)').run(token, row.id);
  return { token, user: { id: row.id, username: row.username, name: row.name, role: row.role, active: row.active } };
}

const LABELS: [RegExp, string][] = [
  [/^\/api\/sales$/, 'فاتورة مبيع جديدة'], [/^\/api\/sales\/\d+$/, 'تعديل/حذف فاتورة'],
  [/^\/api\/receipts$/, 'استلام جديد'], [/^\/api\/receipts\/\d+$/, 'تعديل/حذف استلام'],
  [/settle$/, 'تسكير'], [/unsettle$/, 'فتح تسكير'], [/^\/api\/vouchers/, 'سند قبض/دفع'],
  [/^\/api\/journal/, 'قيد يدوي'], [/^\/api\/settings/, 'تعديل الإعدادات'], [/^\/api\/users/, 'المستخدمين'],
  [/^\/api\/master/, 'ملفات أساسية'], [/^\/api\/accounts/, 'حسابات'], [/^\/api\/auth\/login/, 'تسجيل دخول'],
  [/^\/api\/period-lock/, 'إقفال الحسابات'], [/^\/api\/cash-closing/, 'إقفال الصندوق'], [/^\/api\/import/, 'استيراد'],
];
function summarize(req: FastifyRequest) {
  const path = req.url.split('?')[0];
  const label = LABELS.find(([re]) => re.test(path))?.[1] ?? '';
  return `${req.method === 'DELETE' ? 'حذف: ' : ''}${label}`;
}
