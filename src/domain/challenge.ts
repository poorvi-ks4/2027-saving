/** Challenge rules. Pure functions: each takes a challenge and returns a new one, or throws ChallengeError. */

export const ENTRY_COUNT = 365
export const TARGET_RUPEES = (ENTRY_COUNT * (ENTRY_COUNT + 1)) / 2 // 66,795

export type NumberStatus = 'available' | 'awaiting_deposit' | 'completed' | 'needs_attention'
/** `voided` means "recorded by mistake", kept separate from a deposit the bank reversed. */
export type DepositStatus = 'pending' | 'successful' | 'reversed' | 'failed' | 'needs_review' | 'voided'
export type DepositSource = 'manual' | 'statement_import' | 'official_api'

export interface ChallengeNumber {
  value: number
  status: NumberStatus
  selectedAt: string | null
  completedAt: string | null
  depositId: string | null
  note: string
}

export interface Deposit {
  id: string
  number: number
  amountPaise: number
  currency: 'INR'
  status: DepositStatus
  source: DepositSource
  reference: string
  transactionDate: string
  recordedAt: string
  note: string
  /** Statement imports only: identifies the bank row, so it is never counted twice. */
  importKey?: string
  bankDescription?: string
}

export interface AuditEntry {
  id: string
  at: string
  number: number | null
  message: string
}

export interface Challenge {
  id: string
  name: string
  startDate: string
  createdAt: string
  numbers: ChallengeNumber[]
  deposits: Deposit[]
  audit: AuditEntry[]
  /** Import keys the user marked as unrelated to the challenge. */
  ignoredImports?: string[]
  /** Where the money goes. Missing means a Slice atom, which has no UPI ID of its own. */
  saveTo?: 'atom' | 'upi'
  /** The savings account that UPI payments go to. */
  payee?: { upiId: string; name: string; mobile?: string }
}

export interface DepositDetails {
  transactionDate: string
  reference: string
  note: string
}

export class ChallengeError extends Error {}

const now = () => new Date().toISOString()

const blank = (value: number): ChallengeNumber => ({
  value,
  status: 'available',
  selectedAt: null,
  completedAt: null,
  depositId: null,
  note: '',
})

export function createChallenge(name = '2027 Savings Challenge', startDate = '2027-01-01'): Challenge {
  return {
    id: crypto.randomUUID(),
    name,
    startDate,
    createdAt: now(),
    numbers: Array.from({ length: ENTRY_COUNT }, (_, i) => blank(i + 1)),
    deposits: [],
    audit: [],
  }
}

export function getNumber(c: Challenge, value: number): ChallengeNumber {
  const found = Number.isInteger(value) ? c.numbers[value - 1] : undefined
  if (!found) throw new ChallengeError(`Choose a whole number from 1 to ${ENTRY_COUNT}.`)
  return found
}

function getActiveDeposit(c: Challenge, id: string): Deposit {
  const found = c.deposits.find((d) => d.id === id)
  if (!found) throw new ChallengeError('That deposit record no longer exists.')
  if (found.status !== 'successful') throw new ChallengeError('Only a successful deposit can be changed.')
  return found
}

const putNumber = (c: Challenge, n: ChallengeNumber): Challenge => ({
  ...c,
  numbers: c.numbers.map((x) => (x.value === n.value ? n : x)),
})

const putDeposit = (c: Challenge, d: Deposit): Challenge => ({
  ...c,
  deposits: c.deposits.map((x) => (x.id === d.id ? d : x)),
})

const log = (c: Challenge, number: number | null, message: string): Challenge => ({
  ...c,
  audit: [...c.audit, { id: crypto.randomUUID(), at: now(), number, message }],
})

/** Latest money first. Deposits at the same time go by when they were recorded. */
export const newestFirst = (deposits: Deposit[]): Deposit[] =>
  deposits.toSorted(
    (a, b) => b.transactionDate.localeCompare(a.transactionDate) || b.recordedAt.localeCompare(a.recordedAt),
  )

const normaliseReference = (s: string) => s.replace(/\s+/g, '').toUpperCase()

function checkDetails(c: Challenge, details: DepositDetails, ignoreDepositId?: string): DepositDetails {
  const time = Date.parse(details.transactionDate)
  if (Number.isNaN(time)) throw new ChallengeError('Enter the date and time of the deposit.')
  // A minute of slack, because the date field has no seconds.
  if (time > Date.now() + 60_000) throw new ChallengeError('The deposit date is in the future.')
  const reference = details.reference.trim()
  const key = normaliseReference(reference)
  const clash =
    key &&
    c.deposits.find(
      (d) => d.id !== ignoreDepositId && d.status !== 'voided' && normaliseReference(d.reference) === key,
    )
  if (clash) throw new ChallengeError(`That transaction reference is already recorded for number ${clash.number}.`)
  return { transactionDate: new Date(time).toISOString(), reference, note: details.note.trim() }
}

