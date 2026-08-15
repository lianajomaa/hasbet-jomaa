import 'dotenv/config'
import pg from 'pg'

// Postgres returns NUMERIC as a string by default, to avoid the
// float precision loss that would corrupt money. We keep it that way
// and convert deliberately where needed.
export const pool = new pg.Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 10
})
