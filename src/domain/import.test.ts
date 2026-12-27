import { describe, expect, it } from 'vitest'
import { parseStatementCsv, parseStatementTable, parseStatementText } from '../integrations/parseStatement'
import { deserialise, serialise } from '../storage/repository'
import { createChallenge, getNumber, getProgress, undoDeposit } from './challenge'
import { importDeposits, matchTransactions, setIgnored } from './importMatch'

const LINES = [
  'Statement period 01-12-2026 to 27-12-2026',
  'Date Description Debit Credit Balance',
  '20-12-2026 NEFT Salary 50,000.00 51,000.00',
  '21-12-2026 Transfer to atom 159.00 50,841.00',
  '22-12-2026 UPI/509876543210/Grocery Store 25.00 50,816.00',
  'Bengaluru',
  '23-12-2026 UPI/509876543211/Tea 10.50 50,805.50',
  '24-12-2026 Transfer to atom 300.00 50,505.50',
  '25-12-2026 Transfer to atom 300.00 50,205.50',
  '26-12-2026 Transfer from atom 40.00 50,245.50',
  '27-12-2026 UPI failed 60.00 50,245.50',
  'Closing balance 50,245.50',
]
const { transactions } = parseStatementText(LINES)
const states = (c = createChallenge()) =>
  matchTransactions(c, transactions).map((m) => [m.number, m.state, m.suggested])

describe('reading statements', () => {
  it('reads dates, amounts, references and direction', () => {
    expect(transactions).toHaveLength(8)
    expect(transactions[1]).toMatchObject({ day: '2026-12-21', amountPaise: 15900, direction: 'out' })
    expect(transactions[2]).toMatchObject({ reference: '509876543210', description: 'UPI/509876543210/Grocery Store Bengaluru' })
    expect(transactions[6]?.direction).toBe('in')
  })

  it('works out direction when the newest row is first', () => {
    const { transactions: t } = parseStatementText(['3 Dec 2026 A 5.00 90.00', '2 Dec 2026 B 5.00 95.00', '1 Dec 2026 C 20.00 100.00'])
    expect(t.map((x) => x.direction)).toEqual(['out', 'out', 'unknown'])
  })

  it('handles other layouts', () => {
    const one = (line: string) => parseStatementText([line]).transactions[0]
    expect(one('1 21/12/2026 21/12/2026 To atom 0.00 159.00 900.00')).toMatchObject({ day: '2026-12-21', amountPaise: 15900 })
    expect(one("21 Dec '26 Atom -₹159")).toMatchObject({ day: '2026-12-21', amountPaise: 15900, direction: 'out' })
    expect(one('Dec 21, 2026 Atom ₹1,159.00 Cr')).toMatchObject({ amountPaise: 115900, direction: 'in' })
    expect(one('31-02-2026 Atom 5.00')).toBeUndefined()
  })

  it('reads statements laid out the way other banks do it', () => {
    const wide = parseStatementCsv(
      'Txn Date,Value Date,Description,Ref No./Cheque No.,Withdrawal Amt.,Deposit Amt.,Closing Balance\n' +
        '21/12/26,21/12/26,IMPS FROM SALARY A/C,512345678901,,159.00,"1,159.00"\n',
    )
    expect(wide.transactions[0]).toMatchObject({ day: '2026-12-21', amountPaise: 15900, direction: 'in', reference: '512345678901' })
    const marked = parseStatementCsv('Date,Particulars,Amount,Dr/Cr,Balance\n21-Dec-2026,Self transfer,25.00,CR,125.00\n')
    expect(marked.transactions[0]).toMatchObject({ day: '2026-12-21', amountPaise: 2500, direction: 'in' })
    const text = parseStatementText(['21-Dec-2026 21-Dec-2026 NEFT SELF 300.00 (Cr) 1,300.00 (Cr)'])
    expect(text.transactions[0]).toMatchObject({ amountPaise: 30000, direction: 'in' })
  })

  it('counts a row it cannot understand instead of guessing', () => {
    expect(parseStatementText(['21-12-2026 Odd 1.00 2.00 3.00'])).toEqual({ transactions: [], unreadable: 1 })
  })

  it('reads CSV with debit and credit columns, or one signed amount', () => {
    const a = parseStatementCsv('Account,1\nDate,Narration,Debit,Credit,Balance,Ref No\n21-12-2026,"To atom, daily",159.00,,"50,841.00",AB12\n')
    expect(a.transactions[0]).toMatchObject({ amountPaise: 15900, direction: 'out', reference: 'AB12', description: 'To atom, daily' })
    const b = parseStatementCsv('Date,Description,Amount,Status\r\n2026-12-21,Atom,-₹25,Success\r\n2026-12-22,Atom,-₹26,Failed')
    expect(b.transactions.map((t) => [t.amountPaise, t.direction, t.settled])).toEqual([[2500, 'out', true], [2600, 'out', false]])
  })
})