export function selectNumber(c: Challenge, value: number, note = ''): Challenge {
  const n = getNumber(c, value)
  if (n.status === 'completed') throw new ChallengeError(`Number ${value} is already completed.`)
  if (n.status === 'awaiting_deposit') throw new ChallengeError(`Number ${value} is already awaiting a deposit.`)
  const next: ChallengeNumber = { ...blank(value), status: 'awaiting_deposit', selectedAt: now(), note: note.trim() }
  return log(putNumber(c, next), value, 'Chosen, awaiting deposit')
}

/** Returns an awaiting or needs-attention number to the available pool. */
export function releaseNumber(c: Challenge, value: number): Challenge {
  const n = getNumber(c, value)
  if (n.status !== 'awaiting_deposit' && n.status !== 'needs_attention')
    throw new ChallengeError(`Number ${value} has nothing to cancel.`)
  return log(putNumber(c, blank(value)), value, 'Returned to available')
}

export function recordDeposit(
  c: Challenge,
  value: number,
  outcome: 'successful' | 'failed',
  details: DepositDetails,
  source: DepositSource = 'manual',
  origin: Pick<Deposit, 'importKey' | 'bankDescription'> = {},
): Challenge {
  const n = getNumber(c, value)
  if (n.status === 'completed') throw new ChallengeError(`Number ${value} is already completed.`)
  if (n.status !== 'awaiting_deposit') throw new ChallengeError(`Choose number ${value} before recording its deposit.`)
  const deposit: Deposit = {
    id: crypto.randomUUID(),
    number: value,
    amountPaise: value * 100,
    currency: 'INR',
    status: outcome,
    source,
    recordedAt: now(),
    ...checkDetails(c, details),
    ...origin,
  }
  const withDeposit = { ...c, deposits: [...c.deposits, deposit] }
  if (outcome === 'failed') return log(withDeposit, value, 'Deposit failed, still awaiting deposit')
  return log(
    putNumber(withDeposit, {
      ...n,
      status: 'completed',
      completedAt: deposit.transactionDate,
      depositId: deposit.id,
      note: deposit.note,
    }),
    value,
    `Deposit of ₹${value} confirmed${source === 'statement_import' ? ' from a statement' : ''}`,
  )
}

/** `reversed`: the bank returned the money. `voided`: the entry was a mistake. */
export function undoDeposit(c: Challenge, depositId: string, reason: 'reversed' | 'voided'): Challenge {
  const d = getActiveDeposit(c, depositId)
  const next = putDeposit(c, { ...d, status: reason })
  return reason === 'reversed'
    ? log(
        putNumber(next, { ...blank(d.number), status: 'needs_attention', depositId: d.id }),
        d.number,
        'Deposit reversed, needs attention',
      )
    : log(putNumber(next, blank(d.number)), d.number, 'Entry removed as a mistake, number available again')
}

/** Corrects a recorded deposit. Changing the number also changes the amount. */
export function editDeposit(c: Challenge, depositId: string, value: number, details: DepositDetails): Challenge {
  const old = getActiveDeposit(c, depositId)
  const target = getNumber(c, value)
  if (value !== old.number && target.status === 'completed')
    throw new ChallengeError(`Number ${value} is already completed.`)
  const checked = checkDetails(c, details, depositId)

  const changes: string[] = []
  if (value !== old.number) changes.push(`number ${old.number} → ${value}`)
  if (checked.transactionDate !== old.transactionDate)
    changes.push(`date ${old.transactionDate} → ${checked.transactionDate}`)
  if (checked.reference !== old.reference)
    changes.push(`reference “${old.reference || 'none'}” → “${checked.reference || 'none'}”`)
  if (checked.note !== old.note) changes.push(`note “${old.note || 'none'}” → “${checked.note || 'none'}”`)
  if (!changes.length) return c

  let next = putDeposit(c, { ...old, ...checked, number: value, amountPaise: value * 100 })
  if (value !== old.number) next = putNumber(next, blank(old.number))
  next = putNumber(next, {
    value,
    status: 'completed',
    selectedAt: target.selectedAt ?? getNumber(c, old.number).selectedAt,
    completedAt: checked.transactionDate,
    depositId,
    note: checked.note,
  })
  return log(next, value, `Edited: ${changes.join('; ')}`)
}

