import React, { useEffect, useState, type FormEvent } from 'react';
import { api, fmt, num, ROLE_LABEL, setToken, showDate, todayISO, type Role, type User } from '../lib';
import { Confirm, DateInput, go, Pair, useAuth, useBoot, useToast, Win } from '../ui';

/* ================= تسجيل الدخول / إنشاء المدير ================= */
export function Login({ setup, demo = false, onDone }: { setup: boolean; demo?: boolean; onDone: (u: User) => void }) {
  const [username, setUsername] = useState(demo ? 'admin' : '');
  const [name, setName] = useState('');
  const [password, setPassword] = useState(demo ? '1234' : '');
  const [password2, setPassword2] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    if (setup && password !== password2) { setErr('كلمتا المرور غير متطابقتين'); return; }
    try {
      const r = await api.post<{ token: string; user: User }>(setup ? '/api/auth/setup' : '/api/auth/login', { username, name, password });
      setToken(r.token);
      onDone(r.user);
    } catch (x) { setErr((x as Error).message); }
  };
  const row = (label: string, el: React.ReactNode) => (
    <div className="d-row"><span className="d-lbl" style={{ width: 140 }}>{label}</span>{el}</div>
  );
  return (
    <div className="d-app" style={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
      <form className="d-win" style={{ width: '100%', maxWidth: 440 }} onSubmit={submit}>
        <div className="d-title"><img src="/logo.svg" alt="" /><div className="t">Jomaa — {setup ? 'إنشاء حساب المدير' : 'كلمة المرور'}</div></div>
        <div className="d-body" style={{ padding: 16, gap: 8 }}>
          {demo && !setup && (
            <div className="d-hint">
              <div>نسخة تجريبية ببيانات وهمية فقط. الدخول: <bdi dir="ltr" style={{ whiteSpace: 'nowrap' }}><b>admin / 1234</b></bdi> أو <bdi dir="ltr" style={{ whiteSpace: 'nowrap' }}><b>cashier / 1234</b></bdi></div>
              <div dir="ltr" style={{ textAlign: 'left', marginTop: 4 }}>Live demo, sample data only. Log in as <b>admin / 1234</b> or <b>cashier / 1234</b>. Data resets automatically.</div>
            </div>
          )}
          {setup && <div className="d-hint">أول تشغيل: أنشئ حساب المدير. المدير يضيف المحاسب والكاشير لاحقاً من «كلمات المرور».</div>}
          {row('اسم المستخدم', <input id="lg-user" className="d-in" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" />)}
          {setup && row('الاسم الكامل', <input className="d-in" value={name} onChange={(e) => setName(e.target.value)} />)}
          {row('كلمة المرور', <input className="d-in" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={setup ? 'new-password' : 'current-password'} />)}
          {setup && row('تأكيد كلمة المرور', <input className="d-in" type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" />)}
          {err && <div className="d-hint" style={{ color: '#ffb3b3' }}>{err}</div>}
          <div className="d-row" style={{ justifyContent: 'center', marginTop: 6 }}><button className="d-btn green" type="submit" style={{ minWidth: 120 }}>{setup ? 'إنشاء والدخول' : 'دخول'}</button></div>
        </div>
      </form>
    </div>
  );
}

/* ================= المستخدمين والصلاحيات ================= */
export function Users() {
  const toast = useToast();
  const { user: me } = useAuth();
  const [rows, setRows] = useState<(User & { created_at: string })[]>([]);
  const [d, setD] = useState({ username: '', name: '', password: '', role: 'cashier' as Role });
  const [pw, setPw] = useState<{ id: number; value: string } | null>(null);
  const load = () => api.get('/api/users').then(setRows);
  useEffect(() => { load(); }, []);
  const add = async () => {
    try { await api.post('/api/users', d); toast('تمت إضافة المستخدم'); setD({ username: '', name: '', password: '', role: 'cashier' }); load(); } catch (e) { toast((e as Error).message, true); }
  };
  const upd = async (id: number, patch: object) => {
    try { await api.put(`/api/users/${id}`, patch); toast('تم الحفظ'); load(); } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="المستخدمين والصلاحيات">
      <div className="hdr">
        <Pair label="اسم المستخدم"><input className="white" value={d.username} onChange={(e) => setD({ ...d, username: e.target.value })} /></Pair>
        <Pair label="الاسم"><input className="white" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Pair>
        <Pair label="كلمة المرور"><input className="white" type="password" value={d.password} onChange={(e) => setD({ ...d, password: e.target.value })} autoComplete="new-password" /></Pair>
        <Pair label="الصلاحية"><select value={d.role} onChange={(e) => setD({ ...d, role: e.target.value as Role })}>{(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Pair>
        <div><button className="bv green" style={{ width: '100%' }} onClick={add}>+ إضافة مستخدم</button></div>
      </div>
      <div className="scroll">
        <table className="grid">
          <thead><tr><th>المستخدم</th><th>الاسم</th><th>الصلاحية</th><th>فعّال</th><th>كلمة المرور</th></tr></thead>
          <tbody>{rows.map((u) => (
            <tr key={u.id}>
              <td className="t" style={{ direction: 'ltr', textAlign: 'right' }}>{u.username}{u.id === me.id ? ' (أنت)' : ''}</td>
              <td><input defaultValue={u.name} onBlur={(e) => e.target.value !== u.name && upd(u.id, { name: e.target.value })} /></td>
              <td><select value={u.role} onChange={(e) => upd(u.id, { role: e.target.value })}>{(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></td>
              <td className="t"><input type="checkbox" checked={!!u.active} onChange={(e) => upd(u.id, { active: e.target.checked ? 1 : 0 })} /></td>
              <td className="t">
                {pw?.id === u.id ? (
                  <span style={{ display: 'flex', gap: 4 }}>
                    <input type="password" className="white" value={pw.value} onChange={(e) => setPw({ id: u.id, value: e.target.value })} autoComplete="new-password" />
                    <button className="bv green" onClick={() => { upd(u.id, { password: pw.value }); setPw(null); }}>حفظ</button>
                  </span>
                ) : <button className="bv" onClick={() => setPw({ id: u.id, value: '' })}>تغيير</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="box" style={{ marginTop: 10 }}>
        <h3>ماذا يستطيع كل مستخدم؟</h3>
        <p className="note"><b>مدير:</b> كل شيء، ومنها المستخدمين والإعدادات وإقفال الحسابات وفتح التسكير والاستيراد وسجل العمليات.</p>
        <p className="note"><b>محاسب:</b> كل العمل اليومي والتقارير والأرباح والقيود اليدوية والتسكير والحذف، بدون الإعدادات والمستخدمين.</p>
        <p className="note"><b>كاشير:</b> فواتير المبيع والاستلام والمقبوضات والفراغة وأسعار اليوم وكشوفات الحساب. لا يحذف ولا يرى الأرباح.</p>
      </div>
    </Win>
  );
}

export function ChangePassword() {
  const toast = useToast();
  const [o, setO] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const save = async () => {
    if (p1 !== p2) { toast('كلمتا المرور غير متطابقتين', true); return; }
    try { await api.post('/api/auth/password', { old_password: o, new_password: p1 }); toast('تم تغيير كلمة المرور'); go('menu'); } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="تغيير كلمة المرور">
      <div style={{ display: 'grid', gap: 8, maxWidth: 420 }}>
        <Pair label="الحالية"><input type="password" className="white" value={o} onChange={(e) => setO(e.target.value)} autoComplete="current-password" /></Pair>
        <Pair label="الجديدة"><input type="password" className="white" value={p1} onChange={(e) => setP1(e.target.value)} autoComplete="new-password" /></Pair>
        <Pair label="تأكيد"><input type="password" className="white" value={p2} onChange={(e) => setP2(e.target.value)} autoComplete="new-password" /></Pair>
        <div className="bar"><button className="bv green" onClick={save}>حفظ</button></div>
      </div>
    </Win>
  );
}

/* ================= سجل العمليات ================= */
export function Audit() {
  const [date, setDate] = useState(todayISO());
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get(`/api/audit?date=${date}`).then(setRows); }, [date]);
  return (
    <Win title="سجل العمليات">
      <div className="filters"><Pair label="التاريخ"><DateInput value={date} onChange={setDate} /></Pair></div>
      <div className="scroll tall">
        <table className="grid">
          <thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>الطلب</th><th>النتيجة</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td className="t" colSpan={5}>لا يوجد عمليات بهذا التاريخ.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className={r.status >= 400 ? 'bad' : ''}>
                <td className="calc">{r.at.slice(11, 16)}</td><td className="t">{r.username}</td><td className="t">{r.summary}</td>
                <td className="t" style={{ direction: 'ltr', textAlign: 'right', fontSize: 12 }}>{r.method} {r.url}</td>
                <td className="t">{r.status < 400 ? 'تمّت' : 'رُفضت'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Win>
  );
}

/* ================= إقفال الحسابات ================= */
export function PeriodLock() {
  const { boot, reload } = useBoot();
  const toast = useToast();
  const [date, setDate] = useState(boot.settings.lock_date || '');
  const [ask, setAsk] = useState(false);
  const save = async (d: string) => {
    setAsk(false);
    try { await api.post('/api/period-lock', { date: d }); await reload(); toast(d ? `تم إقفال الحسابات لغاية ${showDate(d)}` : 'تم فتح كل الفترات'); } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="إقفال الحسابات">
      <div className="cards">
        <div className="card"><div className="k">مقفلة لغاية</div><div className="v" style={{ textAlign: 'start' }}>{boot.settings.lock_date ? showDate(boot.settings.lock_date) : 'لا يوجد إقفال'}</div></div>
      </div>
      <p className="note" style={{ fontSize: 13 }}>بعد الإقفال لا يستطيع أحد إضافة أو تعديل أو حذف فواتير أو استلامات أو سندات أو قيود بتاريخ قبل أو يساوي تاريخ الإقفال. استعمله آخر الشهر أو آخر السنة بعد مراجعة الحسابات.</p>
      <div className="filters">
        <Pair label="إقفال لغاية"><DateInput value={date} onChange={setDate} /></Pair>
        <button className="bv green" onClick={() => date && setAsk(true)}>إقفال</button>
        {boot.settings.lock_date && <button className="bv maroon" onClick={() => save('')}>إلغاء الإقفال</button>}
      </div>
      {ask && <Confirm text={`إقفال كل الحركات لغاية ${showDate(date)}؟`} onYes={() => save(date)} onNo={() => setAsk(false)} />}
    </Win>
  );
}

/* ================= استيراد ================= */
/** Minimal CSV parser (comma or semicolon or tab, quoted fields). */
function parseCSV(text: string) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = [',', ';', '\t'].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const split = (l: string) => {
    const out: string[] = [];
    let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === sep && !q) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  };
  const head = split(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((l) => { const v = split(l); return Object.fromEntries(head.map((h, i) => [h, v[i] ?? ''])); });
}

const KIND_WORDS: Record<string, 'customer' | 'supplier'> = { customer: 'customer', 'زبون': 'customer', supplier: 'supplier', 'مورد': 'supplier', 'مزارع': 'supplier' };

export function Import() {
  const toast = useToast();
  const { reload } = useBoot();
  const [date, setDate] = useState(todayISO());
  const [rows, setRows] = useState<any[]>([]);
  const [kind, setKind] = useState<'opening' | 'items'>('opening');
  const [result, setResult] = useState('');
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const raw = parseCSV(await f.text());
    setRows(kind === 'opening'
      ? raw.map((r) => ({ code: r.code ?? r['رقم الحساب'] ?? '', name: r.name ?? r['الاسم'] ?? '', kind: KIND_WORDS[(r.kind ?? r['النوع'] ?? '').trim()] ?? 'customer',
          balance: num(r.balance ?? r['الرصيد']), empties: num(r.empties ?? r['فراغة']), phone: r.phone ?? r['الهاتف'] ?? '', address: r.address ?? r['العنوان'] ?? '' }))
      : raw.map((r) => ({ id: num(r.id ?? r['رقم الصنف']), name: r.name ?? r['اسم الصنف'] ?? '' })));
    setResult('');
  };
  const run = async () => {
    try {
      if (kind === 'opening') {
        const r = await api.post('/api/import/opening', { date, rows });
        setResult(`حسابات جديدة: ${r.created} · أرصدة مسجّلة: ${r.posted}${r.errors.length ? ' · أخطاء: ' + r.errors.join('، ') : ''}`);
      } else {
        const r = await api.post('/api/import/items', { rows });
        setResult(`أصناف جديدة: ${r.added} · معدّلة: ${r.updated}`);
      }
      toast('تم الاستيراد'); setRows([]); reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="استيراد من البرنامج القديم">
      <div className="filters">
        <Pair label="نوع الاستيراد">
          <select value={kind} onChange={(e) => { setKind(e.target.value as 'opening' | 'items'); setRows([]); }}>
            <option value="opening">أرصدة افتتاحية (زبائن وموردين)</option><option value="items">ملف الأصناف</option>
          </select>
        </Pair>
        {kind === 'opening' && <Pair label="تاريخ الرصيد"><DateInput value={date} onChange={setDate} /></Pair>}
        <input type="file" accept=".csv,.txt" style={{ width: 'auto', background: '#fff' }} onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
      <div className="box">
        <h3>شكل الملف (CSV)</h3>
        {kind === 'opening' ? (
          <p className="note" style={{ fontSize: 13, direction: 'ltr', textAlign: 'right' }}>name,kind,balance,empties,phone,address,code<br />محل أبو علي,زبون,12500000,4,03123456,طرابلس,<br />مزارع البقاع,مورد,21190000,0,,,</p>
        ) : (
          <p className="note" style={{ fontSize: 13, direction: 'ltr', textAlign: 'right' }}>id,name<br />117,طويل<br />118,طويل وسط</p>
        )}
        <p className="note">من Excel: «حفظ باسم» ← CSV UTF-8. الرصيد للزبون = المبلغ الذي عليه، وللمورد = المبلغ الذي له. الأعمدة بالعربي مقبولة أيضاً (الاسم، النوع، الرصيد، فراغة، الهاتف، العنوان).</p>
      </div>
      {rows.length > 0 && (
        <>
          <div className="scroll tall" style={{ marginTop: 10 }}>
            <table className="grid">
              <thead><tr>{Object.keys(rows[0]).map((k) => <th key={k}>{k}</th>)}</tr></thead>
              <tbody>{rows.slice(0, 300).map((r, i) => <tr key={i}>{Object.entries(r).map(([k, v]) => <td key={k} className="t">{typeof v === 'number' ? fmt(v) : String(v)}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <div className="bar"><span className="info">{rows.length} سطر</span><button className="bv green" onClick={run}>استيراد</button></div>
        </>
      )}
      {result && <p className="note" style={{ fontWeight: 800, fontSize: 14 }}>{result}</p>}
    </Win>
  );
}

/* ================= إنهاء البرنامج ================= */
export function Shutdown() {
  const [done, setDone] = useState(false);
  const toast = useToast();
  const stop = async () => {
    try { await api.post('/api/system/shutdown'); setDone(true); } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Win title="إنهاء البرنامج">
      {done ? (
        <p style={{ fontWeight: 800, fontSize: 16 }}>تم إيقاف Jomaa. يمكنك إغلاق هذه النافذة. لتشغيله من جديد اضغط على أيقونة Jomaa على سطح المكتب.</p>
      ) : (
        <>
          <p style={{ fontWeight: 700 }}>إيقاف Jomaa يقطع الاتصال عن كل الأجهزة في المحل. تأكد أن لا أحد يُدخل فاتورة الآن.</p>
          <div className="bar"><button className="bv maroon" onClick={stop}>إيقاف Jomaa</button><button className="bv" onClick={() => go('menu')}>رجوع</button></div>
        </>
      )}
    </Win>
  );
}
