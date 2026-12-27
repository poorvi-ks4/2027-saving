import { expect, it } from 'vitest'
import { addMonths, monthLayout, savedByDay, totalRupees } from './calendar'
import { createChallenge, recordDeposit, selectNumber, undoDeposit } from './challenge'

it('lays out months, including leap years and year ends', () => {
  expect(monthLayout('2026-12')).toMatchObject({ blanks: 2 })
  expect(monthLayout('2026-12').days).toHaveLength(31)
  expect(monthLayout('2027-02').days.at(-1)).toBe('2027-02-28')
  expect(monthLayout('2028-02').days).toHaveLength(29)
  expect(addMonths('2026-12', 1)).toBe('2027-01')
  expect(addMonths('2027-01', -1)).toBe('2026-12')
})

it('adds up each day and leaves out deposits that did not count', () => {
  const add = (c: ReturnType<typeof createChallenge>, n: number, local: string) =>
    recordDeposit(selectNumber(c, n), n, 'successful', { transactionDate: new Date(local).toISOString(), reference: '', note: '' })
  let c = add(add(add(createChallenge(), 9, '2026-12-25T00:05'), 3, '2026-12-25T23:55'), 13, '2026-12-26T10:00')
  c = undoDeposit(c, c.deposits.find((d) => d.number === 13)!.id, 'voided')
  const days = savedByDay(c)
  expect([...days.keys()]).toEqual(['2026-12-25'])
  expect(totalRupees(days.get('2026-12-25')!)).toBe(12)
})
