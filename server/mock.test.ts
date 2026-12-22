import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import type { BuyTactics, EconScouting, OperatorScouting } from '../src/api/analysis.ts'
import { OPTIONAL_JSON_VIEWS } from './bundle.ts'
import { mockView } from './mock.ts'

// An empty database, so the optional views have no real data.
process.env.DB_PATH = path.join(mkdtempSync(path.join(tmpdir(), 'scout-mock-')), 'app.db')
process.env.SCOUTING_DB_PATH = path.join(path.dirname(process.env.DB_PATH), 'none.db')
const { api } = await import('./app.ts')

const rate = (v: number) => v >= 0 && v <= 1

test('mock fixture is labeled MOCK and internally consistent', () => {
  const econ = mockView('econ_scouting') as EconScouting
  const tactics = mockView('buy_tactics') as BuyTactics
  const op = mockView('operator') as OperatorScouting
  for (const v of [econ, tactics, op]) {
    assert.match(v.meta.source, /MOCK/)
    assert.ok(v.rows.length > 0)
    for (const r of v.rows) {
      assert.ok(r.team.startsWith('MOCK '), `fictional team name: ${r.team}`)
      assert.equal(r.low_sample, r.n < 10)
    }
  }
  for (const r of econ.rows) assert.ok(rate(r.plant_rate) && rate(r.round_win_rate))
  for (const r of econ.credit_buckets) assert.ok(r.force_rate + r.eco_rate <= 1 + 1e-9)
  for (const r of op.rows) {
    assert.ok(rate(r.operator_round_rate))
    for (const k of r.kill_positions) assert.ok(rate(k.x) && rate(k.y) && k.count > 0)
    if (r.operator_round_rate === 0) assert.equal(r.kill_positions.length, 0)
    assert.ok(r.next_round)
    assert.equal(r.next_round.kept.n + r.next_round.lost.n, Math.round(r.n * r.operator_round_rate))
  }
  assert.ok(econ.meta.exclusions.some((e) => e.includes('VCT Americas 2025')))
  // Buy-type round counts agree between the views for every team/map/side/buy group.
  const econN = new Map<string, number>()
  for (const r of econ.rows) {
    const k = `${r.team}|${r.map}|${r.side}|${r.buy_type}`
    econN.set(k, (econN.get(k) ?? 0) + r.n)
  }
  for (const r of [...op.rows, ...tactics.rows])
    assert.equal(r.n, econN.get(`${r.team}|${r.map}|${r.side}|${r.buy_type}`))
})

test('optional views are an empty state without SCOUT_MOCK, and the mock with it', async () => {
  delete process.env.SCOUT_MOCK
  for (const view of OPTIONAL_JSON_VIEWS) {
    const res = await api.request(`/api/analysis/${view}`)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { empty: true, view })
  }
  process.env.SCOUT_MOCK = '1'
  try {
    for (const view of OPTIONAL_JSON_VIEWS) {
      const body = (await (await api.request(`/api/analysis/${view}`)).json()) as { meta: { source: string } }
      assert.match(body.meta.source, /MOCK/)
    }
  } finally {
    delete process.env.SCOUT_MOCK
  }
})
