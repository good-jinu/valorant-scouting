import { AnalysisView } from './components/analysis/AnalysisView'

export default function App() {
  return (
    <div className="app">
      <header className="header">
        <h1>
          VALORANT <span>SCOUTING</span>
        </h1>
      </header>
      <main>
        <AnalysisView />
      </main>
      <footer className="footer">
        Data source: <a href="https://valorant-api.com" target="_blank" rel="noreferrer">valorant-api.com</a>
      </footer>
    </div>
  )
}