describe('matching', () => {
  it('suggests only clear transfers into an atom', () => {
    expect(states()).toEqual([
      [159, 'ready', true],
      [25, 'ready', false],
      [300, 'ready', false],
      [300, 'ready', false],
      [40, 'ready', false],
      [60, 'not_settled', false],
    ])
  })

  it('suggests an email about money added to an atom, but not taken from one', () => {
    const t = (description: string) => ({ ...transactions[1]!, direction: 'in' as const, description })
    const suggested = (d: string) => matchTransactions(createChallenge(), [t(d)])[0]?.suggested
    expect(suggested('₹159 added to your Travel atom')).toBe(true)
    expect(suggested('₹159 credited from your Travel atom')).toBe(false)
  })

  it('adds a confirmed payment once, even after a save and a second import', () => {
    const c = deserialise(serialise(importDeposits(createChallenge(), [transactions[1]!])))
    expect(getProgress(c).savedRupees).toBe(159)
    expect(c.deposits[0]).toMatchObject({ source: 'statement_import', status: 'successful' })
    expect(states(c)[0]).toEqual([159, 'already_imported', false])
    expect(() => importDeposits(c, [transactions[1]!])).toThrow(/no longer be added/)
  })

  it('never fills one number twice, and records nothing if one payment is invalid', () => {
    const c = createChallenge()
    expect(() => importDeposits(c, [transactions[4]!, transactions[5]!])).toThrow()
    expect(getProgress(c).savedRupees).toBe(0)
    expect(states(importDeposits(c, [transactions[4]!])).slice(2, 4)).toEqual([
      [300, 'already_imported', false],
      [300, 'number_completed', false],
    ])
  })

  it('refuses failed payments, and lets a removed one be imported again', () => {
    expect(() => importDeposits(createChallenge(), [transactions[7]!])).toThrow()
    const c = importDeposits(createChallenge(), [transactions[1]!])
    const undone = undoDeposit(c, c.deposits[0]!.id, 'voided')
    expect(getNumber(importDeposits(undone, [transactions[1]!]), 159).status).toBe('completed')
  })

  it('remembers payments that are not savings', () => {
    const key = transactions[2]!.key
    const c = deserialise(serialise(setIgnored(createChallenge(), key, true)))
    expect(states(c)[1]?.[1]).toBe('ignored')
    expect(states(setIgnored(c, key, false))[1]?.[1]).toBe('ready')
  })
})

it('reads Excel tables with day-number dates and one debit/credit column', () => {
  const direction = parseStatementTable([
    ['Statement for', 'December'],
    ['Transaction Date', 'Details', 'Debit/Credit', 'Amount', 'Balance'],
    ['46383', 'Atom', 'Debit', '159', '841'],
    ['27 Dec 2026, 08:20 PM', 'Salary', 'Credit', '25.5', '866.5'],
  ])
  expect(direction.transactions.map((t) => [t.day, t.amountPaise, t.direction])).toEqual([
    ['2026-12-27', 15900, 'out'],
    ['2026-12-27', 2550, 'in'],
  ])
  const signed = parseStatementTable([['Date', 'Details', 'Debit/Credit'], ['27/12/2026', 'Atom', '-7']])
  expect(signed.transactions[0]).toMatchObject({ amountPaise: 700, direction: 'out' })
})
