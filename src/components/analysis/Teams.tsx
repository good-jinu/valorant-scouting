import { fetchTeams, type TeamRow } from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading } from '../Status'
import { HBars } from './charts'
import { Card } from './ui'

const TIERS = [
  { key: 'VCT/Masters' as const, title: 'VCT/Masters team win rate', note: '20+ games. Cloud9 in blue' },
  { key: 'Game Changers' as const, title: 'Game Changers team win rate', note: '20+ games. Cloud9 in blue' },
]

export function TeamsPanel() {
  const state = useFetch('analysis:teams', fetchTeams)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />

  return (
    <div className="analysis">
      <div className="card-grid">
        {TIERS.map((t) => (
          <Card key={t.key} title={t.title} note={t.note} wide>
            <HBars
              percent
              max={1}
              refLine={0.5}
              items={state.data[t.key].map((team: TeamRow) => ({
                label: team.name,
                value: team.win_rate,
                sub: `${team.wins}/${team.games}`,
                cloud9: team.cloud9,
              }))}
            />
          </Card>
        ))}
      </div>
    </div>
  )
}
