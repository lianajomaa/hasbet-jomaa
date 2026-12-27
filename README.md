# Jomaa — نظام الحسبة

[![CI](https://github.com/lianajomaa/hasbet-jomaa/actions/workflows/ci.yml/badge.svg)](https://github.com/lianajomaa/hasbet-jomaa/actions/workflows/ci.yml)

Jomaa is a desktop-style web app for a produce-market commission shop (حسبة). It covers consignment and purchase receiving, sales invoices, crates (empties), farmer settlement, cash, workers and full double-entry accounts. It runs **offline** on one shop PC, and the other PCs on the shop network open it in the browser.

> **In daily use** at a produce commission shop in Lebanon, where it replaced a legacy Delphi desktop program. Designed and built from scratch by [Liana Zouher Jomaa](https://github.com/lianajomaa), with the business rules worked out directly with the shop's accountant.

### Highlights

- **Double-entry accounting:** every document posts a balanced journal entry, and balances are always computed from the ledger, never stored
- **~100 API endpoints** (Fastify) with **server-enforced roles** (admin / accountant / cashier), a **period lock** and a full **audit log**
- **Business protections:** you can't oversell a lot, edit a settled receipt, or change anything dated inside a locked period
- **Arabic-first, keyboard-first UI** (React 19, RTL) that mirrors the workflow the accountant already knew, with fonts bundled so it works without internet
- **Built for a real shop floor:** one PC serves the others over the local network, starts with Windows, and keeps automatic daily backups (the last 60)
- **Tested end to end:** `scripts/smoke.mjs` checks the accounting rules, permissions and period lock against a demo server, and the final trial balance must be 0. GitHub Actions runs it, with the type check and build, on every push

## Stack

| Part | Tech |
|---|---|
| Database | SQLite (`data/jomaa.db`) via `better-sqlite3`, with WAL mode and foreign keys on |
| Server | Node.js + TypeScript (run with `tsx`) + Fastify 5 |
| UI | React 19 + TypeScript + Vite 7, Arabic right-to-left, fonts bundled so it works without internet |
| Auth | Users with roles; passwords hashed with scrypt; session tokens |

It needs **Node.js 20, 22 or 24 (LTS)**. There is no database server to install.

## Public demo

`render.yaml` runs a public demo on Render's free plan with **sample data only** (`JOMAA_DEMO=1`):

- The login screen shows the demo logins (`admin / 1234`, `cashier / 1234`).
- Visitors can use every screen, but shutting down the server, changing logins, backups and imports are switched off.
- The free plan's disk is temporary, so the demo starts again from fresh sample data after every restart or sleep.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/lianajomaa/hasbet-jomaa)

## Run it

1. Unzip the folder anywhere, for example `C:\Jomaa`.
2. Double-click **`start.bat`**. The first run installs the packages, so it needs internet once. It then builds the screens and opens `http://localhost:5050`.
3. **First time only:** create the admin account (username and password). The admin then adds the accountant and cashiers from «المستخدمين والصلاحيات».
4. Run `setup-windows.bat` once. From then on use the **Jomaa** desktop icon: no black window, and it opens in its own window.

### Shortcut, auto-start, other PCs

| File | What it does |
|---|---|
| `setup-windows.bat` | Unblocks the downloaded files (so Windows stops asking "Run anyway"), creates a **Jomaa** desktop icon and makes Jomaa start in the background with Windows |
| `jomaa.vbs` | What the icon runs: starts the server **with no black window** and opens Jomaa in its own window (Edge/Chrome app mode). Output goes to `jomaa.log` |
| `stop.bat` | Stops Jomaa when it runs in the background. Admins can also use «إنهاء البرنامج» in the menu |
| `setup-firewall.bat` | Lets other PCs on the shop network connect (asks for administrator permission; opens port 5050 on private networks only) |
| `uninstall-windows.bat` | Removes the shortcuts and the firewall rule |
| `update.bat` | After copying a new version over the folder: stops Jomaa, reinstalls packages and rebuilds the screens |

Other PCs open the "Other shop PCs" address shown in `jomaa.log` (for example `http://192.168.1.20:5050`). Clicking the icon while Jomaa is already running just opens the window again. `start.bat` still works when you want to see the server output.

### Development

```bash
npm install
npm run dev          # API on :5050 (auto-restart) + UI on :5173 (hot reload)   — or dev.bat
npm run typecheck
npm run build        # builds web/dist, served by the API
```

You can try everything with sample data on a throwaway database. This creates demo logins `admin / 1234` and `cashier / 1234`:

```powershell
$env:JOMAA_DATA_DIR="C:\temp\jomaa-test"; npm run seed:demo; npm start
```

`scripts/smoke.mjs` runs an end-to-end check of the accounting rules, permissions and period lock against a running demo server (`BASE=http://localhost:5050 node scripts/smoke.mjs`). Use it on a test database only.

## Users and permissions

| Role | Can do |
|---|---|
| مدير (admin) | Everything: users, settings, closing periods (إقفال الحسابات), reopening settlements, importing data, viewing the audit log |
| محاسب (accountant) | All daily work, plus profit and loss, trial balance, manual journal entries, settlements, deleting documents, master files |
| كاشير (cashier) | Sales invoices, receipts, payments, crates, day prices, statements. Cannot delete, cannot see profit, cannot change settings |

The server enforces these rules (`server/src/auth.ts`). Every change is recorded in **سجل العمليات** with the user and time.

## Features

**Receiving:** consignment and purchase receipts; trucks list; receipts list; settlement (تسكير) with the farmer statement; automatic settlement of fully sold lots; bazaar settlement; comparison of sales against receipts; sales per receipt; supplier quantities.

**Sales:** sales invoice (also returns, edit, delete, previous/next, print, day prices filled in automatically); daily sales; overdue customers; customer quantities and a detailed statement by item; item movement report; day price board.

**Accounting:** receipts and payments (including expenses and advances); account statement (print, **WhatsApp**); journal list and printing; manual journal entries; trial balance; profit and loss and balance sheet; daily cash closing; customer, supplier and crate balances; period lock.

**Crates (الفراغة):** crates are tracked automatically from invoices and receipts. There is also manual handover and return, broken or lost crates charged to the account, a crate statement per account, and crate balances.

**Files:** items, item groups, packaging, crate types, write-off reasons, regions, bazaars, trucks, customers and suppliers, chart of accounts, workers (daily wages and payments).

**Admin:** users and permissions, audit log, CSV import (opening balances, items), parameters (USD checkbox, rounding, commission, starting numbers), automatic daily backups.

## Accounting rules

Every document posts a balanced journal entry in L.L. Balances are always computed from the ledger.

| Document | Entry |
|---|---|
| Sales invoice | Dr customer (net) · Cr consignment payable 2200 (lots on أمانة) or sales 4100 · Cr porterage 4300 · Cr plastic deposit 2300 · Cr plastic 4400 · Dr discount 5200 · rounding → 4500 |
| Payment on invoice | Dr cash 1100 · Cr customer |
| Purchase receipt (شراء) | Dr purchases 5100 · Cr supplier (net) · Cr porterage · Cr plastic |
| Consignment receipt (أمانة) | Nothing until settlement. Payments to the farmer post as advances |
| Settlement (تسكير) | Dr 2200 (lot sales) · Cr commission 4200 · Cr porterage · Cr plastic · Cr supplier (farmer net) |
| Voucher قبض / دفع | Dr cash / Cr account, or the reverse |
| Worker wages | Dr salaries 6300 · Cr worker (2400xxxx) |
| Cash closing difference | Dr/Cr cash · Cr/Dr cash differences 4600 |
| Broken crates (manual) | Dr account · Cr plastic 4400 |
| Opening balances (import) | Dr/Cr account · Cr/Dr opening balances 3100 |
| Sales return | Same as the invoice with the sign flipped |

Sign convention: a positive balance means the account owes the shop (customers). A negative balance means the shop owes it (farmers, workers).

**Protections:**

- You can't sell more than a lot's remaining quantity, or sell from a settled lot.
- You can't edit an invoice whose lot is settled; reopen the settlement first.
- You can't delete a receipt line that has been sold from.
- Nothing dated on or before the period lock can be added, edited or deleted.

## Backups

- **Automatic:** one copy per day in `data/backups/`; the last 60 are kept.
- **Manual:** Parameters → «نسخة احتياطية الآن», or `npm run backup`.
- **Restore:** stop Jomaa, copy a backup over `data/jomaa.db`, then start again.
- Copy `data/backups` to a USB drive or Google Drive regularly.

## Moving from the old program

1. **Parameters:** set the first invoice and receipt numbers (for example 5613 and 2783) so numbering continues.
2. **Import:** save the customer and supplier balances from Excel as CSV UTF-8, then use «استيراد من البرنامج القديم». The screen shows the expected columns.
3. Check the trial balance, then lock the period before the start date.

## Assumptions to confirm with the accountant

1. **Crate columns on receipts:** استلام = crates that came in with the goods; واصل = crates handed to the farmer.
2. **Packaging 1–3** (قفص، شرحة.ك، شرحة.ص) were assumed. Edit them in ملف وحدات التعبئة.
3. **Porterage on receipts** is calculated per unit from the packaging file and deducted from the farmer at settlement. It can also be typed by hand.
4. **Rounding** applies to invoice and settlement net amounts (default: nearest 1,000 L.L.).
5. **WhatsApp statements** open WhatsApp with the text ready. This needs internet and a phone number on the account.

## Project layout

```
server/
  migrations/               001_init.sql, 002_users_and_more.sql (applied automatically)
  src/index.ts              Fastify server, serves web/dist, daily backup, "already running" handling
  src/auth.ts               users, sessions, permission rules, audit log
  src/ledger.ts             settings, double-entry posting, balances, period lock
  src/documents.ts          receipts, sales, settlement, vouchers
  src/extra.ts              journal, cash closing, crates, workers, day prices, reports, bazaars, import
  src/routes.ts             master files, accounts, documents, core reports
web/src/
  screens/                  MainMenu, SalesInvoice, Receiving, Settlement, Accounting, Files, Admin, Ops, Reports
scripts/
  smoke.mjs                 end-to-end test
  windows/                  install.ps1 + jomaa.ico
data/                       jomaa.db + backups/ (created on first run, not in git)
```
