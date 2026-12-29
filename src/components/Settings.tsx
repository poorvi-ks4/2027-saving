import { type ChangeEvent, type FormEvent, useState } from 'react'
import { type Challenge, getProgress, renameChallenge } from '../domain/challenge'
import { rupees } from '../domain/format'
import { setPayee, setSaveTo } from '../domain/upi'
import { download } from '../download'
import { deserialise, serialise } from '../storage/repository'
import type { Run } from '../useChallenge'
import { useConfirm } from './useConfirm'

interface Props {
  challenge: Challenge
  run: Run
  replace: (next: Challenge | null) => Promise<string | null>
  onDone: (message: string) => void
}

export function Settings({ challenge, run, replace, onDone }: Props) {
  const [name, setName] = useState(challenge.name)
  const [startDate, setStartDate] = useState(challenge.startDate)
  const [upiId, setUpiId] = useState(challenge.payee?.upiId ?? '')
  const [mobile, setMobile] = useState(challenge.payee?.mobile ?? '')
  const [payeeName, setPayeeName] = useState(challenge.payee?.name ?? '')
  const [error, setError] = useState<string | null>(null)
  const [ask, question] = useConfirm()

  async function finish(work: Promise<string | null>, message: string) {
    const problem = await work
    setError(problem)
    if (!problem) onDone(message)
    return !problem
  }

  function save(e: FormEvent) {
    e.preventDefault()
    void finish(run((c) => renameChallenge(c, name, startDate)), 'Challenge details saved.')
  }

  function savePayee(e: FormEvent) {
    e.preventDefault()
    void finish(run((c) => setPayee(c, { upiId, name: payeeName, mobile })), 'Savings UPI ID saved.')
  }

  async function removePayee() {
    if (await finish(run((c) => setPayee(c, null)), 'Savings UPI ID removed.')) {
      setUpiId('')
      setMobile('')
      setPayeeName('')
    }
  }

  async function restore(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    try {
      const next = deserialise(await file.text())
      const p = getProgress(next)
      const summary = `“${next.name}” has ${p.completedCount} completed numbers and ${rupees(p.savedRupees)} saved.`
      if (await ask(`${summary} Replace everything in this browser with it?`, 'Replace')) {
        if (await finish(replace(next), 'Backup restored.')) {
          setName(next.name)
          setStartDate(next.startDate)
          setUpiId(next.payee?.upiId ?? '')
          setMobile(next.payee?.mobile ?? '')
          setPayeeName(next.payee?.name ?? '')
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That file could not be read.')
    } finally {
      input.value = ''
    }
  }

  async function erase() {
    if (!(await ask('Delete all savings records from this browser? Only a backup file can bring them back.', 'Delete all'))) return
    if (await finish(replace(null), 'All data deleted.')) location.hash = 'dashboard'
  }

  return (
    <div className="max-w-xl space-y-5">
      {error && (
        <p role="alert" className="rounded-lg bg-alert p-3 text-on-alert">
          {error}
        </p>
      )}
      <form className="card space-y-4" onSubmit={save} onChange={() => setError(null)}>
        <label className="block text-sm font-medium">
          Challenge name
          <input className="field" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          Start date (optional)
          <input className="field" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <button className="btn-main">Save details</button>
      </form>

      <section className="card space-y-4">
        <h3 className="font-bold">Where you save</h3>
        <label className="block text-sm font-medium">
          Put the money in
          <select
            className="field"
            value={challenge.saveTo ?? 'atom'}
            onChange={(e) => {
              const place = e.target.value === 'upi' ? 'upi' : 'atom'
              void finish(run((c) => setSaveTo(c, place)), 'Savings place saved.')
            }}
          >
            <option value="atom">A Slice atom</option>
            <option value="upi">A separate bank account, by UPI</option>
          </select>
        </label>
        {challenge.saveTo !== 'upi' && (
          <p className="text-sm text-soft">
            An atom shares your Slice account’s UPI ID, so it cannot be paid directly. Move the money inside the Slice app.
          </p>
        )}
      </section>

      {challenge.saveTo === 'upi' && (
      <form className="card space-y-4" onSubmit={savePayee} onChange={() => setError(null)}>
        <h3 className="font-bold">Pay with UPI</h3>
        <p>
          Add the UPI ID of your savings account. Choosing a number then gives you a QR code and the
          details to pay from your UPI app, where you approve it with your PIN. Use a different account from the one you pay from.
        </p>
        <label className="block text-sm font-medium">
          Savings UPI ID
          <input
            className="field"
            required
            maxLength={320}
            placeholder="name@bank"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
          />
        </label>
        <label className="block text-sm font-medium">
          Account holder’s name
          <input className="field" required maxLength={80} value={payeeName} onChange={(e) => setPayeeName(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          Mobile number for the savings account (optional)
          <input className="field" type="tel" maxLength={20} value={mobile} onChange={(e) => setMobile(e.target.value)} />
        </label>
        <p className="text-sm text-soft">
          Money sent to a mobile number goes to that number’s default UPI account. Add it only if that is your savings
          account.
        </p>
        <div className="flex flex-wrap gap-3">
          <button className="btn-main">Save UPI ID</button>
          {challenge.payee && (
            <button type="button" className="btn" onClick={() => void removePayee()}>
              Remove
            </button>
          )}
        </div>
        <p className="text-sm text-soft">It is kept in this browser and in your backup files.</p>
      </form>
      )}

      <section className="card space-y-4">
        <h3 className="font-bold">Backup</h3>
        <p>
          Your records are kept only in this browser on this device. Clearing browser data deletes them, so download a
          backup now and then.
        </p>
        <button
          className="btn-main"
          onClick={() => download('365-savings-backup.json', serialise(challenge), 'application/json')}
        >
          Download backup
        </button>
        <label className="block text-sm font-medium">
          Restore from a backup file
          <input className="field" type="file" accept="application/json,.json" onChange={(e) => void restore(e)} />
        </label>
      </section>

      <section className="card space-y-4">
        <h3 className="font-bold">Bank accounts</h3>
        <p>
          This app has no direct connection to any bank. You can{' '}
          <a className="font-medium text-brand underline" href="#import">
            add deposits from any bank’s statement
          </a>{' '}
          or confirm each one yourself.
        </p>
        <p>
          Signing in with Google is optional. It lets the app read the Gmail accounts you connect to find bank emails,
          until you tap Disconnect on the Import page.
        </p>
      </section>

      <section className="card space-y-4">
        <h3 className="font-bold">Delete data</h3>
        <button className="btn" onClick={() => void erase()}>
          Delete all data
        </button>
      </section>
      {question}
    </div>
  )
}
