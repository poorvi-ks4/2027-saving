import type { ImportedTransaction } from '../integrations/transactionSource'
import { type Challenge, ChallengeError, ENTRY_COUNT, getNumber, recordDeposit, selectNumber } from './challenge'

export type MatchState = 'ready' | 'already_imported' | 'number_completed' | 'not_settled' | 'ignored'

export interface Match {
  transaction: ImportedTransaction
  number: number
  state: MatchState
  /** The bank says money went into an atom or to the saved UPI ID, and nothing else competes for the number. */
  suggested: boolean
}

const normalise = (s: string) => s.replace(/\s+/g, '').toUpperCase()

/** A debit that names an atom, or an email saying money was added to one. */
const intoAtom = (t: ImportedTransaction) =>
  /\batoms?\b/i.test(t.description) &&
  !/\bfrom\b[^.]{0,30}\batoms?\b/i.test(t.description) &&
  (t.direction === 'out' || /\b(?:to|into|in)\b[^.]{0,30}\batoms?\b/i.test(t.description))

/** A debit that names the savings UPI ID as a whole word. With an atom, that only shows money reached the main balance. */
const toPayee = (c: Challenge, t: ImportedTransaction) =>
  c.saveTo === 'upi' &&
  t.direction === 'out' &&
  c.payee !== undefined &&
  t.description
    .toLowerCase()
    .split(/[^a-z0-9._@-]+/)
    .some((word) => word.replace(/[.-]+$/, '') === c.payee!.upiId.toLowerCase())

/** Pairs transactions with challenge numbers. Amounts that are not a whole ₹1 to ₹365 are left out. */
export function matchTransactions(c: Challenge, transactions: ImportedTransaction[]): Match[] {
  const live = c.deposits.filter((d) => d.status !== 'voided')
  const keys = new Set(live.map((d) => d.importKey))
  const references = new Set(live.map((d) => normalise(d.reference)).filter(Boolean))
  const ignored = new Set(c.ignoredImports)

  const matches = transactions.flatMap((t): Match[] => {
    const number = t.amountPaise / 100
    if (!Number.isInteger(number) || number < 1 || number > ENTRY_COUNT) return []
    const state: MatchState =
      keys.has(t.key) || (t.reference && references.has(normalise(t.reference)))
        ? 'already_imported'
        : ignored.has(t.key)
          ? 'ignored'
          : !t.settled
            ? 'not_settled'
            : getNumber(c, number).status === 'completed'
              ? 'number_completed'
              : 'ready'
    return [{ transaction: t, number, state, suggested: false }]
  })
  const contenders = new Map<number, number>()
  for (const m of matches) if (m.state === 'ready') contenders.set(m.number, (contenders.get(m.number) ?? 0) + 1)
  return matches.map((m) => ({
    ...m,
    suggested:
      m.state === 'ready' &&
      contenders.get(m.number) === 1 &&
      (intoAtom(m.transaction) || toPayee(c, m.transaction)) &&
      !/round|interest|withdraw/i.test(m.transaction.description),
  }))
}

/** Records transactions the user confirmed. If any one is not valid, none are recorded. */
export function importDeposits(c: Challenge, transactions: ImportedTransaction[]): Challenge {
  return transactions.reduce((current, t) => {
    const match = matchTransactions(current, [t])[0]
    if (!match || match.state !== 'ready')
      throw new ChallengeError(`The ₹${t.amountPaise / 100} payment from ${t.day} can no longer be added.`)
    const chosen =
      getNumber(current, match.number).status === 'awaiting_deposit' ? current : selectNumber(current, match.number)
    const [y, m, d] = t.day.split('-').map(Number) as [number, number, number]
    return recordDeposit(
      chosen,
      match.number,
      'successful',
      {
        transactionDate: new Date(y, m - 1, d).toISOString(),
        reference: t.reference,
        note: getNumber(chosen, match.number).note,
      },
      'statement_import',
      { importKey: t.key, bankDescription: t.description },
    )
  }, c)
}

export function setIgnored(c: Challenge, key: string, ignored: boolean): Challenge {
  const rest = (c.ignoredImports ?? []).filter((k) => k !== key)
  return { ...c, ignoredImports: ignored ? [...rest, key] : rest }
}
