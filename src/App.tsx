import { useState } from 'react'
import { AnalysisView } from './components/analysis/AnalysisView'
import { AgentsView } from './components/AgentsView'
import { MapsView } from './components/MapsView'
import { WeaponsView } from './components/WeaponsView'

const TABS = [
  { id: 'analysis', label: 'Analysis', View: AnalysisView },
  { id: 'agents', label: 'Agents', View: AgentsView },
  { id: 'maps', label: 'Maps', View: MapsView },
  { id: 'weapons', label: 'Weapons', View: WeaponsView },
] as const


type TabId = (typeof TABS)[number]['id']

export default function App() {
  const [tab, setTab] = useState<TabId>('analysis')
  const { View } = TABS.find((t) => t.id === tab)!

  return (
    <div className="app">
      <header className="header">
        <h1>
          VALORANT <span>SCOUTING</span>
        </h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.id} className={t.id === tab ? 'tab active' : 'tab'} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main>
        <View />
      </main>
      <footer className="footer">
        Data source: <a href="https://valorant-api.com" target="_blank" rel="noreferrer">valorant-api.com</a>
      </footer>
    </div>
  )
}
