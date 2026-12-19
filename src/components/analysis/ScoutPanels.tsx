import {
  fetchBuyTactics, fetchEconScouting, fetchOperatorScouting, pct,
  type ScoutBundleMeta,
} from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading } from '../Status'
import { Card } from './ui'

// VAL-17 / VAL-13 / VAL-14 panels over the optional scouting bundle views.
// A missing view resolves to null and renders an empty state, never an error.

const dim = (low: boolean) => (low ? { opacity: 0.45 } : undefined)
const num = (v: number | null, digits = 1) => (v === null ? '-' : v.toFixed(digits))

function EmptyState({ title }: { title: string }) {
  return (
    <div className="analysis">
      <Card title={title} note="No scouting bundle loaded for this view yet" wide>
        <p className="hint">
          Waiting for the analysis bundle export. This panel fills in automatically
          once the bundle includes this view; nothing else on the page is affected.
        </p>
      </Card>
    </div>
  )
}

function MockBadge({ meta }: { meta: ScoutBundleMeta }) {
  if (!meta.source.toUpperCase().includes('MOCK')) return null
  return <p className="hint">MOCK data - example numbers only, not real match data.</p>
}

const LABEL_NOTE =
  'Buy labels: Full = post-buy loadoutValue 20,000+, Eco = under 5,000, ' +
  'Force/Half split at a 0.7 spend ratio. Rows with n < 10 are dimmed.'

export function EconomyScoutingPanel() {
  const state = useFetch('analysis:econ_scouting', fetchEconScouting)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const data = state.data
  if (!data) return <EmptyState title="Economy scouting" />

  return (
    <div className="analysis">
      <MockBadge meta={data.meta} />
      <div className="card-grid">
        <Card title="Pistol-round investment" note="Weapon/shield spend in credits; ability charges counted separately" wide>
          <table className="table compact">
            <thead><tr>
              <th>Team</th><th>Map</th><th>Side</th><th className="num">n</th>
              <th className="num">Weapon spend</th><th className="num">Shield spend</th>
              <th className="num">Ability charges</th><th className="num">Sheriff</th><th className="num">Light shield</th>
            </tr></thead>
            <tbody>
              {data.pistol.map((r, i) => (
                <tr key={i} style={dim(r.low_sample)}>
                  <td>{r.team}</td><td>{r.map}</td><td>{r.side}</td>
                  <td className="num">{r.n}</td>
                  <td className="num">{Math.round(r.avg_weapon_spend)}</td>
                  <td className="num">{Math.round(r.avg_shield_spend)}</td>
                  <td className="num">{num(r.avg_ability_charges_used)}</td>
                  <td className="num">{pct(r.sheriff_rate, 0)}</td>
                  <td className="num">{pct(r.light_shield_rate, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Eco vs force by starting credits" note="Force-buy threshold curve per credit bucket" wide>
          <table className="table compact">
            <thead><tr>
              <th>Team</th><th>Map</th><th>Side</th><th>Starting credits</th>
              <th className="num">n</th><th className="num">Force</th><th className="num">Eco</th>
            </tr></thead>
            <tbody>
              {data.credit_buckets.map((r, i) => (
                <tr key={i} style={dim(r.low_sample)}>
                  <td>{r.team}</td><td>{r.map}</td><td>{r.side}</td>
                  <td>{r.starting_credit_min.toLocaleString()}-{r.starting_credit_max.toLocaleString()}</td>
                  <td className="num">{r.n}</td>
                  <td className="num">{pct(r.force_rate, 0)}</td>
                  <td className="num">{pct(r.eco_rate, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Tactics by buy type" note="Plant site, tempo and pre-plant utility per buy type" wide>
          <table className="table compact">
            <thead><tr>
              <th>Team</th><th>Map</th><th>Side</th><th>Buy</th><th>Site</th>
              <th className="num">n</th><th className="num">Plant rate</th>
              <th className="num">Plant time (s)</th><th className="num">Pre-plant utility</th>
              <th className="num">Round win</th>
            </tr></thead>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={i} style={dim(r.low_sample)}>
                  <td>{r.team}</td><td>{r.map}</td><td>{r.side}</td>
                  <td>{r.buy_type}</td><td>{r.site}</td>
                  <td className="num">{r.n}</td>
                  <td className="num">{pct(r.plant_rate, 0)}</td>
                  <td className="num">{num(r.avg_plant_time_sec)}</td>
                  <td className="num">{num(r.avg_pre_plant_utility)}</td>
                  <td className="num">{pct(r.round_win_rate, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <p className="hint">{LABEL_NOTE}</p>
    </div>
  )
}

export function OperatorPanel() {
  const state = useFetch('analysis:operator', fetchOperatorScouting)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const data = state.data
  if (!data) return <EmptyState title="Operator profiler" />

  return (
    <div className="analysis">
      <MockBadge meta={data.meta} />
      <div className="card-grid">
        <Card title="Operator presence and retention" note="By buy type and side; survival = Operator kept into the next round" wide>
          <table className="table compact">
            <thead><tr>
              <th>Team</th><th>Map</th><th>Side</th><th>Buy</th>
              <th className="num">n</th><th className="num">Operator rounds</th>
              <th className="num">Kills / round</th><th className="num">Survival</th>
              <th>First engagement sites</th><th className="num">Kill positions</th>
            </tr></thead>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={i} style={dim(r.low_sample)}>
                  <td>{r.team}</td><td>{r.map}</td><td>{r.side}</td><td>{r.buy_type}</td>
                  <td className="num">{r.n}</td>
                  <td className="num">{pct(r.operator_round_rate, 0)}</td>
                  <td className="num">{num(r.operator_kills_per_round, 2)}</td>
                  <td className="num">{pct(r.operator_survival_rate, 0)}</td>
                  <td>
                    {Object.entries(r.first_engagement_site_rates)
                      .map(([site, rate]) => `${site} ${pct(rate ?? 0, 0)}`)
                      .join(' · ') || '-'}
                  </td>
                  <td className="num">{r.kill_positions.reduce((s, k) => s + k.count, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <p className="hint">{LABEL_NOTE}</p>
    </div>
  )
}

export function UtilityByBuyPanel() {
  const state = useFetch('analysis:buy_tactics', fetchBuyTactics)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const data = state.data
  if (!data) return <EmptyState title="Utility by buy type" />

  return (
    <div className="analysis">
      <MockBadge meta={data.meta} />
      <div className="card-grid">
        <Card title="Utility and tactic tags by buy type" note="Tags come only from observed variables, with the supporting numbers" wide>
          <table className="table compact">
            <thead><tr>
              <th>Team</th><th>Map</th><th>Side</th><th>Buy</th>
              <th className="num">n</th><th>Tactic tag</th><th className="num">Tag rate</th>
              <th>Evidence</th><th>Counter</th>
            </tr></thead>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={i} style={dim(r.low_sample)}>
                  <td>{r.team}</td><td>{r.map}</td><td>{r.side}</td><td>{r.buy_type}</td>
                  <td className="num">{r.n}</td>
                  <td>{r.tactic_tag}</td>
                  <td className="num">{pct(r.tag_rate, 0)}</td>
                  <td>
                    {`site ${r.evidence.site} · plant ${pct(r.evidence.plant_rate, 0)} · ` +
                      `utility ${num(r.evidence.avg_pre_plant_utility)} · ` +
                      `plant time ${num(r.evidence.avg_plant_time_sec)}s`}
                  </td>
                  <td>{r.counter}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <p className="hint">{LABEL_NOTE}</p>
    </div>
  )
}
