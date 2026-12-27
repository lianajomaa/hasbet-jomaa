import { useCallback, useEffect, useState } from 'react';
import { api, can, getToken, setToken, type Boot, type Role, type User } from './lib';
import { AuthContext, BootContext, parseHash, ToastHost, Win, type Route } from './ui';
import { Audit, ChangePassword, Import, Login, PeriodLock, Shutdown, Users } from './screens/Admin';
import { Params } from './screens/Files';
import Menu from './d/Menu';
import Receipt from './d/Receipt';
import Sale from './d/Sale';
import Settle from './d/Settle';
import Cash from './d/Cash';
import Jv from './d/Jv';
import SupInv from './d/SupInv';
import { Customers, GridFile } from './d/Files';
import { Balances2, Compare, Detailed, ItemMove, SalesSettle, Statement, Suppliers, Trial } from './d/Reports';

/** minimum role per screen (the server enforces the same rules) */
export const SCREEN_ROLE: Record<string, Role> = {
  users: 'admin', audit: 'admin', import: 'admin', lock: 'admin', params: 'admin', shutdown: 'admin',
  trial2: 'accountant', jv: 'accountant', customers: 'cashier',
};

function Screen({ r }: { r: Route }) {
  switch (r.name) {
    case 'sale': return <Sale key={'s' + (r.id ?? '')} id={r.id} />;
    case 'receipt': return <Receipt key={'r' + (r.id ?? '')} id={r.id} />;
    case 'settle': return <Settle key={'t' + (r.id ?? '')} id={r.id} />;
    case 'cash': return <Cash />;
    case 'jv': return <Jv />;
    case 'sup-invoices': return <SupInv />;
    case 'stmt': return <Statement key={r.id} id={r.id} />;
    case 'detailed': return <Detailed />;
    case 'suppliers': return <Suppliers />;
    case 'compare': return <Compare />;
    case 'balances2': return <Balances2 />;
    case 'trial2': return <Trial />;
    case 'sales-settle': return <SalesSettle />;
    case 'item-move': return <ItemMove />;
    case 'customers': return <Customers />;
    case 'items': case 'regions': case 'packaging': return <GridFile key={r.name} which={r.name} />;
    case 'params': return <Params />;
    case 'users': return <Users />;
    case 'audit': return <Audit />;
    case 'password': return <ChangePassword />;
    case 'lock': return <PeriodLock />;
    case 'import': return <Import />;
    case 'shutdown': return <Shutdown />;
    default: return <Menu />;
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [boot, setBoot] = useState<Boot | null>(null);
  const [err, setErr] = useState('');
  const [route, setRoute] = useState<Route>(parseHash());
  const [demo, setDemo] = useState(false);

  const reload = useCallback(async () => {
    try { setBoot(await api.get<Boot>('/api/bootstrap')); setErr(''); } catch (e) { setErr((e as Error).message); }
  }, []);

  // who am I?
  useEffect(() => {
    (async () => {
      try {
        const s = await api.get<{ needs_setup: boolean; demo?: boolean }>('/api/auth/status');
        setDemo(!!s.demo);
        setNeedsSetup(s.needs_setup);
        if (!s.needs_setup && getToken()) setUser(await api.get<User>('/api/auth/me'));
      } catch (e) {
        if (!String((e as Error).message).includes('الدخول')) setErr((e as Error).message);
      }
    })();
  }, []);
  useEffect(() => { if (user) reload(); }, [user, reload]);

  const logout = useCallback(() => {
    api.post('/api/auth/logout').catch(() => {});
    setToken(''); setUser(null); setBoot(null); setNeedsSetup(false);
  }, []);
  useEffect(() => {
    const h = () => { setToken(''); setUser(null); setBoot(null); };
    window.addEventListener('jomaa:logout', h);
    return () => window.removeEventListener('jomaa:logout', h);
  }, []);

  useEffect(() => {
    const h = () => { setRoute(parseHash()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  useEffect(() => {
    // Esc goes back to the main menu, like closing a window in the old program
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.modal-back, .d-modal-back, .qr-back')) location.hash = '/menu'; };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  if (err) return <div className="loading">تعذّر الاتصال بالخادم: {err}<br />تأكد أن Jomaa شغّال (start.bat).</div>;
  if (needsSetup === null) return <div className="loading">Jomaa…</div>;
  if (!user) return <ToastHost><Login setup={needsSetup} demo={demo} onDone={(u) => { setNeedsSetup(false); setUser(u); }} /></ToastHost>;
  if (!boot) return <div className="loading">Jomaa…</div>;

  const need = SCREEN_ROLE[route.name];
  return (
    <AuthContext.Provider value={{ user, logout }}>
      <BootContext.Provider value={{ boot, reload }}>
        <ToastHost>
          <div className="d-app">
            {need && !can(user, need) ? (
              <Win title="غير مسموح"><p style={{ fontWeight: 700 }}>هذه الشاشة تحتاج صلاحية أعلى. اطلب من المدير.</p></Win>
            ) : (
              <Screen r={route} />
            )}
          </div>
        </ToastHost>
      </BootContext.Provider>
    </AuthContext.Provider>
  );
}
