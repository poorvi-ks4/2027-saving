import type { Challenge } from './challenge'
import { DEPOSIT_STATUS, SOURCE } from './format'

function cell(value: string | number): string {
  let s = String(value)
  // Stops a spreadsheet from running typed text as a formula.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

export function depositsToCsv(c: Challenge): string {
  const rows: (string | number)[][] = [
    ['Number', 'Amount (INR)', 'Deposit date', 'Status', 'Source', 'Reference', 'Note', 'Recorded at'],
    ...c.deposits.map((d) => [
      d.number,
      d.amountPaise / 100,
      d.transactionDate,
      DEPOSIT_STATUS[d.status],
      SOURCE[d.source],
      d.reference,
      d.note,
      d.recordedAt,
    ]),
  ]
  return rows.map((r) => r.map(cell).join(',')).join('\r\n')
}
