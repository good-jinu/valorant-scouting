import { cap, fetchAgentStats } from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading } from '../Status'
import { HBars, Scatter } from './charts'
import { Card } from './ui'

export function AgentsPanel() {
  const state = useFetch('analysis:agents', fetchAgentStats)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const d = state.data

  return (
    <div className="analysis">
      <div className="card-grid">
        <Card title="Kills and deaths per round by agent" note="Per team round, 1,000+ rounds. Top right means stronger in fights" wide>
          <Scatter
            xLabel="Deaths per round"
            yLabel="Kills per round"
            height={420}
            xFormat={(v) => v.toFixed(2)}
            yFormat={(v) => v.toFixed(2)}
            points={d.agents.map((a) => ({ label: cap(a.agent), x: a.deaths_per_round, y: a.kills_per_round }))}
          />
        </Card>

        <Card title="Pick rate" note="Share of all player-games, 100+ picks">
          <HBars percent items={d.picks.map((p) => ({ label: cap(p.agent), value: p.pick_rate, sub: `${p.picks.toLocaleString()}` }))} />
        </Card>

        <Card title="Win rate by agent" note="Player-game basis, 50% reference line">
          <HBars
            percent
            max={1}
            refLine={0.5}
            items={d.picks.map((p) => ({ label: cap(p.agent), value: p.win_rate }))}
          />
        </Card>
      </div>
    </div>
  )
}
