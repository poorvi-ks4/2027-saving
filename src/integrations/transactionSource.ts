/**
 * Boundary for bank data. Statement import produces these today; an official Slice integration could
 * later. Only an authorised source may: no scraping, no unofficial endpoints, and never a Slice
 * password, OTP, UPI PIN or card detail. A source only suggests; the user confirms every deposit.
 */
export interface ImportedTransaction {
  /** Stays the same when an overlapping statement is imported again. */
  key: string
  /** YYYY-MM-DD */
  day: string
  amountPaise: number
  direction: 'in' | 'out' | 'unknown'
  description: string
  reference: string
  /** False when the statement calls it failed, pending or reversed. */
  settled: boolean
}

export interface ParsedStatement {
  transactions: ImportedTransaction[]
  /** Dated rows with amounts that could not be understood. */
  unreadable: number
}
