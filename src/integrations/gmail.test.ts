import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildQuery, decodeBase64Url, dropCopies, findStatementParts, isFromBank } from './gmail'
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

describe('several Gmail accounts', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  /** A pretend Google where each sign-in picks the next address and each mailbox holds one payment email. */
  async function setUp(addresses: string[]) {
    const store = new Map<string, string>()
    const expired = new Set<string>()
    const asked: unknown[] = []
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    const oauth2 = {
      initTokenClient: (o: { callback: (r: object) => void }) => ({
        requestAccessToken: (options: unknown) => {
          asked.push(options)
          o.callback({ access_token: addresses.shift(), expires_in: 3600 })
        },
      }),
      hasGrantedAllScopes: () => true,
      revoke: (_: string, done: () => void) => done(),
    }
    vi.stubGlobal('window', { google: { accounts: { oauth2 } } })
    vi.stubGlobal('fetch', async (url: string, init: { headers: { Authorization: string } }) => {
      const email = init.headers.Authorization.slice(7)
      if (expired.has(email)) return new Response('', { status: 401 })
      const { pathname } = new URL(url)
      if (pathname.endsWith('/profile')) return Response.json({ emailAddress: email })
      if (pathname.endsWith('/messages')) return Response.json({ messages: [{ id: `m-${email}` }] })
      const headers = [
        { name: 'From', value: 'slice <a@slice.example>' },
        { name: 'Subject', value: `Paid from ${email}` },
      ]
      return Response.json({ id: `m-${email}`, internalDate: '1', payload: { headers } })
    })
    return { gmail: await import('./gmail'), expired, asked }
  }

  it('adds accounts and checks them together', async () => {
    const { gmail, asked } = await setUp(['a@x.com', 'b@x.com', 'a@x.com'])
    await gmail.connectGmail()
    await gmail.connectGmail()
    await gmail.connectGmail('a@x.com')
    expect(asked).toEqual([
      { prompt: 'select_account' },
      { prompt: 'select_account' },
      { prompt: '', login_hint: 'a@x.com' },
    ])
    expect(gmail.listAccounts()).toEqual([{ email: 'a@x.com', live: true }, { email: 'b@x.com', live: true }])
    const { emails, problems } = await gmail.fetchBankEmails('slice')
    expect(emails.map((e) => e.account)).toEqual(['a@x.com', 'b@x.com'])
    expect(problems).toEqual([])
    await gmail.disconnectGmail('a@x.com')
    expect(gmail.listAccounts()).toEqual([{ email: 'b@x.com', live: true }])
  })

  it('still checks the others when one expires, and says which was missed', async () => {
    const { gmail, expired } = await setUp(['a@x.com', 'b@x.com'])
    await gmail.connectGmail()
    await gmail.connectGmail()
    expired.add('a@x.com')
    const { emails, problems } = await gmail.fetchBankEmails('slice')
    expect(emails.map((e) => e.account)).toEqual(['b@x.com'])
    expect(problems).toEqual([expect.stringMatching(/^a@x\.com was not checked.*expired/)])
    expect(gmail.listAccounts()[0]).toEqual({ email: 'a@x.com', live: false })
    // It stays listed, so the next check mentions it too.
    expect((await gmail.fetchBankEmails('slice')).problems).toHaveLength(1)
    expired.add('b@x.com')
    await expect(gmail.fetchBankEmails('slice')).rejects.toThrow(/a@x\.com.*b@x\.com/)
  })

  it('keeps a forwarded email once, but repeats within one account', () => {
    const email = { day: '2026-12-27', subject: 'Paid', body: '₹5 paid', files: [] }
    const list = [
      { ...email, id: '1', account: 'a' },
      { ...email, id: '2', account: 'b' },
      { ...email, id: '3', account: 'a' },
    ]
    expect(dropCopies(list).map((e) => e.id)).toEqual(['1', '3'])
  })
})
