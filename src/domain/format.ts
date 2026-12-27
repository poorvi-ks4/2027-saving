import type { Deposit, DepositSource, DepositStatus, NumberStatus } from './challenge'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

export const rupees = (n: number) => inr.format(n)
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))

const dateOnly = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' })
export const formatDay = (day: string) => dateOnly.format(new Date(`${day}T00:00`))
/** Statements give a date without a time. */
export const formatDepositDate = (d: Deposit) =>
  (d.source === 'statement_import' ? dateOnly : dateTime).format(new Date(d.transactionDate))

/** One decimal place. An unfinished challenge never reads 100%. */
export const percent = (n: number) => `${(n < 100 ? Math.min(Math.round(n * 10) / 10, 99.9) : 100).toFixed(1)}%`

/** Local time in the form a datetime-local input expects. */
export function toInputDateTime(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`
}

export const NUMBER_STATUS: Record<NumberStatus, { label: string; icon: string }> = {
  available: { label: 'Available', icon: '' },
  awaiting_deposit: { label: 'Awaiting deposit', icon: '◷' },
  completed: { label: 'Completed', icon: '✓' },
  needs_attention: { label: 'Needs attention', icon: '!' },
}

export const DEPOSIT_STATUS: Record<DepositStatus, string> = {
  pending: 'Pending',
  successful: 'Successful',
  reversed: 'Reversed',
  failed: 'Failed',
  needs_review: 'Needs review',
  voided: 'Removed (mistake)',
}

export const SOURCE: Record<DepositSource, string> = {
  manual: 'Manual confirmation',
  statement_import: 'Statement import',
  official_api: 'Official integration',
}
