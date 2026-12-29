import { useMemo, useState } from 'react'
import {
  fetchBuyTactics, fetchEconScouting, fetchOperatorScouting, pct,
  type BuyTactics, type BuyTacticsRow, type EconScouting, type NextRound, type OperatorScouting, type PistolRow, type ScoutBuyType, type ScoutSite,
} from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading } from '../Status'
import { Card, Chips } from './ui'
import { mapName } from './labels'
import { OperatorMap, type MapPoint } from './scout/OperatorMap'
import {
  BUY_COLOR, BUY_ORDER, LOW_SAMPLE, SITE_COLOR, SITE_ORDER, buyLabel, fmt, matches, sideLabel, siteLabel, sum,
  useScoutSelection, useSharedScoutSelection, wmean, isMockMeta, type Keyed, type PreferredSelection,
} from './scout/model'
import {
  Legend, Limitations, LowTag, MockBanner, N, Rate, ScoutEmpty, ScoutFilters, SelectionSummary, SourceFooter, SourceRows, Stack,
} from './scout/shared'

// VAL-17 / VAL-13 / VAL-14 panels over the optional scouting bundle views. Each panel shows one
// team, map and side at a time (default: the team and map with the most rounds), puts n next to
// every number, and lists the exact source rows behind each visual. A missing view or an empty
// view renders an explicit empty state, never an error.

const BUY_NOTE =
  'Buy labels: Full = 4 or more players with a Vandal, Phantom, Operator or Odin and a heavy or regen shield. Eco = at most 2 players with a primary weapon, or a paid sidearm and a shield. ' +
  'In between: Half = at least 4 players can still afford a rifle and heavy shield after losing this round, Force = they cannot. ' +
  `Pistol rounds and the round after a won pistol are not buy-typed. Rows and groups with n < ${LOW_SAMPLE} are marked low sample.`

const shortSite = (s: ScoutSite) => (s === 'none' ? '-' : s === 'mid' ? 'Mid' : s === 'spawn' ? 'Spawn' : s)
const OTHER_COLOR = '#5a6773'
const isEmpty = <T,>(rows: T[] | undefined) => !rows || rows.length === 0

// ---------------- Economy ----------------

export function EconomyScoutingPanel() {
  const state = useFetch('analysis:econ_scouting', fetchEconScouting)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const data = state.data
  if (!data) return <ScoutEmpty title="Economy scouting" />
  if (isEmpty(data.rows)) return <ScoutEmpty title="Economy scouting" reason="The bundle includes this view but it has no rows." />
  return <EconomyBody data={data} />
}

