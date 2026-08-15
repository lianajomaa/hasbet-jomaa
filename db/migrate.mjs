import 'dotenv/config'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool } from './pool.mjs'

const dir = join(dirname(fileURLToPath(import.meta.url)), 'migrations')

async function applied() {
  try {
    const { rows } = await pool.query('SELECT version FROM schema_migrations')
    return new Set(rows.map((r) => r.version))
  } catch {
    return new Set() // table doesn't exist yet — first run
  }
}

const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
const done = await applied()
let ran = 0

for (const file of files) {
  const version = file.replace(/\.sql$/, '')
  if (done.has(version)) {
    console.log(`skip  ${version}`)
    continue
  }

  const sql = await readFile(join(dir, file), 'utf8')
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(sql)
    await client.query('COMMIT')
    console.log(`ok    ${version}`)
    ran++
  } catch (err) {
    await client.query('ROLLBACK')
    console.error(`FAIL  ${version}\n${err.message}`)
    process.exit(1)
  } finally {
    client.release()
  }
}

console.log(ran ? `\n${ran} migration(s) applied.` : '\nNothing to do.')
await pool.end()
