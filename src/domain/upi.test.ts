import { describe, expect, it } from 'vitest'
import type { ImportedTransaction } from '../integrations/transactionSource'
import { deserialise, serialise } from '../storage/repository'
import { createChallenge } from './challenge'
import { matchTransactions } from './importMatch'
import { setPayee, setSaveTo, upiLink } from './upi'

const withPayee = () => setPayee(createChallenge(), { upiId: ' my.savings-1@okbank ', name: ' Asha & Co ' })

describe('UPI payments', () => {
  it('fills in the payee and the exact amount', () => {
    expect(upiLink(withPayee(), 159)).toBe(
      'upi://pay?pa=my.savings-1@okbank&pn=Asha%20%26%20Co&am=159.00&cu=INR&tn=365%20Savings%20159',
    )
  })

  it('refuses bad UPI IDs, a missing name, a missing payee and numbers outside 1 to 365', () => {
    for (const upiId of ['', 'savings', 'me@gmail.com', '9876543210', 'a@b&am=9', 'a b@bank'])
      expect(() => setPayee(createChallenge(), { upiId, name: 'Asha' }), upiId).toThrow(/UPI ID/)
    expect(() => setPayee(createChallenge(), { upiId: 'a@bank', name: ' ' })).toThrow(/name/)
    expect(() => upiLink(createChallenge(), 1)).toThrow(/Settings/)
    expect(() => upiLink(withPayee(), 366)).toThrow(/365/)
  })

  it('tidies the optional mobile number and refuses a wrong one', () => {
    const save = (mobile: string) => setPayee(createChallenge(), { upiId: 'a@bank', name: 'Asha', mobile }).payee
    for (const m of ['9876543210', '+91 98765 43210', '919876543210', '09876543210']) expect(save(m)?.mobile).toBe('9876543210')
    expect(save('9198765432')?.mobile).toBe('9198765432')
    expect(save(' ')).not.toHaveProperty('mobile')
    for (const m of ['12345', '1234567890', '98765432101']) expect(() => save(m), m).toThrow(/mobile/)
  })

  it('is kept in backups, can be removed, and is checked on restore', () => {
    const c = withPayee()
    expect(deserialise(serialise(c)).payee).toEqual({ upiId: 'my.savings-1@okbank', name: 'Asha & Co' })
    expect(setPayee(c, null)).not.toHaveProperty('payee')
    const damaged = { ...c, payee: { upiId: 5 } } as never
    expect(() => deserialise(serialise(damaged))).toThrow(/UPI/)
  })

  it('suggests bank payments sent to the saved UPI ID, and no others', () => {
    const paid = (key: string, amount: number, description: string, direction: 'in' | 'out' = 'out'): ImportedTransaction => ({
      key, day: '2026-12-28', amountPaise: amount * 100, direction, description, reference: '', settled: true,
    })
    const payments = [
      paid('a', 159, 'Rs 159 debited to VPA MY.SAVINGS-1@OKBANK'),
      paid('b', 25, 'Rs 25 paid to shop@okbank'),
      paid('c', 30, 'Rs 30 sent to notmy.savings-1@okbank'),
      paid('d', 40, 'Rs 40 received in my.savings-1@okbank', 'in'),
      paid('e', 50, 'To atom, daily'),
    ]
    const suggested = (c: ReturnType<typeof withPayee>) => matchTransactions(c, payments).map((m) => m.suggested)
    expect(suggested(setSaveTo(withPayee(), 'upi'))).toEqual([true, false, false, false, true])
    // The UPI ID belongs to the whole Slice account, so it does not show that money reached the atom.
    expect(suggested(withPayee())).toEqual([false, false, false, false, true])
    expect(suggested(setSaveTo(withPayee(), 'atom'))).toEqual([false, false, false, false, true])
  })

  it('keeps where the money goes in backups and refuses unknown places', () => {
    expect(deserialise(serialise(setSaveTo(withPayee(), 'upi'))).saveTo).toBe('upi')
    expect(() => deserialise(serialise({ ...withPayee(), saveTo: 'sofa' } as never))).toThrow(/savings place/)
  })
})
