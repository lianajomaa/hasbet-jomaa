import { openDb } from './db.js';
import { backupNow } from './backup.js';

const db = openDb();
const file = await backupNow(db);
console.log(`Backup written: ${file}`);
db.close();
