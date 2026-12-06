import { useMemo, useState } from 'react'
import { fetchWeapons, type Weapon } from '../api/valorant'
import { useFetch } from '../hooks/useFetch'
import { ErrorMessage, Loading } from './Status'

const PENETRATION: Record<string, string> = {
  'EWallPenetrationDisplayType::Low': 'Low',
  'EWallPenetrationDisplayType::Medium': 'Medium',
  'EWallPenetrationDisplayType::High': 'High',
}

export function WeaponsView() {
  const state = useFetch('weapons', fetchWeapons)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const weapons = useMemo(
    () => (state.status === 'success' ? [...state.data].sort((a, b) => (a.shopData?.cost ?? 0) - (b.shopData?.cost ?? 0)) : []),
    [state],
  )

  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />

  const selected = weapons.find((w) => w.uuid === selectedId) ?? null

  return (
    <div className="split">
      <section>
        <table className="table">
          <thead>
            <tr>
              <th>Weapon</th>
              <th>Category</th>
              <th className="num">Price</th>
              <th className="num">Fire rate (rounds/s)</th>
              <th className="num">Magazine</th>
              <th className="num">Reload (s)</th>
              <th>Penetration</th>
            </tr>
          </thead>
          <tbody>
            {weapons.map((w) => (
              <tr
                key={w.uuid}
                className={w.uuid === selectedId ? 'active' : undefined}
                onClick={() => setSelectedId(w.uuid)}
              >
                <td className="weapon-cell">
                  <img src={w.displayIcon} alt="" loading="lazy" />
                  {w.displayName}
                </td>
                <td>{w.shopData?.categoryText ?? 'Melee'}</td>
                <td className="num">{w.shopData ? w.shopData.cost.toLocaleString() : '-'}</td>
                <td className="num">{w.weaponStats ? Number(w.weaponStats.fireRate.toFixed(2)) : '-'}</td>
                <td className="num">{w.weaponStats?.magazineSize ?? '-'}</td>
                <td className="num">{w.weaponStats?.reloadTimeSeconds ?? '-'}</td>
                <td>{w.weaponStats ? (PENETRATION[w.weaponStats.wallPenetration] ?? '-') : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <aside className="detail">{selected ? <WeaponDetail weapon={selected} /> : <p className="hint">Select a weapon to see damage by range</p>}</aside>
    </div>
  )
}

function WeaponDetail({ weapon }: { weapon: Weapon }) {
  const ranges = weapon.weaponStats?.damageRanges ?? []
  return (
    <article>
      <img className="weapon-hero" src={weapon.displayIcon} alt={weapon.displayName} />
      <h2>{weapon.displayName}</h2>
      {ranges.length === 0 ? (
        <p className="muted">No damage information available.</p>
      ) : (
        <>
          <h3>Damage by range</h3>
          <table className="table compact">
            <thead>
              <tr>
                <th>Range (m)</th>
                <th className="num">Head</th>
                <th className="num">Body</th>
                <th className="num">Leg</th>
              </tr>
            </thead>
            <tbody>
              {ranges.map((r) => (
                <tr key={r.rangeStartMeters}>
                  <td>
                    {r.rangeStartMeters}–{r.rangeEndMeters}
                  </td>
                  <td className="num">{Math.round(r.headDamage)}</td>
                  <td className="num">{Math.round(r.bodyDamage)}</td>
                  <td className="num">{Math.round(r.legDamage)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </article>
  )
}
