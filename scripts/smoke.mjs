// End-to-end check of the accounting flow against a throwaway database.
// Usage: node scripts/smoke.mjs   (server must be started with JOMAA_DATA_DIR pointing to a temp folder)
const B = process.env.BASE ?? 'http://localhost:5099';
let TOKEN = '';
const j = async (method, url, body) => {
  const headers = { ...(body ? { 'content-type': 'application/json' } : {}), ...(TOKEN ? { authorization: 'Bearer ' + TOKEN } : {}) };
  const r = await fetch(B + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const t = await r.json();
  if (!r.ok) throw new Error(`${method} ${url} -> ${r.status} ${t.error}`);
  return t;
};
const eq = (a, b, m) => { if (Math.abs(a - b) > 0.001) throw new Error(`${m}: expected ${b}, got ${a}`); console.log('  ok', m, '=', a); };
const _d = new Date();
const today = `${_d.getFullYear()}-${String(_d.getMonth() + 1).padStart(2, '0')}-${String(_d.getDate()).padStart(2, '0')}`;
const fails = async (fn, what) => { try { await fn(); } catch (e) { console.log('  ok', what, '->', String(e.message).slice(0, 70)); return; } throw new Error('should have failed: ' + what); };

// auth: unauthenticated calls are refused, then log in as the demo admin
await fails(() => j('GET', '/api/bootstrap'), 'request without login refused');
TOKEN = (await j('POST', '/api/auth/login', { username: 'admin', password: '1234' })).token;

const sup = (await j('GET', '/api/accounts?kind=supplier'))[0];
const cust = (await j('GET', '/api/accounts?kind=customer'))[0];
await j('PUT', '/api/settings', { next_sale_no: 5613, next_receipt_no: 2783, rounding: 1000, commission_rate: 8 });

// account numbers: 4111 + region number + 3 digits
eq(Number(sup.code), 41111000, 'first supplier in region 01 = 41111000');
const regions = await j('GET', '/api/master/regions');
const nc = await j('GET', `/api/accounts/next-code?region_id=${regions.find((r) => r.code === '02').id}`);
eq(Number(nc.code), 41112002, 'next customer number in region 02 (two demo customers already) = 41112002');

// consignment receipt: 10 crates (all sold before تسكير), porterage 50,000 deducted from farmer
const rc = await j('POST', '/api/receipts', { date: today, type: 'consignment', supplier_id: sup.id, truck_no: '17', porterage: 50000,
  lines: [{ item_id: 120, packaging_id: 1, qty: 10 }], empties: [{ empty_type_id: 1, received: 0, delivered: 20, price: 150000 }] });
eq(rc.id, 2783, 'receipt number continues from old system');
const lot = rc.lines[0].id;

// sale: 10 crates, gross 190kg, tare 2/crate -> net 170 * 45,000 = 7,650,000 ; porterage 10*5000 = 50,000 ; payment 5,000,000
const s = await j('POST', '/api/sales', { date: today, type: 'sale', customer_id: cust.id, porterage: 50000, payment: 5000000,
  lines: [{ item_id: 120, packaging_id: 1, receipt_line_id: lot, qty: 10, gross: 190, price: 45000, empties: 10 }],
  empties: [{ empty_type_id: 1, given: 10, returned: 4, broken: 1, price: 150000 }] });
eq(s.id, 5613, 'sale number continues from old system');
eq(s.subtotal, 7650000, 'sale subtotal');
eq(s.net, 7850000, 'sale net (7,650,000 + 50,000 porterage + 150,000 broken crate)');

let c = await j('GET', `/api/accounts/${cust.id}`);
eq(c.balance, 2850000, 'customer balance after payment');
eq(c.empties[0].balance, 5, 'customer crates (10 given - 4 returned - 1 broken)');

// overselling must fail
try { await j('POST', '/api/sales', { date: today, type: 'sale', customer_id: cust.id, lines: [{ item_id: 120, receipt_line_id: lot, qty: 95, price: 1 }] }); throw new Error('oversell accepted'); }
catch (e) { if (String(e).includes('oversell')) throw e; console.log('  ok oversell rejected'); }

// settlement (old program): net = sales − commission − نقل − عتالة (sold packages × rate) − plastic − carton
const pv = await j('GET', `/api/receipts/${rc.id}/settlement`);
eq(pv.sales, 7650000, 'lot sales');
eq(pv.commission, 612000, 'commission 8%');
eq(pv.transport, 50000, 'نقل defaults to the receipt نقل وعتالة');
eq(pv.porterage, 50000, 'عتالة automatic: 10 crates sold × 5,000');
eq(pv.net, 6938000, 'farmer net (7,650,000 - 612,000 - 50,000 - 50,000 = 6,938,000)');
const unsold = await j('POST', '/api/receipts', { date: today, type: 'consignment', supplier_id: sup.id, lines: [{ item_id: 120, packaging_id: 1, qty: 3 }] });
await fails(() => j('POST', `/api/receipts/${unsold.id}/settle`, { date: today }), 'تسكير refused while goods are unsold');
await j('DELETE', `/api/receipts/${unsold.id}`);
await j('POST', `/api/receipts/${rc.id}/settle`, { date: today });
const sp = await j('GET', `/api/accounts/${sup.id}`);
eq(sp.balance, -6938000, 'farmer balance (we owe him)');

// pay the farmer 3,000,000 with a cash voucher (مدفوعات نقدية)
const cv = await j('POST', '/api/cash-vouchers', { date: today, mode: 'cash_out', lines: [{ account_id: sup.id, amount: 3000000 }] });
eq(cv.lines[0].amount_usd, 2000, 'voucher $ column = 3,000,000 / 1500');
eq((await j('GET', `/api/accounts/${sup.id}`)).balance, -3938000, 'farmer balance after payment');

// editing a sale on a closed lot must fail
try { await j('PUT', `/api/sales/${s.id}`, { date: today, type: 'sale', customer_id: cust.id, lines: [{ item_id: 120, receipt_line_id: lot, qty: 5, price: 1 }] }); throw new Error('edit accepted'); }
catch (e) { if (String(e).includes('edit accepted')) throw e; console.log('  ok edit on closed lot rejected'); }

// trial balance must balance
const tb = await j('GET', '/api/reports/trial-balance');
const d = tb.reduce((a, r) => a + r.debit, 0), cr = tb.reduce((a, r) => a + r.credit, 0);
eq(d - cr, 0, 'trial balance difference');
const cash = tb.find((r) => r.code === '53000001');
eq(cash.debit - cash.credit, 2000000, 'cash (5,000,000 in - 3,000,000 out)');

// كشف حساب: statement for the customer with the old program's descriptions
const st2 = await j('GET', `/api/reports/statement2?from_code=${cust.code}`);
eq(st2[0].closing, 2850000, 'statement2 closing');
if (!st2[0].lines.some((l) => l.description === 'ف.بيع رقم 5613')) throw new Error('statement description ف.بيع missing');
console.log('  ok statement shows ف.بيع رقم 5613');
const commission = tb.find((r) => r.code === '70110002');
eq(commission.credit, 612000, 'commission income');

// purchase receipt + sale from it -> revenue in 4100
const rp = await j('POST', '/api/receipts', { date: today, type: 'purchase', supplier_id: sup.id, lines: [{ item_id: 131, packaging_id: 7, qty: 20, price: 300000 }], payment: 1000000 });
eq(rp.net, 6000000, 'purchase net');
await j('POST', '/api/sales', { date: today, type: 'sale', customer_id: cust.id, lines: [{ item_id: 131, packaging_id: 7, receipt_line_id: rp.lines[0].id, qty: 2, price: 412345 }] });
const daily = await j('GET', `/api/reports/daily-sales?date=${today}`);
eq(daily.sales.length, 2, 'daily sales count');
eq(daily.sales[1].net, 825000, 'buyer pays no عتالة unless his file or the packaging has one; rounding to 1,000 (824,690 -> 825,000)');
const tb2 = await j('GET', '/api/reports/trial-balance');
eq(tb2.reduce((a, r) => a + r.debit - r.credit, 0), 0, 'trial balance still balanced');
const st = await j('GET', `/api/reports/statement/${cust.id}`);
eq(st.closing, 2850000 + 825000, 'customer statement closing');

// ---------- phase 2 features ----------
// manual journal: expense paid in cash
const rent = (await j('GET', '/api/accounts?kind=all')).find((a) => a.code === '62600001');
const cashAcc = (await j('GET', '/api/accounts?kind=all')).find((a) => a.code === '53000001');
await fails(() => j('POST', '/api/journal', { date: today, description: 'x', lines: [{ account_id: rent.id, debit: 100 }, { account_id: cashAcc.id, credit: 90 }] }), 'unbalanced manual entry rejected');
await j('POST', '/api/journal', { date: today, description: 'إيجار', lines: [{ account_id: rent.id, debit: 500000 }, { account_id: cashAcc.id, credit: 500000 }] });
const pnl = await j('GET', `/api/reports/pnl?from=${today}&to=${today}`);
// income: commission 612,000 + porterage 100,000 + broken crate 150,000 + sales 824,690 + rounding 310 ; expenses: purchases 6,000,000 + rent 500,000
eq(pnl.profit, 612000 + 50000 + 50000 + 150000 + 824690 + 310 - 6000000 - 500000 + 50000, 'profit and loss');

// cash closing: counted 100,000 less than expected
const cc = await j('GET', `/api/cash-closing?date=${today}`);
const closing = await j('POST', '/api/cash-closing', { date: today, counted: cc.expected - 100000 });
eq(closing.difference, -100000, 'cash closing difference');
eq((await j('GET', '/api/reports/trial-balance')).reduce((a, r) => a + r.debit - r.credit, 0), 0, 'balanced after cash closing');

// manual crates: customer returns 3 crates
await j('POST', '/api/empties', { date: today, account_id: cust.id, empty_type_id: 1, returned: 3 });
eq((await j('GET', `/api/accounts/${cust.id}`)).empties[0].balance, 2, 'customer crates after manual return');

// workers: add, record wage, pay
const w = await j('POST', '/api/workers', { name: 'عامل تجريبي', daily_wage: 800000 });
await j('POST', '/api/workers/wages', { date: today, entries: [{ worker_id: w.id, amount: 800000 }] });
await j('POST', '/api/vouchers', { date: today, kind: 'out', account_id: w.account_id, amount: 500000 });
eq((await j('GET', '/api/workers')).find((x) => x.id === w.id).balance, -300000, 'worker still owed 300,000');

// day prices
await j('PUT', '/api/day-prices', { date: today, prices: [{ item_id: 120, price: 47000 }] });
eq((await j('GET', `/api/day-prices?date=${today}`)).find((p) => p.item_id === 120).price, 47000, 'day price saved');

// auto settle: new consignment fully sold
const r2 = await j('POST', '/api/receipts', { date: today, type: 'consignment', supplier_id: sup.id, lines: [{ item_id: 135, packaging_id: 7, qty: 5 }] });
await j('POST', '/api/sales', { date: today, type: 'sale', customer_id: cust.id, lines: [{ item_id: 135, packaging_id: 7, receipt_line_id: r2.lines[0].id, qty: 5, price: 200000 }] });
const auto = await j('POST', '/api/receipts/auto-settle', { date: today });
eq(auto.done.includes(r2.id) ? 1 : 0, 1, 'auto-settle closed the fully sold receipt');

// opening balances import
const imp = await j('POST', '/api/import/opening', { date: today, rows: [{ name: 'زبون قديم', kind: 'customer', balance: 1500000, empties: 7 }, { name: 'مزارع قديم', kind: 'supplier', balance: 2000000 }] });
eq(imp.created, 2, 'opening import created accounts');
const old = (await j('GET', '/api/accounts?kind=customer')).find((a) => a.name === 'زبون قديم');
eq(old.balance, 1500000, 'opening customer balance');
eq(old.empties, 7, 'opening customer crates');

// item movement
const mv = await j('GET', '/api/reports/item-movement?item_id=120');
eq(mv[mv.length - 1].balance, 0, 'item movement running qty (10 in - 10 out)');

// period lock: nothing on/before the lock date can change
await j('POST', '/api/period-lock', { date: today });
await fails(() => j('POST', '/api/vouchers', { date: today, kind: 'in', account_id: cust.id, amount: 1000 }), 'locked period refuses new voucher');
await fails(() => j('DELETE', `/api/sales/${s.id}`), 'locked period refuses delete');
await j('POST', '/api/period-lock', { date: '' });

// permissions: cashier can sell but not delete or change settings
TOKEN = (await j('POST', '/api/auth/login', { username: 'cashier', password: '1234' })).token;
await fails(() => j('PUT', '/api/settings', { rounding: 1 }), 'cashier cannot change settings');
await fails(() => j('DELETE', `/api/vouchers/1`), 'cashier cannot delete');
await fails(() => j('GET', '/api/reports/pnl'), 'cashier cannot see profit');
await j('POST', '/api/vouchers', { date: today, kind: 'in', account_id: cust.id, amount: 1000 });
console.log('  ok cashier can enter vouchers');
TOKEN = (await j('POST', '/api/auth/login', { username: 'admin', password: '1234' })).token;
const audit = await j('GET', '/api/audit');
eq(audit.length > 10 ? 1 : 0, 1, 'audit log records changes');
eq((await j('GET', '/api/reports/trial-balance')).reduce((a, r) => a + r.debit - r.credit, 0), 0, 'final trial balance');
console.log('\nALL CHECKS PASSED');
