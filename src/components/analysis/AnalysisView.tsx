import { useState } from 'react'
import { fetchMeta } from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { AgentsPanel } from './Agents'
import { EconomyPanel } from './Economy'
import { OverviewPanel } from './Overview'
import { PositionsPanel } from './Positions'
import { ScoutingPanel } from './Scouting'
import { EconomyScoutingPanel, OperatorPanel, UtilityByBuyPanel } from './ScoutPanels'
import { SkillsPanel } from './Skills'
import { TeamsPanel } from './Teams'
import { Chips } from './ui'

// Sub-navigation for the analysis of Cloud9's VALORANT data (from cloud9-hackathon).
const SECTIONS = {
  scouting: { label: 'Opponent scouting', View: ScoutingPanel },
  econScouting: { label: 'Economy scouting', View: EconomyScoutingPanel },
  operator: { label: 'Operator', View: OperatorPanel },
  utility: { label: 'Utility by buy', View: UtilityByBuyPanel },
  overview: { label: 'Overview', View: OverviewPanel },
  teams: { label: 'Teams', View: TeamsPanel },
  economy: { label: 'Economy', View: EconomyPanel },
  positions: { label: 'Map positions', View: PositionsPanel },
  skills: { label: 'Skills', View: SkillsPanel },
  agents: { label: 'Agents', View: AgentsPanel },
} as const

type SectionId = keyof typeof SECTIONS

// Panels over the optional scouting views carry their own source line (and MOCK label).
const SCOUT_SECTIONS: SectionId[] = ['econScouting', 'operator', 'utility']

export function AnalysisView() {
  const [section, setSection] = useState<SectionId>('scouting')
  const { View } = SECTIONS[section]
  const ids = Object.keys(SECTIONS) as SectionId[]
  const meta = useFetch('analysis:meta', fetchMeta)

  return (
    <div>
      <header className="page-head">
        <div>
          <h2>Cloud9 VALORANT analysis</h2>
          <p>
            {section === 'scouting' ? 'Opponent and self-scouting from event-level data'
              : SCOUT_SECTIONS.includes(section) ? 'How a team buys and plays in each economic state, per map and side'
              : meta.status === 'success'
              ? `${meta.data.games.toLocaleString()} games · ${meta.data.rounds.toLocaleString()} rounds · ${meta.data.positions.toLocaleString()} position events`
              : 'Aggregates from cloud9-hackathon'}
          </p>
        </div>
        {section !== 'scouting' && !SCOUT_SECTIONS.includes(section) && meta.status === 'success' && (
          <span className="page-meta">
            Generated {meta.data.generated_at.slice(0, 10)} · GRID license, local use only
          </span>
        )}
      </header>
      <div className="sub-nav">
        <Chips items={ids} value={section} onChange={setSection} labelOf={(id) => SECTIONS[id].label} />
      </div>
      <View />
    </div>
  )
}