function EconomyBody({ data }: { data: EconScouting }) {
  const sel = useSharedScoutSelection(data.rows, isMockMeta(data.meta))
  const s = sel.selection
  if (!s) return <ScoutEmpty title="Economy scouting" reason="No team has any rounds in this view." />

  const rows = data.rows.filter((r) => matches(r, s))
  const buckets = (data.credit_buckets ?? []).filter((r) => matches(r, s)).sort((a, b) => a.starting_credit_min - b.starting_credit_min)
  const pistol = (data.pistol ?? []).find((r) => matches(r, s))
  const total = sum(rows.map((r) => r.n))

  const byBuy = BUY_ORDER.map((buy) => {
    const rs = rows.filter((r) => r.buy_type === buy)
    const n = sum(rs.map((r) => r.n))
    return {
      buy, n, rs,
      plant: wmean(rs.map((r) => ({ v: r.plant_rate, w: r.n }))),
      win: wmean(rs.map((r) => ({ v: r.round_win_rate, w: r.n }))),
      // Plant time is averaged over planted rounds only.
      plantTime: wmean(rs.map((r) => ({ v: r.avg_plant_time_sec, w: r.n * r.plant_rate }))),
      utility: wmean(rs.map((r) => ({ v: r.avg_pre_plant_utility, w: r.n }))),
    }
  }).filter((b) => b.n > 0)
  const att = s.side === 'attack'

  return (
    <div className="analysis">
      <MockBanner meta={data.meta} />
      <ScoutFilters state={sel} />
      <SelectionSummary selection={s} rounds={total} />
      <Limitations meta={data.meta} />
      {total === 0 ? (
        <Card title="Economy scouting" wide><p className="hint" style={{ marginTop: 0 }}>No buy-typed rounds for {s.team} on {mapName(s.map)} ({sideLabel(s.side)}). Pick another side, map or team.</p></Card>
      ) : (
        <div className="card-grid">
          <Card
            title="How they buy, and what each buy does"
            note={att
              ? 'Share of rounds per buy type, where those rounds went, and the outcome. Rates are n-weighted across sites.'
              : 'Share of rounds per buy type, which site the opponent hit, and the outcome. Plant rate on defense = opponent planted.'}
            wide
          >
            <Stack height={22} parts={byBuy.map((b) => ({ key: b.buy, label: buyLabel(b.buy), value: b.n, color: BUY_COLOR[b.buy], detail: `n = ${b.n}` }))} />
            <div className="table-scroll">
              <table className="table compact buy-table">
                <thead><tr>
                  <th>Buy</th><th className="num">n</th><th className="num">Share</th>
                  <th>{att ? 'Site of the round' : 'Site the opponent hit'}</th>
                  <th>{att ? 'Plant rate' : 'Opp. plant rate'}</th><th>Round win</th>
                  <th className="num">Plant time (s)</th><th className="num">Pre-plant utility</th>
                </tr></thead>
                <tbody>
                  {byBuy.map((b) => (
                    <tr key={b.buy} className={b.n < LOW_SAMPLE ? 'low' : undefined}>
                      <td><i className="swatch" style={{ background: BUY_COLOR[b.buy] }} />{buyLabel(b.buy)}</td>
                      <td className="num"><N n={b.n} /></td>
                      <td className="num">{pct(b.n / total, 0)}</td>
                      <td className="site-cell">
                        <Stack parts={SITE_ORDER.map((site) => {
                          const n = sum(b.rs.filter((r) => r.site === site).map((r) => r.n))
                          return { key: site, label: shortSite(site), value: n, color: SITE_COLOR[site], detail: `${siteLabel(site)}, n = ${n}` }
                        })} />
                      </td>
                      <td><Rate v={b.plant} color="#e0a526" /></td>
                      <td><Rate v={b.win} color="#3fc878" /></td>
                      <td className="num">{fmt(b.plantTime)}</td>
                      <td className="num">{fmt(b.utility)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Legend items={SITE_ORDER.filter((x) => rows.some((r) => r.site === x)).map((x) => ({ label: siteLabel(x), color: SITE_COLOR[x] }))} />
            <SourceRows rows={rows} columns={[
              { label: 'Buy', get: (r) => r.buy_type }, { label: 'Site', get: (r) => r.site },
              { label: 'n', get: (r) => r.n, num: true }, { label: 'low_sample', get: (r) => String(r.low_sample) },
              { label: 'plant_rate', get: (r) => r.plant_rate, num: true }, { label: 'round_win_rate', get: (r) => r.round_win_rate, num: true },
              { label: 'avg_plant_time_sec', get: (r) => r.avg_plant_time_sec ?? 'null', num: true },
              { label: 'avg_pre_plant_utility', get: (r) => r.avg_pre_plant_utility ?? 'null', num: true },
            ]} />
          </Card>

          <Card title="Save or force, by starting credits" note="Team credits at round start. Other = half or full buy.">
            {buckets.length === 0 ? <p className="hint" style={{ marginTop: 0 }}>No credit buckets for this selection.</p> : (
              <ul className="bucket-list">
                {buckets.map((b) => (
                  <li key={b.starting_credit_min} className={b.n < LOW_SAMPLE ? 'low' : undefined}>
                    <span className="bucket-label">{b.starting_credit_min.toLocaleString()}-{b.starting_credit_max.toLocaleString()}</span>
                    <Stack parts={[
                      { key: 'eco', label: 'Eco', value: b.eco_rate, color: BUY_COLOR.eco },
                      { key: 'force', label: 'Force', value: b.force_rate, color: BUY_COLOR.force },
                      { key: 'other', label: 'Other', value: Math.max(0, 1 - b.eco_rate - b.force_rate), color: OTHER_COLOR },
                    ]} />
                    <N n={b.n} />
                  </li>
                ))}
              </ul>
            )}
            <Legend items={[{ label: 'Eco', color: BUY_COLOR.eco }, { label: 'Force', color: BUY_COLOR.force }, { label: 'Other', color: OTHER_COLOR }]} />
            <SourceRows rows={buckets} columns={[
              { label: 'credits', get: (r) => `${r.starting_credit_min}-${r.starting_credit_max}` },
              { label: 'n', get: (r) => r.n, num: true }, { label: 'force_rate', get: (r) => r.force_rate, num: true },
              { label: 'eco_rate', get: (r) => r.eco_rate, num: true },
            ]} />
          </Card>

          <Card title="Pistol round" note={`${sideLabel(s.side)} pistols only. Spend is per player, in credits.`}>
            {!pistol ? <p className="hint" style={{ marginTop: 0 }}>No pistol rounds for this selection.</p> : (
              <>
                <dl className="facts">
                  <div><dt>Pistol rounds</dt><dd><N n={pistol.n} /></dd></div>
                  <div><dt>Weapon spend</dt><dd>{Math.round(pistol.avg_weapon_spend)}</dd></div>
                  <div><dt>Shield spend</dt><dd>{Math.round(pistol.avg_shield_spend)}</dd></div>
                  <div><dt>Ability charges used</dt><dd>{fmt(pistol.avg_ability_charges_used)}</dd></div>
                  <div><dt>Sheriff</dt><dd><Rate v={pistol.sheriff_rate} /></dd></div>
                  <div><dt>Light shield</dt><dd><Rate v={pistol.light_shield_rate} color="#3fa2f5" /></dd></div>
                </dl>
                <SourceRows<PistolRow> rows={[pistol]} columns={(Object.keys(pistol) as (keyof PistolRow)[])
                  .filter((k) => !['team', 'map', 'side'].includes(k))
                  .map((k) => ({ label: k, get: (r: PistolRow) => String(r[k]) }))} />
              </>
            )}
          </Card>
        </div>
      )}
      <p className="hint">{BUY_NOTE}</p>
      <SourceFooter meta={data.meta} />
    </div>
  )
}

// ---------------- Operator ----------------

export function OperatorPanel() {
  const state = useFetch('analysis:operator', fetchOperatorScouting)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const data = state.data
  if (!data) return <ScoutEmpty title="Operator profiler" />
  if (isEmpty(data.rows)) return <ScoutEmpty title="Operator profiler" reason="The bundle includes this view but it has no rows." />
  return <OperatorBody data={data} />
}

function OperatorBody({ data }: { data: OperatorScouting }) {
  const sel = useSharedScoutSelection(data.rows, isMockMeta(data.meta))
  const [buy, setBuy] = useState<'all' | ScoutBuyType>('all')
  const s = sel.selection
  if (!s) return <ScoutEmpty title="Operator profiler" reason="No team has any rounds in this view." />

  const rows = data.rows.filter((r) => matches(r, s)).sort((a, b) => BUY_ORDER.indexOf(a.buy_type) - BUY_ORDER.indexOf(b.buy_type))
  const total = sum(rows.map((r) => r.n))
  const buys = ['all', ...rows.map((r) => r.buy_type)] as ('all' | ScoutBuyType)[]
  const activeBuy = buys.includes(buy) ? buy : 'all'
  const shown = rows.filter((r) => activeBuy === 'all' || r.buy_type === activeBuy)
  const points: MapPoint[] = shown.flatMap((r) => r.kill_positions.map((k) => ({
    x: k.x, y: k.y, count: k.count, color: BUY_COLOR[r.buy_type],
    title: `${buyLabel(r.buy_type)} · ${siteLabel(k.site)} · ${k.count} kill(s)`,
  })))
  const kills = sum(points.map((p) => p.count))
  const opRounds = sum(rows.map((r) => r.n * r.operator_round_rate))
  // Kill positions and kills per round need each kill attributed to the Operator (VAL-13).
  const attributed = data.meta.weapon_attribution === 'verified'
  const isMock = isMockMeta(data.meta)
  const nextRows = rows.filter((r) => r.next_round && r.operator_round_rate > 0)

  return (
    <div className="analysis">
      <MockBanner meta={data.meta} />
      <ScoutFilters
        state={sel}
        extra={(
          <div className="scout-field">
            <span>Buy</span>
            <Chips items={buys} value={activeBuy} onChange={setBuy} labelOf={(b) => (b === 'all' ? 'All' : buyLabel(b))} />
          </div>
        )}
      />
      <SelectionSummary selection={s} rounds={total} />
      <Limitations meta={data.meta} />
      {total === 0 ? (
        <Card title="Operator profiler" wide><p className="hint" style={{ marginTop: 0 }}>No buy-typed rounds for {s.team} on {mapName(s.map)} ({sideLabel(s.side)}). Pick another side, map or team.</p></Card>
      ) : (
        <div className="card-grid">
          {attributed ? (
            <Card
              title={`Operator kill positions on ${mapName(s.map)}`}
              note={`${kills} kill(s) the source attributes to the Operator, in ${activeBuy === 'all' ? 'all buy types' : `${buyLabel(activeBuy)} rounds`}. ` +
                `Dot size = kills at that spot; color = buy type.${isMock ? ' MOCK: attribution is part of the synthetic fixture.' : ''}`}
            >
              {points.length === 0
                ? <p className="hint" style={{ marginTop: 0 }}>No attributed Operator kills for this selection.</p>
                : <OperatorMap map={s.map} points={points} />}
              <Legend items={rows.filter((r) => r.kill_positions.length > 0).map((r) => ({ label: buyLabel(r.buy_type), color: BUY_COLOR[r.buy_type] }))} />
            </Card>
          ) : (
            <Card title="Operator kill positions" note="Omitted for this data">
              <p className="hint" style={{ marginTop: 0 }}>
                The source does not verify which weapon got each kill, so kill positions and kills per round are not
                attributed to the Operator and are not shown. Presence, retention and next-round outcomes are still listed.
              </p>
            </Card>
          )}

          <Card title="When they buy the Operator" note={`About ${Math.round(opRounds)} of ${total} rounds had an Operator. Kept = the team still has an Operator when the next buy phase opens.`}>
            <div className="table-scroll">
              <table className="table compact op-table">
                <thead><tr><th>Buy</th><th className="num">n</th><th>Operator rounds</th>{attributed && <th className="num" title="Operator kills per round in which the team had an Operator">Kills / Op round</th>}<th>Kept</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.buy_type} className={r.n < LOW_SAMPLE ? 'low' : undefined}>
                      <td><i className="swatch" style={{ background: BUY_COLOR[r.buy_type] }} />{buyLabel(r.buy_type)}</td>
                      <td className="num"><N n={r.n} /></td>
                      <td><Rate v={r.operator_round_rate} color={BUY_COLOR[r.buy_type]} /></td>
                      {attributed && <td className="num">{r.operator_round_rate > 0 ? fmt(r.operator_kills_per_round, 2) : '-'}</td>}
                      <td>{r.operator_round_rate > 0 && (!r.next_round || r.next_round.kept.n + r.next_round.lost.n > 0) ? <Rate v={r.operator_survival_rate} color="#3fa2f5" /> : <span className="muted">-</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {nextRows.length > 0 && (
              <>
                <h4 className="sub-head">Next round after an Operator round</h4>
                <div className="table-scroll">
                  <table className="table compact op-table">
                    <thead><tr><th>Buy</th><th>After keeping it</th><th>After losing it</th></tr></thead>
                    <tbody>
                      {nextRows.map((r) => {
                        const nr = r.next_round!
                        const cell = (g: NextRound, color: string) => (
                          <span className={g.n < LOW_SAMPLE ? 'next-cell low' : 'next-cell'} title={g.n < LOW_SAMPLE ? `Low sample: fewer than ${LOW_SAMPLE} rounds` : undefined}>
                            {g.n > 0 ? <Rate v={g.win_rate} color={color} /> : <span className="muted">-</span>}
                            <small>n = {g.n}</small>
                            {g.n > 0 && g.buys && <small className="next-buys">Next buy: {BUY_ORDER.filter((x) => g.buys![x]).map((x) => `${x} ${pct(g.buys![x]!, 0)}`).join(', ')}</small>}
                          </span>
                        )
                        return (
                          <tr key={r.buy_type}>
                            <td><i className="swatch" style={{ background: BUY_COLOR[r.buy_type] }} />{buyLabel(r.buy_type)}</td>
                            <td>{cell(nr.kept, '#3fc878')}</td>
                            <td>{cell(nr.lost, '#ff4655')}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="hint">Next-round win rate after an Operator round, and what they bought, by whether the team still had an Operator. Faded cells have n &lt; {LOW_SAMPLE}. Describes what followed, not what caused it.</p>
              </>
            )}
            <h4 className="sub-head">First Operator engagement, by site</h4>
            <ul className="bucket-list">
              {rows.filter((r) => Object.keys(r.first_engagement_site_rates).length > 0).map((r) => (
                <li key={r.buy_type} className={r.n < LOW_SAMPLE ? 'low' : undefined}>
                  <span className="bucket-label">{buyLabel(r.buy_type)}</span>
                  <Stack parts={SITE_ORDER.map((site) => ({
                    key: site, label: shortSite(site),
                    value: r.first_engagement_site_rates[site] ?? 0, color: SITE_COLOR[site],
                  }))} />
                  <N n={Math.round(r.n * r.operator_round_rate)} />
                </li>
              ))}
            </ul>
            <p className="hint">n on the engagement bars = all Operator rounds. The split covers only rounds where an Operator shot hit.</p>
          </Card>
          <div className="panel wide evidence-only">
            <SourceRows rows={rows} columns={[
              { label: 'Buy', get: (r) => r.buy_type }, { label: 'n', get: (r) => r.n, num: true },
              { label: 'operator_round_rate', get: (r) => r.operator_round_rate, num: true },
              { label: 'operator_kills_per_round', get: (r) => r.operator_kills_per_round, num: true },
              { label: 'operator_survival_rate', get: (r) => r.operator_survival_rate, num: true },
              { label: 'first_engagement_site_rates', get: (r) => Object.entries(r.first_engagement_site_rates).map(([k, v]) => `${k}=${v}`).join(', ') || '-' },
              { label: 'kill_positions', get: (r) => `${r.kill_positions.length} spots / ${sum(r.kill_positions.map((k) => k.count))} kills`, num: true },
              { label: 'next_round', get: (r) => (r.next_round ? `kept ${r.next_round.kept.n} @ ${r.next_round.kept.win_rate}, lost ${r.next_round.lost.n} @ ${r.next_round.lost.win_rate}` : '-') },
            ]} />
            <p className="hint">weapon_attribution: {data.meta.weapon_attribution ?? 'not reported'}</p>
          </div>
        </div>
      )}
      <p className="hint">{BUY_NOTE}{attributed && ' Kill positions are 0-1 ratios of the valorant-api.com minimap image.'}</p>
      <SourceFooter meta={data.meta} />
    </div>
  )
}

// ---------------- Utility / tactics by buy ----------------

export function UtilityByBuyPanel({ preferred }: { preferred?: PreferredSelection }) {
  const state = useFetch('analysis:buy_tactics', fetchBuyTactics)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const data = state.data
  if (!data) return <ScoutEmpty title="Utility by buy type" />
  if (isEmpty(data.rows)) return <ScoutEmpty title="Utility by buy type" reason="The bundle includes this view but it has no rows." />
  return <UtilityBody data={data} preferred={preferred} />
}

function UtilityBody({ data, preferred }: { data: BuyTactics; preferred?: PreferredSelection }) {
  // Several tags share one buy type's rounds, so count each team/map/side/buy group once.
  const sample = useMemo<Keyed[]>(() => {
    const groups = new Map<string, Keyed>()
    for (const r of data.rows) {
      const k = `${r.team}|${r.map}|${r.side}|${r.buy_type}`
      const g = groups.get(k)
      if (!g || r.n > g.n) groups.set(k, { team: r.team, map: r.map, side: r.side, n: r.n })
    }
    return [...groups.values()]
  }, [data.rows])
  const sel = useScoutSelection(sample, isMockMeta(data.meta) ? undefined : preferred)
  const s = sel.selection
  if (!s) return <ScoutEmpty title="Utility by buy type" reason="No team has any rounds in this view." />
  const isMock = isMockMeta(data.meta)
  // MOCK data never pairs itself with a real team picked above.
  const followsAbove = !isMock && preferred !== undefined && sample.some((g) => g.team === preferred.team && g.map === preferred.map && g.n > 0)

  const rows = data.rows.filter((r) => matches(r, s))
  const groups = BUY_ORDER.map((buy) => {
    const tags = rows.filter((r) => r.buy_type === buy).sort((a, b) => b.tag_rate - a.tag_rate)
    return { buy, tags, n: Math.max(0, ...tags.map((t) => t.n)) }
  })
  const total = sum(groups.map((g) => g.n))

  return (
    <div className="analysis">
      <MockBanner meta={data.meta} />
      {preferred && !followsAbove && (
        <p className="hint" style={{ marginTop: 0 }}>
          {isMock
            ? 'This section uses MOCK data, so it has its own team selector and does not follow the selection above.'
            : `No buy-type data for ${preferred.team} on ${mapName(preferred.map)}; pick a team below.`}
        </p>
      )}
      <ScoutFilters state={sel} />
      <SelectionSummary selection={s} rounds={total} />
      <Limitations meta={data.meta} />
      {total === 0 ? (
        <Card title="Utility by buy type" wide><p className="hint" style={{ marginTop: 0 }}>No rounds for this selection. Pick the other side or another map.</p></Card>
      ) : (
        <div className="card-grid">
          {groups.map((g) => (
            <section key={g.buy} className={g.n > 0 && g.n < LOW_SAMPLE ? 'panel low' : 'panel'}>
              <header className="buy-head">
                <h3><i className="swatch" style={{ background: BUY_COLOR[g.buy] }} />{buyLabel(g.buy)} rounds</h3>
                <span className="n-pill">n = {g.n}</span>
                {g.n > 0 && g.n < LOW_SAMPLE && <LowTag />}
              </header>
              {g.tags.length === 0 ? <p className="hint" style={{ marginTop: 0 }}>No {g.buy} rounds or no tag met the rules for this selection.</p> : (
                <ul className="tag-list">
                  {g.tags.map((t) => <TagItem key={t.tactic_tag} t={t} />)}
                </ul>
              )}
              <FirstContact c={g.tags[0]?.first_contact} />
            </section>
          ))}
          <div className="panel wide evidence-only">
            <SourceRows rows={rows} columns={[
              { label: 'Buy', get: (r) => r.buy_type }, { label: 'n', get: (r) => r.n, num: true },
              { label: 'tactic_tag', get: (r) => r.tactic_tag }, { label: 'tag_rate', get: (r) => r.tag_rate, num: true },
              { label: 'evidence', get: (r) => JSON.stringify(r.evidence) },
            ]} />
          </div>
        </div>
      )}
      <p className="hint">
        Tags come only from the observed variables shown under each tag. Tag rate = share of that buy type's n rounds matching the tag.
        Counters are suggestions derived from the tag, not observed outcomes. {BUY_NOTE}
      </p>
      <SourceFooter meta={data.meta} />
    </div>
  )
}

function FirstContact({ c }: { c: BuyTacticsRow['first_contact'] }) {
  if (!c || c.n === 0) return null
  return (
    <div className={c.low_sample ? 'low' : undefined}>
      <h4 className="sub-head">First kill of the round, by area</h4>
      <Stack parts={SITE_ORDER.map((site) => ({ key: site, label: shortSite(site), value: c.rates[site] ?? 0, color: SITE_COLOR[site] }))} />
      <p className="hint"><N n={c.n} /> rounds. Where the victim stood; either team may have got the kill.</p>
    </div>
  )
}

function TagItem({ t }: { t: BuyTacticsRow }) {
  const e = t.evidence
  return (
    <li>
      <div className="tag-top">
        <b>{t.tactic_tag}</b>
        <Rate v={t.tag_rate} color="#ff4655" />
      </div>
      <p className="tag-evidence">
        <span>{siteLabel(e.site)}</span>
        <span>plant {pct(e.plant_rate, 0)}</span>
        <span>pre-plant utility {fmt(e.avg_pre_plant_utility)}</span>
        <span>plant at {fmt(e.avg_plant_time_sec)}s</span>
        <span>≈ {Math.round(t.tag_rate * t.n)} of {t.n} rounds</span>
      </p>
      <p className="tag-counter"><span>Counter</span>{t.counter}</p>
    </li>
  )
}