export function renameChallenge(c: Challenge, name: string, startDate: string): Challenge {
  if (!name.trim()) throw new ChallengeError('Give the challenge a name.')
  return log({ ...c, name: name.trim(), startDate }, null, 'Challenge details updated')
}

export interface Progress {
  savedRupees: number
  remainingRupees: number
  completedCount: number
  remainingCount: number
  percentByAmount: number
  percentByCount: number
}

export function getProgress(c: Challenge): Progress {
  const done = c.numbers.filter((n) => n.status === 'completed')
  const savedRupees = done.reduce((sum, n) => sum + n.value, 0)
  return {
    savedRupees,
    remainingRupees: TARGET_RUPEES - savedRupees,
    completedCount: done.length,
    remainingCount: ENTRY_COUNT - done.length,
    percentByAmount: (savedRupees / TARGET_RUPEES) * 100,
    percentByCount: (done.length / ENTRY_COUNT) * 100,
  }
}

const NUMBER_STATUSES: unknown[] = ['available', 'awaiting_deposit', 'completed', 'needs_attention']
const DEPOSIT_STATUSES: unknown[] = ['pending', 'successful', 'reversed', 'failed', 'needs_review', 'voided']
const SOURCES: unknown[] = ['manual', 'statement_import', 'official_api']

/** Checks data from storage or a backup file before the app trusts it. */
export function parseChallenge(data: unknown): Challenge {
  const fail = (why: string): never => {
    throw new ChallengeError(`This is not valid tracker data: ${why}.`)
  }
  const isText = (...xs: unknown[]) => xs.every((x) => typeof x === 'string')
  const isTextOrNull = (...xs: unknown[]) => xs.every((x) => x === null || typeof x === 'string')
  const isTextOrMissing = (...xs: unknown[]) => xs.every((x) => x === undefined || typeof x === 'string')
  const isDate = (x: unknown) => typeof x === 'string' && !Number.isNaN(Date.parse(x))

  const c = data as Challenge
  if (!c || typeof c !== 'object' || !isText(c.id, c.name, c.startDate, c.createdAt)) return fail('missing details')
  if (!Array.isArray(c.numbers) || !Array.isArray(c.deposits) || !Array.isArray(c.audit)) return fail('missing records')

  if (c.ignoredImports !== undefined && !(Array.isArray(c.ignoredImports) && isText(...c.ignoredImports)))
    return fail('the list of ignored payments is damaged')

  if (c.saveTo !== undefined && c.saveTo !== 'atom' && c.saveTo !== 'upi') return fail('the savings place is damaged')
  if (c.payee !== undefined && !(c.payee && isText(c.payee.upiId, c.payee.name) && isTextOrMissing(c.payee.mobile))) return fail('the savings UPI ID is damaged')

  const byId = new Map<string, Deposit>()
  for (const d of c.deposits) {
    if (
      !d ||
      !isText(d.id, d.reference, d.note) ||
      !isTextOrMissing(d.importKey, d.bankDescription) ||
      !isDate(d.transactionDate) ||
      !isDate(d.recordedAt) ||
      !DEPOSIT_STATUSES.includes(d.status) ||
      !SOURCES.includes(d.source) ||
      d.currency !== 'INR' ||
      !Number.isInteger(d.number) ||
      d.number < 1 ||
      d.number > ENTRY_COUNT ||
      d.amountPaise !== d.number * 100 ||
      byId.has(d.id)
    )
      fail('a deposit record is damaged')
    byId.set(d.id, d)
  }

  if (c.numbers.length !== ENTRY_COUNT) fail(`expected ${ENTRY_COUNT} numbers`)
  c.numbers.forEach((n, i) => {
    if (
      !n ||
      n.value !== i + 1 ||
      !NUMBER_STATUSES.includes(n.status) ||
      !isText(n.note) ||
      !isTextOrNull(n.selectedAt, n.completedAt, n.depositId)
    )
      return fail(`number ${i + 1} is damaged`)
    if (n.status === 'completed') {
      const d = n.depositId ? byId.get(n.depositId) : undefined
      if (!d || d.status !== 'successful' || d.number !== n.value) fail(`number ${n.value} has no matching deposit`)
    }
  })
  const successful = c.deposits.filter((d) => d.status === 'successful').length
  if (successful !== c.numbers.filter((n) => n.status === 'completed').length)
    fail('successful deposits do not match completed numbers')

  for (const a of c.audit)
    if (!a || !isText(a.id, a.message) || !isDate(a.at) || (a.number !== null && !Number.isInteger(a.number)))
      fail('the change log is damaged')
  return c
}
