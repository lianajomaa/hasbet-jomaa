import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { DB } from './db.js';
import { DATA_DIR, ROOT } from './db.js';

/**
 * Backups live in C:\jomaa\backup (next to the program, like the old program's "backup" folder).
 * A second copy goes to every USB stick / external drive that is plugged in (folder JomaaBackup),
 * and to JOMAA_BACKUP_COPY_DIR when set (e.g. a Google Drive folder).
 */
export const BACKUP_DIR =
  process.env.JOMAA_BACKUP_DIR ?? (process.env.JOMAA_DATA_DIR ? path.join(DATA_DIR, 'backups') : path.join(ROOT, 'backup'));
const OLD_DIR = path.join(DATA_DIR, 'backups');
const COPY_DIR = process.env.JOMAA_BACKUP_COPY_DIR ?? '';
const USB_FOLDER = 'JomaaBackup';
const KEEP = 60;

const stamp = () => {
  const d = new Date();
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

const dbFiles = (dir: string) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^jomaa_.*\.db$/.test(f)).sort((a, b) => b.localeCompare(a)) : [];

/** keep only the newest KEEP copies in a folder */
const prune = (dir: string) => { for (const f of dbFiles(dir).slice(KEEP)) fs.rmSync(path.join(dir, f), { force: true }); };

/** backups made before the move to C:\jomaa\backup are moved there once */
function moveOldBackups() {
  if (path.resolve(OLD_DIR) === path.resolve(BACKUP_DIR) || !fs.existsSync(OLD_DIR)) return;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  for (const f of dbFiles(OLD_DIR)) {
    const to = path.join(BACKUP_DIR, f);
    try { if (!fs.existsSync(to)) fs.copyFileSync(path.join(OLD_DIR, f), to); fs.rmSync(path.join(OLD_DIR, f), { force: true }); } catch { /* keep it where it is */ }
  }
  try { fs.rmdirSync(OLD_DIR); } catch { /* not empty */ }
}

/** Safe online copy of the database (works while the app is running). */
export async function backupNow(db: DB) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, `jomaa_${stamp()}.db`);
  await db.backup(file);
  prune(BACKUP_DIR);
  void copyOut();
  return file;
}

export function listBackups() {
  return dbFiles(BACKUP_DIR).map((name) => ({ name, size: fs.statSync(path.join(BACKUP_DIR, name)).size }));
}

/* ---------- second copy: USB drives + optional extra folder ---------- */
export type CopyStatus = { folder: string; file: string; at: string; error?: string };
const status: { dir: string; copies: CopyStatus[]; usb: string[] } = { dir: BACKUP_DIR, copies: [], usb: [] };
export const backupStatus = () => status;

/** removable drives (USB sticks) on Windows, e.g. ["E:"] */
function usbDrives(): Promise<string[]> {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2' | ForEach-Object { $_.DeviceID }"],
      { windowsHide: true, timeout: 20000 },
      (err, out) => resolve(err ? [] : String(out).split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[A-Z]:$/i.test(s))),
    );
  });
}

let copying = false;
/** copy the newest backup to every target that does not have it yet */
export async function copyOut() {
  if (copying) return;
  copying = true;
  try {
    const newest = dbFiles(BACKUP_DIR)[0];
    const drives = await usbDrives();
    status.usb = drives;
    if (!newest) return;
    const targets = [...drives.map((d) => path.join(d + '\\', USB_FOLDER)), ...(COPY_DIR ? [COPY_DIR] : [])];
    for (const t of targets) {
      try {
        fs.mkdirSync(t, { recursive: true });
        const to = path.join(t, newest);
        if (!fs.existsSync(to)) {
          fs.copyFileSync(path.join(BACKUP_DIR, newest), to + '.part');
          fs.renameSync(to + '.part', to);
          console.log(`[backup] copied to ${to}`);
        }
        prune(t);
        status.copies = [{ folder: t, file: newest, at: new Date().toISOString() }, ...status.copies.filter((c) => c.folder !== t)].slice(0, 10);
      } catch (e) {
        status.copies = [{ folder: t, file: newest, at: new Date().toISOString(), error: (e as Error).message }, ...status.copies.filter((c) => c.folder !== t)].slice(0, 10);
      }
    }
  } finally {
    copying = false;
  }
}

/** One automatic backup per day (on start, then checked every hour); USB checked every 5 minutes. */
export function scheduleDailyBackup(db: DB) {
  moveOldBackups();
  const today = () => stamp().slice(0, 10);
  const run = async () => {
    if (dbFiles(BACKUP_DIR).some((b) => b.startsWith(`jomaa_${today()}`))) return;
    try {
      const f = await backupNow(db);
      console.log(`[backup] ${f}`);
    } catch (e) {
      console.error('[backup] failed', e);
    }
  };
  void run().then(() => copyOut());
  setInterval(run, 60 * 60 * 1000).unref();
  setInterval(() => void copyOut(), 5 * 60 * 1000).unref();
}
