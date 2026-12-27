import type { Challenge, Deposit } from './challenge'
import { toInputDateTime } from './format'

/** Successful deposits grouped by the local day the money moved (YYYY-MM-DD). */
export function savedByDay(challenge: Challenge): Map<string, Deposit[]> {
  const days = new Map<string, Deposit[]>()
  for (const d of challenge.deposits) {
    if (d.status !== 'successful') continue
    const day = toInputDateTime(new Date(d.transactionDate)).slice(0, 10)
    days.set(day, [...(days.get(day) ?? []), d])
  }
  return days
}

export const totalRupees = (deposits: Deposit[]) => deposits.reduce((sum, d) => sum + d.amountPaise, 0) / 100

/** The month (YYYY-MM) a number of months away. */
export function addMonths(month: string, step: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7)
}

/** Days of a month, and how many blank cells come before the 1st in a week starting on Sunday. */
export function monthLayout(month: string): { blanks: number; days: string[] } {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return {
    blanks: new Date(Date.UTC(y, m - 1, 1)).getUTCDay(),
    days: Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`),
  }
}
