import { useState } from 'react'
import type { Challenge, NumberStatus } from '../domain/challenge'
import { NUMBER_STATUS } from '../domain/format'

const TILE: Record<NumberStatus, string> = {
  available: 'border border-line bg-card hover:border-brand',
  awaiting_deposit: 'bg-wait text-on-wait',
  completed: 'bg-marigold text-pine',
  needs_attention: 'bg-alert text-on-alert',
}
const STATUSES = Object.keys(NUMBER_STATUS) as NumberStatus[]

export function Board({ challenge, onOpen }: { challenge: Challenge; onOpen: (n: number) => void }) {
  const [filter, setFilter] = useState<NumberStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [descending, setDescending] = useState(false)

  const shown = challenge.numbers.filter(
    (n) => (filter === 'all' || n.status === filter) && String(n.value).startsWith(search),
  )
  if (descending) shown.reverse()

  return (
    <section>
      <div className="mb-3 flex gap-3">
        <label className="min-w-0 flex-1 text-sm font-medium sm:max-w-48">
          Find a number
          <input
            className="field"
            inputMode="numeric"
            placeholder="1 to 365"
            value={search}
            onChange={(e) => setSearch(e.target.value.replace(/\D/g, '').slice(0, 3))}
          />
        </label>
        <label className="min-w-0 flex-1 text-sm font-medium sm:max-w-48">
          Order
          <select className="field" value={String(descending)} onChange={(e) => setDescending(e.target.value === 'true')}>
            <option value="false">Low to high</option>
            <option value="true">High to low</option>
          </select>
        </label>
      </div>
      <div role="group" aria-label="Filter by status" className="mb-5 flex flex-wrap gap-2">
        {(['all', ...STATUSES] as const).map((s) => (
          <button
            key={s}
            aria-pressed={filter === s}
            onClick={() => setFilter(s)}
            className="min-h-11 rounded-lg border border-line bg-card px-3 text-sm font-medium aria-pressed:border-brand aria-pressed:text-brand"
          >
            {s === 'all' ? 'All' : `${NUMBER_STATUS[s].icon} ${NUMBER_STATUS[s].label}`}{' '}
            <span className="tabular-nums">
              {s === 'all' ? challenge.numbers.length : challenge.numbers.filter((n) => n.status === s).length}
            </span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="card text-soft">No numbers match. Change the filter or search.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-2">
          {shown.map((n) => (
            <li key={n.value}>
              <button
                onClick={() => onOpen(n.value)}
                aria-label={`${n.value}, ${NUMBER_STATUS[n.status].label}`}
                className={`relative h-14 w-full rounded-lg text-lg font-semibold tabular-nums ${TILE[n.status]}`}
              >
                {n.value}
                <span aria-hidden className="absolute top-0.5 right-1.5 text-xs">
                  {NUMBER_STATUS[n.status].icon}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
