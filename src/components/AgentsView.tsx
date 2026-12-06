import { useMemo, useState } from 'react'
import { fetchAgents, type AbilitySlot, type Agent } from '../api/valorant'
import { useFetch } from '../hooks/useFetch'
import { ErrorMessage, Loading } from './Status'

const SLOT_KEY: Record<AbilitySlot, string> = {
  Grenade: 'C',
  Ability1: 'Q',
  Ability2: 'E',
  Ultimate: 'X',
  Passive: 'Passive',
}
const SLOT_ORDER: AbilitySlot[] = ['Grenade', 'Ability1', 'Ability2', 'Ultimate', 'Passive']

// Remove in-game formatting tags such as <debuff>…</> from ability descriptions.
const stripGameTags = (text: string) => text.replace(/<\/?[a-zA-Z]*>/g, '')

export function AgentsView() {
  const state = useFetch('agents', fetchAgents)
  const [role, setRole] = useState<string>('All')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const agents = useMemo(
    () =>
      state.status === 'success'
        ? [...state.data].sort((a, b) => a.displayName.localeCompare(b.displayName, 'en'))
        : [],
    [state],
  )
  const roles = useMemo(
    () => ['All', ...new Set(agents.map((a) => a.role?.displayName).filter((r): r is string => !!r))],
    [agents],
  )

  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />

  const filtered = agents.filter(
    (a) => (role === 'All' || a.role?.displayName === role) && a.displayName.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const selected = agents.find((a) => a.uuid === selectedId) ?? null

  return (
    <div className="split">
      <section>
        <div className="toolbar">
          <input
            type="search"
            placeholder="Search agents"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="chips">
            {roles.map((r) => (
              <button key={r} className={r === role ? 'chip active' : 'chip'} onClick={() => setRole(r)}>
                {r}
              </button>
            ))}
          </div>
        </div>
        <ul className="grid">
          {filtered.map((a) => (
            <li key={a.uuid}>
              <button
                className={a.uuid === selectedId ? 'card active' : 'card'}
                onClick={() => setSelectedId(a.uuid)}
              >
                <img src={a.displayIcon} alt="" loading="lazy" />
                <span className="card-title">{a.displayName}</span>
                <span className="card-sub">{a.role?.displayName}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <aside className="detail">{selected ? <AgentDetail agent={selected} /> : <p className="hint">Select an agent</p>}</aside>
    </div>
  )
}

function AgentDetail({ agent }: { agent: Agent }) {
  const [from, to] = agent.backgroundGradientColors.map((c) => `#${c.slice(0, 6)}`)
  const abilities = [...agent.abilities].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot))

  return (
    <article>
      <div className="portrait" style={{ background: `linear-gradient(160deg, ${from ?? '#333'}, ${to ?? '#111'})` }}>
        {agent.fullPortrait && <img src={agent.fullPortrait} alt={agent.displayName} />}
      </div>
      <h2>{agent.displayName}</h2>
      {agent.role && (
        <p className="role">
          <img src={agent.role.displayIcon} alt="" />
          {agent.role.displayName}
        </p>
      )}
      <p className="desc">{agent.description}</p>
      <h3>Abilities</h3>
      <ul className="abilities">
        {abilities.map((ab) => (
          <li key={ab.slot}>
            {ab.displayIcon ? <img src={ab.displayIcon} alt="" /> : <span className="icon-ph" />}
            <div>
              <strong>
                <kbd>{SLOT_KEY[ab.slot]}</kbd> {ab.displayName}
              </strong>
              <p>{stripGameTags(ab.description)}</p>
            </div>
          </li>
        ))}
      </ul>
    </article>
  )
}
