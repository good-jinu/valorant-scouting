// Loads data/analysis-bundle.json into SQLite. Runs at server start, so the pipeline is:
// cloud9-hackathon writes the bundle into data/, and `npm run dev` or `npm start` picks it up.

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { desc, eq } from 'drizzle-orm'
import { DATASET, parseBundle } from './bundle.ts'
import { DATA_DIR, db } from './db/client.ts'
import { artifacts, imports } from './db/schema.ts'

export const BUNDLE_FILE = path.join(DATA_DIR, 'analysis-bundle.json')

export type LoadResult =
  | { status: 'missing' }
  | { status: 'unchanged'; importId: number }
  | { status: 'imported'; importId: number; artifactCount: number }
  | { status: 'invalid'; errors: string[] }

// Replaces the dataset with the bundle when its content hash differs from the active import.
// An invalid bundle leaves the current data as it is.
export function loadBundleFromDisk(file = BUNDLE_FILE): LoadResult {
  if (!existsSync(file)) return { status: 'missing' }

  const bytes = readFileSync(file)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const current = db
    .select()
    .from(imports)
    .where(eq(imports.dataset, DATASET))
    .orderBy(desc(imports.id))
    .limit(1)
    .get()
  if (current?.sha256 === sha256) return { status: 'unchanged', importId: current.id }

  let raw: unknown
  try {
    raw = JSON.parse(bytes.toString('utf8'))
  } catch {
    return { status: 'invalid', errors: ['the file is not valid JSON'] }
  }
  const parsed = parseBundle(raw)
  if (!parsed.ok) return { status: 'invalid', errors: parsed.errors }

  const { manifest, artifacts: rows } = parsed
  const inserted = db.transaction((tx) => {
    const row = tx
      .insert(imports)
      .values({
        dataset: DATASET,
        schemaVersion: manifest.schema_version,
        fileName: path.basename(file),
        sha256,
        source: manifest.source,
        producedAt: manifest.produced_at,
        artifactCount: rows.length,
        importedAt: new Date().toISOString(),
      })
      .returning()
      .get()
    // Full replace: the previous import's artifacts are removed first.
    tx.delete(artifacts).where(eq(artifacts.dataset, DATASET)).run()
    for (const r of rows) {
      tx.insert(artifacts)
        .values({ dataset: DATASET, name: r.name, contentType: r.contentType, body: r.body, importId: row.id })
        .run()
    }
    return row
  })
  return { status: 'imported', importId: inserted.id, artifactCount: rows.length }
}
