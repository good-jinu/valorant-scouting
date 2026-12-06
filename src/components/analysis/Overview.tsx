import { fetchOverview, pct } from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading } from '../Status'
import { HBars, LineChart } from './charts'
import { SIDE_LABEL, WIN_TYPE_LABEL, mapName } from './labels'
import { Card, Kpi } from './ui'

export function OverviewPanel() {
  const state = useFetch('analysis:overview', fetchOverview)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const d = state.data
  const k = d.kpis

  return (
    <div className="analysis">
      <div className="kpis">
        <Kpi label="Completed games" value={k.games.toLocaleString()} />
        <Kpi label="Series" value={k.series.toLocaleString()} />
        <Kpi label="Rounds" value={k.rounds.toLocaleString()} />
        <Kpi label="Attacker round win rate" value={pct(k.attacker_win_rate)} />
        <Kpi label="Cloud9 record" value={`${k.c9_wins}W ${k.c9_games - k.c9_wins}L`} accent />
      </div>

      <div className="card-grid">
        <Card title="Games by map" note="Completed games">
          <HBars items={d.games_per_map.map((m) => ({ label: mapName(m.map), value: m.games }))} />
        </Card>

        <Card title="Attacker round win rate by map" note="Maps with 1,000+ rounds. Dashed line at 50%">
          <HBars
            percent
            max={1}
            refLine={0.5}
            items={d.attacker_by_map.map((m) => ({ label: mapName(m.map), value: m.att_win, sub: `${m.rounds.toLocaleString()}R` }))}
          />
        </Card>

        <Card title="Cloud9 record by map" note="Win rate. Labels show wins/games">
          <HBars
            percent
            max={1}
            items={d.c9_map.map((m) => ({
              label: mapName(m.map),
              value: m.games ? m.wins / m.games : 0,
              sub: `${m.wins}/${m.games}`,
              cloud9: true,
            }))}
          />
        </Card>

        <Card title="Win types" note="Share of all rounds, by winning side">
          <HBars
            percent
            items={d.win_types.map((w) => ({
              label: `${WIN_TYPE_LABEL[w.win_type] ?? w.win_type} · ${SIDE_LABEL[w.side]}`,
              value: w.share,
              color: w.side === 'attacker' ? '#e0a526' : '#3f7fd0',
            }))}
          />
        </Card>

        <Card title="Spike and first kill" note="Correlation, not causation">
          <HBars
            percent
            max={1}
            items={[
              ...d.plant.map((p) => ({
                label: `Attacker win rate · ${p.planted ? 'spike planted' : 'no plant'}`,
                value: p.att_win,
                sub: `n=${p.n.toLocaleString()}`,
              })),
              { label: 'Round win rate of the team with first kill', value: d.first_kill.conv, sub: `n=${d.first_kill.n.toLocaleString()}` },
            ]}
          />
        </Card>

        <Card title="Pistol round impact" note="Match win rate of teams that won vs. lost the same pistol round. Dashed lines mark pistol rounds (1, 13)">
          <LineChart
            xLabel="Round number"
            yLabel="Match win rate"
            yMin={0.3}
            yMax={0.8}
            verticalMarks={[1, 13]}
            series={[
              { name: 'Won this round', color: '#2a9d8f', points: d.pistol.map((p) => [p.round, p.won_round]) },
              { name: 'Lost this round', color: '#e76f51', points: d.pistol.map((p) => [p.round, p.lost_round]) },
            ]}
          />
        </Card>
      </div>
    </div>
  )
}
