import { describe, expect, it } from 'vitest'
import { deserialise, serialise } from '../storage/repository'
import {
  createChallenge,
  editDeposit,
  getNumber,
  getProgress,
  newestFirst,
  parseChallenge,
  recordDeposit,
  releaseNumber,
  selectNumber,
  TARGET_RUPEES,
  undoDeposit,
  type Challenge,
} from './challenge'
import { depositsToCsv } from './csv'
import { percent, rupees } from './format'

const details = (reference = '', note = '') => ({ transactionDate: '2026-01-05T10:00:00.000Z', reference, note })
const complete = (c: Challenge, n: number, reference = '', note = '') =>
  recordDeposit(selectNumber(c, n), n, 'successful', details(reference, note))

describe('totals', () => {
  it('has each number from 1 to 365 once, adding up to ₹66,795', () => {
    const values = createChallenge().numbers.map((n) => n.value)
    expect(new Set(values).size).toBe(365)
    expect([Math.min(...values), Math.max(...values)]).toEqual([1, 365])
    expect(values.reduce((a, b) => a + b)).toBe(66795)
    expect(TARGET_RUPEES).toBe(66795)
    expect(rupees(TARGET_RUPEES)).toBe('₹66,795')
  })

  it('adds ₹159 and one entry when 159 is completed', () => {
    const p = getProgress(complete(createChallenge(), 159))
    expect(p).toMatchObject({ savedRupees: 159, remainingRupees: 66636, completedCount: 1, remainingCount: 364 })
    expect(p.percentByAmount).toBeCloseTo((159 / 66795) * 100)
    expect(p.percentByCount).toBeCloseTo((1 / 365) * 100)
  })

  it('reaches exactly 100% when every number is completed, and not before', () => {
    let c = createChallenge()
    for (let n = 365; n >= 2; n--) c = complete(c, n)
    expect(percent(getProgress(c).percentByAmount)).toBe('99.9%')
    c = complete(c, 1)
    expect(getProgress(c)).toMatchObject({ savedRupees: 66795, remainingRupees: 0, percentByAmount: 100 })
  })
})

describe('number rules', () => {
  it('rejects anything outside 1 to 365', () => {
    for (const n of [0, 366, -1, 1.5, Number.NaN]) expect(() => selectNumber(createChallenge(), n)).toThrow()
  })

  it('does not count a number that is only chosen, and lets it be cancelled', () => {
    const c = selectNumber(createChallenge(), 25)
    expect(getProgress(c).savedRupees).toBe(0)
    expect(getNumber(releaseNumber(c, 25), 25).status).toBe('available')
  })

  it('cannot complete a number twice, or without choosing it', () => {
    const c = complete(createChallenge(), 25)
    expect(() => selectNumber(c, 25)).toThrow(/already completed/)
    expect(() => recordDeposit(c, 25, 'successful', details())).toThrow(/already completed/)
    expect(() => recordDeposit(c, 26, 'successful', details())).toThrow(/Choose number 26/)
  })
})

describe('deposits', () => {
  it('stores paise', () => {
    expect(complete(createChallenge(), 159).deposits[0]?.amountPaise).toBe(15900)
  })

  it('keeps a failed deposit out of the total and leaves the number awaiting', () => {
    const c = recordDeposit(selectNumber(createChallenge(), 40), 40, 'failed', details())
    expect(getProgress(c).savedRupees).toBe(0)
    expect(getNumber(c, 40).status).toBe('awaiting_deposit')
    expect(c.deposits[0]?.status).toBe('failed')
  })

  it('rejects a repeated transaction reference, ignoring case and spaces', () => {
    const c = selectNumber(complete(createChallenge(), 10, 'UTR 123a'), 11)
    expect(() => recordDeposit(c, 11, 'successful', details('utr123A'))).toThrow(/already recorded for number 10/)
  })

  it('rejects missing and future dates', () => {
    const c = selectNumber(createChallenge(), 5)
    expect(() => recordDeposit(c, 5, 'successful', { ...details(), transactionDate: '' })).toThrow(/date/)
    const future = new Date(Date.now() + 86_400_000).toISOString()
    expect(() => recordDeposit(c, 5, 'successful', { ...details(), transactionDate: future })).toThrow(/future/)
  })

  it('takes a reversed deposit off the total, flags the number and keeps the record', () => {
    const before = complete(createChallenge(), 300, 'A1')
    const c = undoDeposit(before, before.deposits[0]!.id, 'reversed')
    expect(getProgress(c).savedRupees).toBe(0)
    expect(getNumber(c, 300).status).toBe('needs_attention')
    expect(c.deposits[0]?.status).toBe('reversed')
    expect(c.audit.at(-1)?.message).toMatch(/reversed/)
    expect(getProgress(complete(c, 300, 'A2')).savedRupees).toBe(300)
  })

  it('frees the number and its reference when an entry was a mistake', () => {
    const before = complete(createChallenge(), 50, 'A1')
    const c = undoDeposit(before, before.deposits[0]!.id, 'voided')
    expect(getNumber(c, 50).status).toBe('available')
    expect(getProgress(complete(c, 51, 'A1')).savedRupees).toBe(51)
  })

  it('moves a deposit to the right number and logs the change', () => {
    const before = complete(complete(createChallenge(), 60), 70)
    const id = before.deposits[0]!.id
    expect(() => editDeposit(before, id, 70, details())).toThrow(/already completed/)
    const c = editDeposit(before, id, 61, details())
    expect(getNumber(c, 60).status).toBe('available')
    expect(getProgress(c).savedRupees).toBe(131)
    expect(c.deposits[0]?.amountPaise).toBe(6100)
    expect(c.audit.at(-1)?.message).toContain('number 60 → 61')
  })
})

describe('saved data', () => {
  it('survives a save and load', () => {
    const c = complete(createChallenge(), 159, 'A1', 'first')
    expect(deserialise(serialise(c))).toEqual(c)
  })

  it('refuses damaged data', () => {
    const c = complete(createChallenge(), 159)
    expect(() => deserialise('nope')).toThrow(/not JSON/)
    expect(() => deserialise('{}')).toThrow(/unsupported version/)
    expect(() => parseChallenge({ ...c, numbers: c.numbers.slice(1) })).toThrow()
    expect(() => parseChallenge({ ...c, deposits: [] })).toThrow(/no matching deposit/)
  })
})

describe('CSV', () => {
  it('escapes quotes and disarms formulas', () => {
    const csv = depositsToCsv(complete(createChallenge(), 7, '=1+1', 'said "hi", ok'))
    expect(csv).toContain(`'=1+1`)
    expect(csv).toContain('"said ""hi"", ok"')
    expect(csv.split('\r\n')).toHaveLength(2)
  })
})

it('lists deposits by when the money moved, not when they were recorded', () => {
  const add = (c: Challenge, n: number, day: string) =>
    recordDeposit(selectNumber(c, n), n, 'successful', { ...details(), transactionDate: `${day}T10:00:00.000Z` })
  const c = add(add(add(createChallenge(), 60, '2026-01-27'), 1, '2026-01-23'), 13, '2026-01-26')
  expect(newestFirst(c.deposits).map((d) => d.number)).toEqual([60, 13, 1])
})

it('rounds percentages, but never up to 100', () => {
  expect([percent((5 / 365) * 100), percent(99.97), percent(100), percent(0)]).toEqual(['1.4%', '99.9%', '100.0%', '0.0%'])
})
