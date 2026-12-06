import { blob, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// One row per uploaded bundle. Kept as history; the newest row is the active import.
export const imports = sqliteTable('imports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  dataset: text('dataset').notNull(),
  schemaVersion: integer('schema_version').notNull(),
  fileName: text('file_name').notNull(),
  sha256: text('sha256').notNull(),
  source: text('source').notNull(),
  producedAt: text('produced_at').notNull(),
  artifactCount: integer('artifact_count').notNull(),
  importedAt: text('imported_at').notNull(),
})

// What the web serves: JSON views ("overview", "positions/ascent") and radar PNGs ("radar/ascent.png").
// A dataset is replaced as a whole on each import, so only the active import's rows remain.
export const artifacts = sqliteTable(
  'artifacts',
  {
    dataset: text('dataset').notNull(),
    name: text('name').notNull(),
    contentType: text('content_type').notNull(),
    body: blob('body', { mode: 'buffer' }).notNull(),
    importId: integer('import_id')
      .notNull()
      .references(() => imports.id),
  },
  (t) => [primaryKey({ columns: [t.dataset, t.name] })],
)
