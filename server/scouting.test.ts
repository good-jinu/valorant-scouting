import assert from 'node:assert/strict'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { scouting, scoutingOptions, scoutingReport } from './scouting.ts'

test('scouting counts distinct eligible rounds, including rounds without casts', () => {
  const db = new Database(':memory:')
  try {
    db.exec(`
      CREATE TABLE rounds (series TEXT, game TEXT, round INTEGER, team TEXT, map TEXT, side TEXT);
      CREATE TABLE teams (id TEXT, name TEXT);
      INSERT INTO teams VALUES ('Cloud9', 'Cloud9'), ('Other', 'Other');
      CREATE TABLE casts (series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, ability TEXT, x REAL, y REAL);
      INSERT INTO rounds VALUES ('1','1',1,'Cloud9','lotus','defender'), ('1','1',2,'Cloud9','lotus','defender'),
        ('1','1',3,'Cloud9','lotus','attacker'), ('2','1',1,'Other','lotus','defender');
      INSERT INTO casts VALUES ('1','1',1,'Cloud9','P','Cypher','Trapwire',0.1,0.2),
        ('1','1',1,'Cloud9','P','Cypher','Trapwire',0.1,0.2),
        ('1','1',3,'Cloud9','P','Cypher','Trapwire',0.1,0.2),
        ('2','1',1,'Other','P','Cypher','Trapwire',0.1,0.2);
    `)
    assert.deepEqual(scoutingOptions(db), {
      teams: [{ id: 'Cloud9', name: 'Cloud9' }, { id: 'Other', name: 'Other' }],
      maps: ['lotus'],
      coverage: [
        { team: 'Cloud9', map: 'lotus', rounds: 3, casts: 3 },
        { team: 'Other', map: 'lotus', rounds: 1, casts: 1 },
      ],
    })
    const report = scoutingReport(db, 'Cloud9', 'lotus', 'defender')
    assert.equal(report.rounds, 2)
    assert.equal(report.matches, 1)
    assert.equal(report.insights.length, 1)
    assert.equal(report.insights[0].rounds, 1)
    assert.equal(report.insights[0].casts, 2)
    assert.equal(report.insights[0].grid[6][3], 2)
    assert.equal(scoutingReport(db, 'Cloud9', 'lotus', 'all').insights[0].rounds, 2)
    assert.equal(scoutingReport(db, 'Cloud9', 'haven', 'all').rounds, 0)
  } finally { db.close() }
})

test('invalid report parameters are rejected', async () => {
  const res = await scouting.request('/api/scouting/report?team=Cloud9&map=lotus&side=invalid')
  assert.equal(res.status, 400)
})