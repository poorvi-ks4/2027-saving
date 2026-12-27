import { useState } from 'react'
import { addMonths, monthLayout, savedByDay, totalRupees } from '../domain/calendar'
import type { Challenge } from '../domain/challenge'
import { formatDay, rupees, toInputDateTime } from '../domain/format'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' })
const numbers = (n: number) => `${n} ${n === 1 ? 'number' : 'numbers'}`

export function Calendar({ challenge, onOpen }: { challenge: Challenge; onOpen: (n: number) => void }) {
  const today = toInputDateTime(new Date()).slice(0, 10)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [selected, setSelected] = useState<string | null>(null)

  const saved = savedByDay(challenge)
  const { blanks, days } = monthLayout(month)
  const inMonth = days.flatMap((day) => saved.get(day) ?? [])
  const chosen = selected ? saved.get(selected) : undefined

  function show(next: string) {
    setMonth(next)
    setSelected(null)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <section className="rounded-xl border border-line bg-card p-2 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <button className="btn" aria-label="Previous month" onClick={() => show(addMonths(month, -1))}>
            <span aria-hidden>←</span>
          </button>
          <div className="text-center" aria-live="polite">
            <h3 className="text-xl font-bold">{monthName.format(new Date(`${month}-01T00:00`))}</h3>
            <p className="text-sm text-soft tabular-nums">
              {inMonth.length ? `${rupees(totalRupees(inMonth))} saved, ${numbers(inMonth.length)}` : 'Nothing saved this month'}
            </p>
          </div>
          <button className="btn" aria-label="Next month" onClick={() => show(addMonths(month, 1))}>
            <span aria-hidden>→</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-7 gap-1 sm:gap-2">
          {WEEKDAYS.map((d) => (
            <div key={d} aria-hidden className="pb-1 text-center text-xs font-medium text-soft">
              {d}
            </div>
          ))}
          {days.map((day, i) => {
            const deposits = saved.get(day)
            const cell = `flex h-14 min-w-0 flex-col items-center justify-center rounded-lg text-sm tabular-nums sm:h-20 ${day === today ? 'border-2 border-brand' : 'border border-line'}`
            const style = i === 0 ? { gridColumnStart: blanks + 1 } : undefined
            const date = Number(day.slice(8))
            if (!deposits)
              return (
                <div key={day} style={style} aria-current={day === today ? 'date' : undefined} className={`${cell} text-soft`}>
                  {date}
                </div>
              )
            const total = totalRupees(deposits)
            return (
              <button
                key={day}
                style={style}
                aria-label={`${formatDay(day)}: ${rupees(total)} saved`}
                aria-current={day === today ? 'date' : undefined}
                aria-pressed={selected === day}
                onClick={() => setSelected(selected === day ? null : day)}
                className={`${cell} bg-wait text-on-wait hover:brightness-105 aria-pressed:bg-marigold aria-pressed:text-pine`}
              >
                <span>{date}</span>
                <span className={`font-bold sm:text-base ${total >= 10_000 ? 'text-[0.5625rem] tracking-tighter' : total >= 1_000 ? 'text-[0.625rem] tracking-tight' : ''}`}>
                  {rupees(total)}
                </span>
              </button>
            )
          })}
        </div>

        {month !== today.slice(0, 7) && (
          <button className="btn mt-4 w-full" onClick={() => show(today.slice(0, 7))}>
            Back to this month
          </button>
        )}
      </section>

      {selected && chosen ? (
        <section className="card">
          <h3 className="font-bold">{formatDay(selected)}</h3>
          <ul className="divide-y divide-line">
            {chosen.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-4 py-3">
                <span className="font-semibold tabular-nums">{rupees(d.amountPaise / 100)}</span>
                <button className="btn" onClick={() => onOpen(d.number)} aria-label={`Open number ${d.number}`}>
                  Open
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        inMonth.length > 0 && <p className="text-center text-sm text-soft">Tap a coloured day to see its numbers.</p>
      )}
    </div>
  )
}
