import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { type Challenge, ENTRY_COUNT } from '../domain/challenge'
import { formatDay, rupees } from '../domain/format'
import { importDeposits, type Match, matchTransactions, type MatchState, setIgnored } from '../domain/importMatch'
import {
  connectGmail,
  disconnectGmail,
  fetchBankEmails,
  isConnected,
  listAccounts,
  loadGoogle,
  type StatementFile,
} from '../integrations/gmail'
import { parseAlert } from '../integrations/parseAlert'
import { addAlerts, mergeStatements, readStatements } from '../integrations/readStatements'
import type { ImportedTransaction, ParsedStatement } from '../integrations/transactionSource'
import type { Run } from '../useChallenge'

const WHY: Record<Exclude<MatchState, 'ready'>, string> = {
  already_imported: 'Already in your tracker',
  number_completed: 'This number is already completed',
  not_settled: 'Marked as failed, pending or reversed',
  ignored: 'You said this is not savings',
}
const DIRECTION = { in: 'money in', out: 'money out', unknown: 'direction unclear' }

function Payment({ match }: { match: Match }) {
  const t = match.transaction
  return (
    <span className="min-w-0 flex-1 break-words">
      <span className="font-semibold tabular-nums">{rupees(match.number)}</span>{' '}
      <span className="text-sm text-soft">
        {formatDay(t.day)}, {DIRECTION[t.direction]}
      </span>
      <span className="block text-sm">{t.description || 'No description'}</span>
    </span>
  )
}

const BANKS_KEY = '365-savings-banks'
const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')

interface CheckedEmail {
  id: string
  account: string
  day: string
  subject: string
  result: string
}

interface Props {
  challenge: Challenge
  run: Run
  onDone: (message: string) => void
}

