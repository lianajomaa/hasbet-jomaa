/**
 * Adds clearly-marked demo customers, suppliers and a bazaar for testing.
 * Run on a test database only:  npm run seed:demo
 */
import { openDb } from './db.js';
import { acc } from './ledger.js';
import { ACC } from './seed.js';
import { nextPartyCode } from './routes.js';
import { hashPassword } from './auth.js';

const db = openDb();
const parent = acc(db, ACC.PARTIES);
const ins = db.prepare(
  'INSERT OR IGNORE INTO accounts(code, name, kind, parent_id, region_id, address, phone, credit_limit) VALUES (?,?,?,?,?,?,?,?)',
);
const regionId = (code: string) => (db.prepare('SELECT id FROM regions WHERE code = ?').get(code) as { id: number }).id;
db.transaction(() => {
  const add = (name: string, kind: string, region: string, address: string, limit = 0) => {
    if (db.prepare('SELECT 1 FROM accounts WHERE name = ?').get(name)) return;
    ins.run(nextPartyCode(db, regionId(region)), name, kind, parent, regionId(region), address, '', limit);
  };
  add('زبون تجريبي 1 – محل خضار', 'customer', '02', 'طرابلس', 20000000);
  add('زبون تجريبي 2 – سوبرماركت', 'customer', '02', 'زغرتا');
  add('زبون تجريبي 3 – مطعم', 'customer', '06', 'البداوي');
  add('مزارع تجريبي أ', 'supplier', '01', 'عكار');
  add('مزارع تجريبي ب', 'supplier', '01', 'الضنية');
  add('تاجر تجريبي ج', 'supplier', '01', 'البقاع');
  db.prepare("INSERT OR IGNORE INTO bazaars(id, name) VALUES (1, 'بازار تجريبي')").run();
  db.prepare('UPDATE empty_types SET price = ? WHERE id = 1').run(150000);
  db.prepare('UPDATE packaging SET tare = 2, porterage = 5000 WHERE id = 1').run();
  // demo logins (test databases only): admin / 1234 , cashier / 1234
  const u = db.prepare('INSERT OR IGNORE INTO users(username, name, password_hash, role) VALUES (?,?,?,?)');
  u.run('admin', 'المدير (تجريبي)', hashPassword('1234'), 'admin');
  u.run('cashier', 'كاشير (تجريبي)', hashPassword('1234'), 'cashier');
  db.prepare("INSERT OR IGNORE INTO trucks(id, name, driver) VALUES (1, 'شاحنة تجريبية 17', 'سائق تجريبي')").run();
})();
console.log('Demo data added. Logins: admin / 1234 , cashier / 1234');
db.close();
