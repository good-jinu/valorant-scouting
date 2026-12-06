import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(here, '../..')

export const DB_PATH = path.resolve(projectRoot, process.env.DB_PATH ?? 'data/app.db')
// Also holds analysis-bundle.json, which the server imports at start (see import.ts).
export const DATA_DIR = path.dirname(DB_PATH)

mkdirSync(DATA_DIR, { recursive: true })

const sqlite = new Database(DB_PATH)
sqlite.pragma('journal_mode = WAL')
sqlite.pragma('foreign_keys = ON')

export const db = drizzle(sqlite, { schema })

// Apply the SQL migrations in drizzle/ on every start. This is a no-op when they are up to date.
migrate(db, { migrationsFolder: path.join(projectRoot, 'drizzle') })
