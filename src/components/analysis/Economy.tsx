import { fetchEconomy, fetchLoadouts, pct } from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading } from '../Status'
import { HBars, LineChart, Scatter } from './charts'
import { BUY_LABEL, WEAPON_LABEL, WIN_TYPE_LABEL, mapName } from './labels'
import { Card } from './ui'

// Win rate to color: blue above 50%, red below.
function winColor(rate: number): string {
  const t = Math.max(-1, Math.min(1, (rate - 0.5) / 0.25))
  const a = Math.abs(t) * 0.85
  return t >= 0 ? `rgba(63, 162, 245, ${a})` : `rgba(240, 80, 80, ${a})`
}

export function EconomyPanel() {
  const economy = useFetch('analysis:economy', fetchEconomy)
  const loadouts = useFetch('analysis:loadouts', fetchLoadouts)
  if (economy.status === 'loading' || loadouts.status === 'loading') return <Loading />
  if (economy.status === 'error') return <ErrorMessage error={economy.error} />
  if (loadouts.status === 'error') return <ErrorMessage error={loadouts.error} />

  const e = economy.data
  const l = loadouts.data
  const matrix = new Map(e.buy_matrix.map((m) => [`${m.buy}|${m.opp_buy}`, m]))

  return (
    <div className="analysis">
      <div className="card-grid">
        <Card title="Round win rate by buy matchup" note="Rows: my buy. Columns: opponent buy. Blue means 50% or higher" wide>
          <table className="matrix">
            <thead>
              <tr>
                <th>Mine \ Opp.</th>
                {e.buy_order.map((b) => (
                  <th key={b}>{BUY_LABEL[b]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {e.buy_order.map((own) => (
                <tr key={own}>
                  <th>{BUY_LABEL[own]}</th>
                  {e.buy_order.map((opp) => {
                    const cell = matrix.get(`${own}|${opp}`)
                    if (!cell) return <td key={opp}>-</td>
                    return (
                      <td key={opp} style={{ background: winColor(cell.win_rate) }}>
                        <b>{pct(cell.win_rate, 0)}</b>
                        <small>n={cell.n.toLocaleString()}</small>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title="Buy choice by balance after a loss" note="Previous round lost, starting balance under 25,000, 50+ cases per bin">
          <LineChart
            xLabel="Starting balance at freeze time"
            yLabel="Buy share"
            yMin={0}
            yMax={1}
            xFormat={(v) => `${(v / 1000).toFixed(1)}k`}
            series={[
              { name: 'Eco', color: '#c9a227', points: e.force_curve.map((c) => [c.money_bin, c.Eco]) },
              { name: 'Half', color: '#9ecae1', points: e.force_curve.map((c) => [c.money_bin, c.Half]) },
              { name: 'Force', color: '#e76f51', points: e.force_curve.map((c) => [c.money_bin, c.Force]) },
              { name: 'Full', color: '#2a9d8f', points: e.force_curve.map((c) => [c.money_bin, c.Full]) },
            ]}
          />
        </Card>

        <Card title="Force-buy rate by team" note="Previous round lost, balance 10,000–20,000, sample 30+">
          <HBars
            percent
            max={1}
            items={e.force_by_team.map((t) => ({
              label: t.name,
              value: t.force_rate,
              sub: `n=${t.n}`,
              cloud9: t.cloud9,
            }))}
          />
        </Card>

        <Card title="Primary weapon mix by buy type" note="Team top 5 players. Weapons outside the top 8 are grouped as other">
          <WeaponMix buys={l.buy_order} rows={l.weapon_mix} />
        </Card>

        <Card title="Vandal share by map and side" note="Share of vandals among rifles (the rest are phantoms). Dashed line at 50%">
          <VandalBars rows={l.vandal_by_map} />
        </Card>

        <Card title="Full-buy loadout profile" note="VCT/Masters, 800+ player-rounds. Cloud9 in blue">
          <Scatter
            xLabel="Heavy shield share on full buys"
            yLabel="Vandal share among rifles"
            xFormat={(v) => pct(v, 0)}
            yFormat={(v) => pct(v, 0)}
            points={l.kit_vct.map((t) => ({ label: t.name, x: t.heavy_shield, y: t.vandal_share, cloud9: t.cloud9 }))}
          />
        </Card>
      </div>
      <p className="hint">
        Buy types are a heuristic based on team-total loadouts. Win type labels: {Object.values(WIN_TYPE_LABEL).join(', ')}.
      </p>
    </div>
  )
}

const WEAPON_COLORS = ['#2a9d8f', '#e9c46a', '#e76f51', '#264653', '#4c72b0', '#8ab17d', '#b5838d', '#f4a261', '#7a8594']

function WeaponMix({ buys, rows }: { buys: string[]; rows: { buy: string; weapon: string; share: number }[] }) {
  const weapons = [...new Set(rows.map((r) => r.weapon))].sort()
  const color = (w: string) => WEAPON_COLORS[weapons.indexOf(w) % WEAPON_COLORS.length]
  return (
    <div className="mix">
      {buys
        .filter((b) => b !== 'OT')
        .map((buy) => (
          <div key={buy} className="mix-row">
            <span className="mix-label">{BUY_LABEL[buy] ?? buy}</span>
            <div className="mix-bar">
              {weapons.map((w) => {
                const r = rows.find((x) => x.buy === buy && x.weapon === w)
                if (!r || r.share <= 0) return null
                return (
                  <span
                    key={w}
                    style={{ width: `${r.share * 100}%`, background: color(w) }}
                    title={`${WEAPON_LABEL[w] ?? w} ${pct(r.share)}`}
                  />
                )
              })}
            </div>
          </div>
        ))}
      <div className="legend">
        {weapons.map((w) => (
          <span key={w}>
            <i style={{ background: color(w) }} />
            {WEAPON_LABEL[w] ?? w}
          </span>
        ))}
      </div>
    </div>
  )
}

function VandalBars({ rows }: { rows: { map: string; side: 'attacker' | 'defender'; vandal_share: number; n: number }[] }) {
  const maps = [...new Set(rows.map((r) => r.map))]
  maps.sort((a, b) => {
    const av = rows.filter((r) => r.map === a).reduce((s, r) => s + r.vandal_share, 0)
    const bv = rows.filter((r) => r.map === b).reduce((s, r) => s + r.vandal_share, 0)
    return bv - av
  })
  return (
    <div className="vandal">
      {maps.map((m) => (
        <div key={m} className="vandal-row">
          <span className="mix-label">{mapName(m)}</span>
          {(['attacker', 'defender'] as const).map((side) => {
            const r = rows.find((x) => x.map === m && x.side === side)
            return (
              <span key={side} className="vandal-bar" title={`${side} ${r ? pct(r.vandal_share) : '-'}`}>
                <i className={side} style={{ width: `${(r?.vandal_share ?? 0) * 100}%` }} />
                <em>{r ? pct(r.vandal_share, 0) : '-'}</em>
              </span>
            )
          })}
        </div>
      ))}
      <div className="legend">
        <span>
          <i className="attacker" />
          Attack
        </span>
        <span>
          <i className="defender" />
          Defense
        </span>
      </div>
    </div>
  )
}
