import { useState } from 'react'
import { type Challenge, type DepositStatus, newestFirst } from '../domain/challenge'
import { depositsToCsv } from '../domain/csv'
import { DEPOSIT_STATUS, formatDateTime, formatDepositDate, rupees, SOURCE, toInputDateTime } from '../domain/format'
import { download } from '../download'

const FILTERS: DepositStatus[] = ['successful', 'failed', 'reversed', 'voided']

export function History({ challenge, onOpen }: { challenge: Challenge; onOpen: (n: number) => void }) {
  const [status, setStatus] = useState<DepositStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const backwards = Boolean(from && to && from > to)

  const shown = newestFirst(
    challenge.deposits.filter((d) => {
      const day = toInputDateTime(new Date(d.transactionDate)).slice(0, 10)
      return (
        (status === 'all' || d.status === status) &&
        (!search || d.number === Number(search)) &&
        (!from || day >= from) &&
        (!to || day <= to)
      )
    }),
  )

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          className="btn"
          disabled={!challenge.deposits.length}
          onClick={() => download('365-savings-deposits.csv', '\uFEFF' + depositsToCsv(challenge), 'text/csv;charset=utf-8')}
        >
          Export all as CSV
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <label className="min-w-0 text-sm font-medium">
          Number or amount
          <input
            className="field"
            inputMode="numeric"
            value={search}
            onChange={(e) => setSearch(e.target.value.replace(/\D/g, '').slice(0, 3))}
          />
        </label>
        <label className="min-w-0 text-sm font-medium">
          Status
          <select className="field" value={status} onChange={(e) => setStatus(e.target.value as DepositStatus | 'all')}>
            <option value="all">All</option>
            {FILTERS.map((s) => (
              <option key={s} value={s}>
                {DEPOSIT_STATUS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 text-sm font-medium">
          From
          <input className="field" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="min-w-0 text-sm font-medium">
          To
          <input className="field" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="card text-soft">
          {!challenge.deposits.length
            ? 'Deposits you confirm will appear here.'
            : backwards
              ? 'The From date is later than the To date. Swap them to see deposits.'
              : 'No deposits match these filters.'}
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-card">
          {shown.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-4 p-4">
              <div className="min-w-0 break-words">
                <p className="font-semibold tabular-nums">
                  {rupees(d.amountPaise / 100)} <span className="font-normal text-soft">{DEPOSIT_STATUS[d.status]}</span>
                </p>
                <p className="text-sm text-soft">
                  {formatDepositDate(d)}, {SOURCE[d.source].toLowerCase()}
                </p>
                {d.reference && <p className="text-sm">Ref: {d.reference}</p>}
                {d.bankDescription && <p className="text-sm">{d.bankDescription}</p>}
                {d.note && <p className="text-sm">{d.note}</p>}
              </div>
              <button className="btn shrink-0" onClick={() => onOpen(d.number)} aria-label={`Open number ${d.number}`}>
                Open
              </button>
            </li>
          ))}
        </ul>
      )}

      <details className="card">
        <summary className="cursor-pointer font-bold">Change log ({challenge.audit.length})</summary>
        <ul className="mt-3 space-y-2 text-sm break-words">
          {challenge.audit.toReversed().map((a) => (
            <li key={a.id}>
              <span className="text-soft">{formatDateTime(a.at)}</span> {a.number && <b>Number {a.number}: </b>}
              {a.message}
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
