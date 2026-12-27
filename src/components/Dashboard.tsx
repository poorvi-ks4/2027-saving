import { type Challenge, ENTRY_COUNT, getProgress, TARGET_RUPEES } from '../domain/challenge'
import { DEPOSIT_STATUS, formatDepositDate, NUMBER_STATUS, percent, rupees } from '../domain/format'

function Bar({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div>
      <div className="mb-1 flex flex-wrap justify-between gap-x-4 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-white/85 tabular-nums">{detail}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(value)}
        aria-valuetext={detail}
        className="h-3 overflow-hidden rounded-full bg-white/20"
      >
        <div className="h-full bg-marigold" style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}

/** The banner at the top of the dashboard. */
export function Summary({ challenge }: { challenge: Challenge }) {
  const p = getProgress(challenge)
  return (
    <section className="mt-4 grid items-end gap-8 lg:grid-cols-2 lg:gap-16">
      <div>
        <h2 className="font-medium text-white/85">Total saved</h2>
        <p className="text-6xl font-bold tracking-tight text-marigold tabular-nums sm:text-7xl">{rupees(p.savedRupees)}</p>
        <p className="mt-2 text-white/85 tabular-nums">
          {p.remainingCount === 0
            ? `Challenge complete. You saved the full ${rupees(TARGET_RUPEES)}.`
            : `${rupees(p.remainingRupees)} to go to reach ${rupees(TARGET_RUPEES)}`}
        </p>
      </div>
      <div className="space-y-5">
        <Bar label="By amount" value={p.percentByAmount} detail={percent(p.percentByAmount)} />
        <Bar
          label="By numbers completed"
          value={p.percentByCount}
          detail={`${p.completedCount} / ${ENTRY_COUNT} (${p.remainingCount} left), ${percent(p.percentByCount)}`}
        />
        {p.remainingCount > 0 && (
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href="#numbers" className="btn-gold on-pine inline-flex items-center justify-center">
              Choose a number
            </a>
            <a href="#import" className="btn-pine on-pine inline-flex items-center justify-center">
              Add from your bank
            </a>
          </div>
        )}
      </div>
    </section>
  )
}

export function Dashboard({ challenge, onOpen }: { challenge: Challenge; onOpen: (n: number) => void }) {
  const open = challenge.numbers.filter((n) => n.status === 'awaiting_deposit' || n.status === 'needs_attention')
  const recent = challenge.deposits.toSorted((a, b) => b.recordedAt.localeCompare(a.recordedAt)).slice(0, 5)

  return (
    <div className="space-y-5">
      {open.length > 0 && (
        <section className="card">
          <h2 className="mb-3 font-bold">Waiting for you</h2>
          <ul className="flex flex-wrap gap-2">
            {open.map((n) => (
              <li key={n.value}>
                <button
                  onClick={() => onOpen(n.value)}
                  className={`min-h-11 rounded-lg px-4 font-medium ${n.status === 'needs_attention' ? 'bg-alert text-on-alert' : 'bg-wait text-on-wait'}`}
                >
                  <span aria-hidden>{NUMBER_STATUS[n.status].icon}</span> {rupees(n.value)}{' '}
                  {NUMBER_STATUS[n.status].label.toLowerCase()}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2 className="mb-2 font-bold">Recent deposits</h2>
        {recent.length === 0 ? (
          <p className="text-soft">No deposits yet. Choose any number to start, big or small.</p>
        ) : (
          <ul className="divide-y divide-line">
            {recent.map((d) => (
              <li key={d.id} className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-semibold tabular-nums">{rupees(d.amountPaise / 100)}</span>
                <span className="text-right text-sm text-soft">
                  {DEPOSIT_STATUS[d.status]}, {formatDepositDate(d)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
