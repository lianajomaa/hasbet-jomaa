import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { openDb, ROOT, DB_FILE, DATA_DIR } from './db.js';
import { registerRoutes } from './routes.js';
import { registerAuth } from './auth.js';
import { registerExtra } from './extra.js';
import { registerOldReports } from './oldreports.js';
import { HttpError } from './ledger.js';
import { scheduleDailyBackup } from './backup.js';

const PORT = Number(process.env.PORT ?? 5050);
const HOST = process.env.HOST ?? '0.0.0.0'; // 0.0.0.0 = other PCs on the shop network can connect

/** Prints and also appends to data/jomaa.log (opened and closed each time, so several launches never lock it). */
const LOG_FILE = path.join(DATA_DIR, 'jomaa.log');
const log = (...parts: unknown[]) => {
  const line = parts.map(String).join(' ');
  console.log(line);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, `${new Date().toLocaleString('en-GB')}  ${line}\n`);
  } catch { /* logging must never stop Jomaa */ }
};

const db = openDb();
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' } });

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.message });
  const e = err as { validation?: unknown; statusCode?: number; message: string };
  if (e.validation || (e.statusCode && e.statusCode < 500)) return reply.status(e.statusCode ?? 400).send({ error: e.message });
  app.log.error(err);
  log('ERROR', e.message);
  return reply.status(500).send({ error: 'خطأ داخلي: ' + e.message });
});

registerAuth(app, db);
registerRoutes(app, db);
registerExtra(app, db);
registerOldReports(app, db);

const dist = path.join(ROOT, 'web', 'dist');
if (fs.existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Not found' });
    return reply.sendFile('index.html');
  });
} else {
  app.get('/', () => 'Jomaa API is running. Build the web app with "npm run build" or use "npm run dev".');
}

scheduleDailyBackup(db);

// إنهاء البرنامج (admin): stops the server cleanly, for when it runs hidden in the background
app.post('/api/system/shutdown', async () => {
  setTimeout(() => shutdown(), 300);
  return { ok: true };
});

/**
 * Opens Jomaa in its own window (Edge/Chrome "app mode": no address bar or tabs), else the default browser.
 * The browser is started detached: on Windows a normal child process is killed when Jomaa's process exits,
 * which made a second click on the icon (Jomaa already running) open nothing.
 */
const launch = (cmd: string, args: string[]) => {
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', (e) => log('Could not open the browser:', e.message));
    child.unref();
  } catch (e) {
    log('Could not open the browser:', (e as Error).message);
  }
};
const openBrowser = () => {
  if (process.env.OPEN_BROWSER !== '1') return;
  const url = `http://localhost:${PORT}`;
  if (process.platform === 'win32') {
    const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean) as string[];
    const candidates = pf.flatMap((d) => [
      path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ]);
    const browser = candidates.find((c) => fs.existsSync(c));
    log('Opening window with', browser ?? 'default browser');
    if (browser) launch(browser, [`--app=${url}`, '--window-size=1366,800']);
    else launch('explorer.exe', [url]); // default browser
    return;
  }
  launch(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
};
try {
  await app.listen({ port: PORT, host: HOST });
} catch (e) {
  if ((e as { code?: string }).code === 'EADDRINUSE') {
    log(`Jomaa is already running on port ${PORT}. Opening the window.`);
    openBrowser();
    db.close();
    setTimeout(() => process.exit(0), 1500);
    await new Promise(() => {}); // wait for the timer instead of starting a second server
  }
  throw e;
}
const lan = Object.values(os.networkInterfaces())
  .flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal)
  .map((i) => `http://${i!.address}:${PORT}`);
log(`Jomaa started (port ${PORT})`);
console.log(`\n  Jomaa is running`);
console.log(`  This PC:        http://localhost:${PORT}`);
for (const u of lan) console.log(`  Other shop PCs: ${u}`);
console.log(`  Database:       ${DB_FILE}\n`);
console.log('  Jomaa runs in the background. Stop it from the menu (إنهاء البرنامج) or with stop.bat.\n');
openBrowser();

function shutdown() {
  app.close().finally(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
