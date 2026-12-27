import { describe, expect, it } from 'vitest'
import { buildQuery, decodeBase64Url, findStatementParts, isFromBank } from './gmail'
import { parseStatementText } from './parseStatement'
import { parseAlert } from './parseAlert'
import { addAlerts, mergeStatements } from './readStatements'

describe('Gmail search', () => {
  it('looks only at statement files from the named banks', () => {
    expect(buildQuery('slice, HDFC Bank', 'statements')).toBe(
      '{from:"slice" from:"HDFC Bank" "slice" filename:"slice" "HDFC Bank" filename:"HDFC Bank"} {filename:pdf filename:csv filename:xlsx filename:xls} newer_than:400d',
    )
  })
  it('cannot be widened by typed search operators', () => {
    expect(buildQuery('a" } in:anywhere -b', 'statements')).toBe('{from:"a in anywhere b" "a in anywhere b" filename:"a in anywhere b"} {filename:pdf filename:csv filename:xlsx filename:xls} newer_than:400d')
    expect(() => buildQuery(' , "" ', 'alerts')).toThrow(/bank/)
  })
  it('finds nested statement attachments and skips others', () => {
    const file = (filename: string, size = 10) => ({ filename, body: { size } })
    const tree = { parts: [{ parts: [file('Dec.PDF')] }, file('logo.png'), file('a.csv'), file('b.xlsx'), file('huge.pdf', 99e6)] }
    expect(findStatementParts(tree).map((p) => p.filename)).toEqual(['Dec.PDF', 'a.csv', 'b.xlsx'])
  })
  it('accepts a statement from a plain noreply sender, but not a passing mention', () => {
    const email = (filename: string) => ({
      id: '1',
      internalDate: '1',
      payload: { headers: [{ name: 'From', value: 'noreply <noreply@example.com>' }], parts: [{ filename, body: { size: 9 } }] },
    })
    expect(isFromBank(email('slice_statement.xlsx'), 'slice')).toBe(true)
    expect(isFromBank(email('pizza-menu.pdf'), 'slice')).toBe(false)
  })
  it('decodes Gmail attachments', () => {
    expect([...decodeBase64Url('-_8')]).toEqual([251, 255])
  })
})

it('keeps a payment once when two statements overlap', () => {
  const nov = parseStatementText(['30-11-2026 Atom 5.00 95.00', '01-12-2026 Atom 6.00 89.00'])
  const dec = parseStatementText(['01-12-2026 Atom 6.00 89.00', '02-12-2026 Atom 7.00 82.00'])
  expect(mergeStatements([nov, dec]).transactions.map((t) => t.amountPaise)).toEqual([500, 600, 700])
})

describe('payment emails', () => {
  const read = (subject: string, body = '') => parseAlert({ id: 'x', day: '2026-12-27', subject, body })

  it('reads the payment and leaves out the balance', () => {
    expect(read('Transaction alert', 'Rs. 159.00 has been debited from A/c XX12. Avl Bal: Rs. 5,000.00.')).toMatchObject({
      amountPaise: 15900,
      direction: 'out',
      day: '2026-12-27',
      settled: true,
    })
    expect(read('₹25 added to your Daily saver atom')).toMatchObject({ amountPaise: 2500, direction: 'in' })
    expect(read('Paid', 'INR 40 sent via UPI, bal INR 900. UPI Ref 512345678901')).toMatchObject({ amountPaise: 4000, reference: '512345678901' })
  })

  it('ignores codes, offers, future payments and unclear amounts', () => {
    expect(read('Your OTP to get ₹50 debited is 123456')).toBeNull()
    expect(read('Offer: ₹100 cashback credited on your next order')).toBeNull()
    expect(read('₹99 will be debited tomorrow')).toBeNull()
    expect(read('₹10 paid and ₹20 paid')).toBeNull()
    expect(read('Your monthly newsletter')).toBeNull()
  })

  it('does not treat a failed payment as settled', () => {
    expect(read('₹60 could not be paid', 'Payment of ₹60 to be paid failed.')?.settled).toBe(false)
  })

  it('drops an email the statement already covers', () => {
    const statement = parseStatementText(['27-12-2026 Atom 159.00 900.00'])
    const alerts = [read('₹159 debited')!, read('₹25 debited')!]
    expect(addAlerts(statement, alerts).transactions.map((t) => t.amountPaise)).toEqual([15900, 2500])
  })
})