export function Import({ challenge, run, onDone }: Props) {
  const [banks, setBanks] = useState(() => localStorage.getItem(BANKS_KEY) ?? 'slice')
  const [accounts, setAccounts] = useState(listAccounts)
  const connected = accounts.some((a) => a.live)
  const [status, setStatus] = useState('')
  const [checkedEmails, setCheckedEmails] = useState<CheckedEmail[]>([])
  const results = useRef<HTMLDivElement>(null)
  const [locked, setLocked] = useState<StatementFile[]>([])
  const [password, setPassword] = useState('')
  const [parsed, setParsed] = useState<ParsedStatement | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const matches = useMemo(() => matchTransactions(challenge, parsed?.transactions ?? []), [challenge, parsed])
  const ready = matches
    .filter((m) => m.state === 'ready')
    .sort((a, b) => Number(b.suggested) - Number(a.suggested) || b.transaction.day.localeCompare(a.transaction.day))
  const others = matches.filter((m) => m.state !== 'ready')
  const chosen = ready.filter((m) => picked.has(m.transaction.key))
  const total = chosen.reduce((sum, m) => sum + m.number, 0)

  useEffect(() => {
    loadGoogle().catch((e) => setError(messageOf(e)))
  }, [])

  /** Reads files into the list. With a password, it adds to what is already there. */
  async function read(files: StatementFile[], secret?: string, alerts: ImportedTransaction[] = []) {
    const result = await readStatements(files, secret)
    const merged = addAlerts(mergeStatements(secret && parsed ? [parsed, result] : [result]), alerts)
    setLocked(result.locked)
    if (result.unsupported.length)
      setError(`${result.unsupported.join(', ')} is password-protected or an older Excel file, which this app cannot open. Ask your bank for the PDF instead.`)
    else if (secret && result.locked.length) setError('That password did not open every file.')
    else if (result.failed.length) setError(`No payments could be read from ${result.failed.join(', ')}. The file may be damaged or scanned, or its columns may have unusual headings.`)
    if (!result.locked.length) setPassword('')
    if (!merged.transactions.length) return
    setParsed(merged)
    const suggested = matchTransactions(challenge, merged.transactions).filter((m) => m.suggested)
    setPicked(new Set(suggested.map((m) => m.transaction.key)))
  }

  async function work(label: string, task: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setStatus(label)
    try {
      await task()
    } catch (e) {
      setStatus('')
      setError(messageOf(e))
    } finally {
      setBusy(false)
      setAccounts(listAccounts())
      // The result is below both cards, so bring it into view.
      requestAnimationFrame(() => results.current?.scrollIntoView({ block: 'start' }))
    }
  }

  function startOver() {
    setCheckedEmails([])
    setParsed(null)
    setPicked(new Set())
    setLocked([])
    setPassword('')
  }

  const checked = useRef(false)

  /** Checks every connected account, after signing one in if asked to. */
  const checkGmail = (signIn?: () => Promise<void>) => {
    checked.current = true // Signing in here must not also set off the automatic check below.
    return work('Checking your Gmail…', async () => {
      // First, so that closing Google's window leaves the current list alone.
      if (signIn) await signIn()
      setAccounts(listAccounts())
      startOver()
      localStorage.setItem(BANKS_KEY, banks)
      const { files, emails, problems } = await fetchBankEmails(banks)
      const payments: ImportedTransaction[] = []
      const seen = emails.map((e): CheckedEmail => {
        const { id, account, day, subject } = e
        const about = { id, account, day, subject }
        if (e.files.length) return { ...about, result: `Statement: ${e.files.join(', ')}` }
        const payment = parseAlert(e)
        if (!payment) return { ...about, result: 'No single payment named in this email' }
        payments.push(payment)
        const amount = payment.amountPaise / 100
        const usable = Number.isInteger(amount) && amount >= 1 && amount <= ENTRY_COUNT
        return { ...about, result: `Payment of ₹${amount}${usable ? '' : ', which is not a number from 1 to 365'}` }
      })
      setCheckedEmails(seen)
      setStatus(
        emails.length
          ? `Checked ${emails.length} ${emails.length === 1 ? 'email' : 'emails'}: ${files.length} statement ${files.length === 1 ? 'file' : 'files'} and ${payments.length} ${payments.length === 1 ? 'payment' : 'payments'} found.`
          : `Your Gmail has no recent emails from “${banks}”. Open an email from your bank, copy the sender’s address, and use it above.`,
      )
      await read(files, undefined, payments)
      if (problems.length) setError((other) => [...problems, other].filter(Boolean).join(' '))
    })
  }

  // Already signed in, for example from the landing page: check without another tap.
  useEffect(() => {
    if (checked.current || !isConnected()) return
    void checkGmail()
  })

  const openFile = (file: File) =>
    work(`File: ${file.name}`, async () => {
      startOver()
      const name = file.type === 'application/pdf' && !/\.pdf$/i.test(file.name) ? `${file.name}.pdf` : file.name
      await read([{ name, data: new Uint8Array(await file.arrayBuffer()) }])
    })

  function toggle(match: Match) {
    const next = new Set(picked)
    if (!next.delete(match.transaction.key)) {
      // One payment per number: choosing this one drops any other of the same amount.
      for (const m of ready) if (m.number === match.number) next.delete(m.transaction.key)
      next.add(match.transaction.key)
    }
    setPicked(next)
  }

  async function add() {
    setBusy(true)
    const problem = await run((c) => importDeposits(c, chosen.map((m) => m.transaction)))
    setBusy(false)
    setError(problem)
    if (!problem) {
      setPicked(new Set())
      onDone(`${rupees(total)} added from your statement.`)
    }
  }

  const ignore = async (key: string, value: boolean) => setError(await run((c) => setIgnored(c, key, value)))

  return (
    <div className="max-w-2xl space-y-5">
      <section className="card space-y-4">
        <h3 className="font-bold">From your Gmail</h3>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            void checkGmail(connected ? undefined : () => connectGmail())
          }}
        >
          <label className="block text-sm font-medium">
            Your bank’s name or email address (use commas for more than one)
            <input className="field" required maxLength={200} value={banks} onChange={(e) => setBanks(e.target.value)} />
          </label>
          {accounts.length > 0 && (
            <ul aria-label="Connected Gmail accounts" className="divide-y divide-line">
              {accounts.map(({ email, live }) => (
                <li key={email} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 basis-48 break-words">
                    {email}
                    {!live && <span className="block text-sm text-soft">Sign-in expired</span>}
                  </span>
                  {!live && (
                    <button
                      type="button"
                      className="btn text-sm"
                      aria-label={`Sign in again to ${email}`}
                      disabled={busy}
                      onClick={(e) => {
                        if (e.currentTarget.form?.reportValidity()) void checkGmail(() => connectGmail(email))
                      }}
                    >
                      Sign in again
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn text-sm"
                    aria-label={`Disconnect ${email}`}
                    disabled={busy}
                    onClick={() =>
                      void work('Disconnecting…', async () => {
                        await disconnectGmail(email)
                        setStatus(`${email} disconnected.`)
                      })
                    }
                  >
                    Disconnect
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-3">
            <button className="btn-main" disabled={busy}>
              {connected ? 'Check my Gmail' : 'Continue with Google'}
            </button>
            {accounts.length > 0 && (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={(e) => {
                  if (e.currentTarget.form?.reportValidity()) void checkGmail(() => connectGmail())
                }}
              >
                Add another Gmail
              </button>
            )}
          </div>
          <p className="text-sm text-soft">
            You sign in on Google’s page. The app can read mail but not send, change or delete it, and it only looks for
            emails from the banks you name, and statement files that name them.
          </p>
        </form>
      </section>

      <section className="card space-y-4">
        <h3 className="font-bold">From a file</h3>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Open the app or website of any bank you save with.</li>
          <li>Download your account statement as a PDF, Excel or CSV file.</li>
          <li>Choose that file here.</li>
        </ol>
        <p className="text-sm text-soft">In Slice: Accounts, then Passbook, then Download Statement.</p>
        <label className="block text-sm font-medium">
          Statement file (PDF, Excel or CSV)
          <input
            className="field"
            type="file"
            accept=".pdf,.csv,.xlsx,.xls,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={busy}
            onChange={(e) => {
              const next = e.target.files?.[0]
              e.target.value = ''
              if (next) void openFile(next)
            }}
          />
        </label>
        <p className="text-sm text-soft">
          The file is read on this device and is not uploaded or kept. Never enter a bank login, OTP or UPI PIN here.
        </p>
      </section>

      <div ref={results} className="scroll-mt-4 space-y-3">
        <p role="status" className="font-medium break-words empty:hidden">
          {status}
        </p>
        {checkedEmails.length > 0 && (
          <details className="card" open={!parsed}>
            <summary className="cursor-pointer font-medium">Emails checked ({checkedEmails.length})</summary>
            <ul className="mt-2 divide-y divide-line">
              {checkedEmails.map((e) => (
                <li key={e.id} className="py-3 text-sm break-words">
                  <span className="font-medium">{e.subject || 'No subject'}</span>{' '}
                  <span className="text-soft">{formatDay(e.day)}</span>
                  {accounts.length > 1 && <span className="block text-soft">{e.account}</span>}
                  <span className="block">{e.result}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {locked.length > 0 && (
        <form
          className="card flex items-end gap-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            void work(status, () => read(locked, password))
          }}
        >
          <label className="min-w-0 flex-1 text-sm font-medium break-words">
            Password for {locked.length === 1 ? locked[0]!.name : `${locked.length} locked files`}
            <input
              className="field"
              type="password"
              autoComplete="off"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="btn-main" disabled={busy}>
            Open
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-alert p-3 text-on-alert">
          {error}
        </p>
      )}

      {parsed && (
        <section className="card">
          <h3 className="font-bold">Which of these were savings?</h3>
          <p className="mt-1 mb-3 text-sm text-soft">
            Read {parsed.transactions.length} {parsed.transactions.length === 1 ? 'payment' : 'payments'}. Ordinary
            spending can match a number too, so tick only the money you saved.
            {parsed.unreadable > 0 && ` ${parsed.unreadable} rows could not be read, so check those yourself.`}
          </p>
          {ready.length === 0 ? (
            <p>None of these is a whole amount from ₹1 to ₹365 for a number you still need.</p>
          ) : (
            <>
              <ul className="divide-y divide-line">
                {ready.map((m) => (
                  <li key={m.transaction.key} className="flex items-center gap-3 py-2">
                    <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        className="size-5 shrink-0 accent-brand"
                        checked={picked.has(m.transaction.key)}
                        onChange={() => toggle(m)}
                      />
                      <Payment match={m} />
                    </label>
                    <button className="btn shrink-0 text-sm" onClick={() => void ignore(m.transaction.key, true)}>
                      Not savings
                    </button>
                  </li>
                ))}
              </ul>
              <button className="btn-main mt-4 w-full" disabled={busy || !chosen.length} onClick={() => void add()}>
                {chosen.length
                  ? `Add ${chosen.length} ${chosen.length === 1 ? 'deposit' : 'deposits'}, ${rupees(total)}`
                  : 'Tick the payments to add'}
              </button>
            </>
          )}
          {others.length > 0 && (
            <details className="mt-5">
              <summary className="cursor-pointer font-medium">Not being added ({others.length})</summary>
              <ul className="divide-y divide-line">
                {others.map((m) => (
                  <li key={m.transaction.key} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <Payment match={m} />
                      <p className="text-sm font-medium">{WHY[m.state as Exclude<MatchState, 'ready'>]}</p>
                    </div>
                    {m.state === 'ignored' && (
                      <button className="btn shrink-0 text-sm" onClick={() => void ignore(m.transaction.key, false)}>
                        Bring back
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  )
}
