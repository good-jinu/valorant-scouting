// Labeled mock data for the optional scouting views (econ_scouting, buy_tactics, operator).
// Served only when SCOUT_MOCK=1 (npm run dev:mock) and the loaded bundle lacks the view,
// so real data always wins. The fixture is synthetic: see scripts/make-scouting-mock.ts.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OptionalJsonView } from './bundle.ts'

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'scouting-mock.json')

let cached: Record<OptionalJsonView, unknown> | undefined

export const mockEnabled = () => process.env.SCOUT_MOCK === '1'

export function mockView(view: OptionalJsonView): unknown {
  cached ??= JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<OptionalJsonView, unknown>
  return cached[view]
}
