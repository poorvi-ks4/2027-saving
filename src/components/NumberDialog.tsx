import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
  type Challenge,
  editDeposit,
  getNumber,
  recordDeposit,
  releaseNumber,
  selectNumber,
  undoDeposit,
} from '../domain/challenge'
import { formatDepositDate, NUMBER_STATUS, rupees, toInputDateTime } from '../domain/format'
import type { Run } from '../useChallenge'
import { UpiPay } from './UpiPay'
import { useConfirm } from './useConfirm'

interface Props {
  challenge: Challenge
  value: number
  run: Run
  onClose: () => void
  onDone: (message: string) => void
}

export function NumberDialog({ challenge, value, run, onClose, onDone }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const n = getNumber(challenge, value)
  const deposit = challenge.deposits.find((d) => d.id === n.depositId)

  const [number, setNumber] = useState(String(value))
  const [date, setDate] = useState(() => toInputDateTime(deposit ? new Date(deposit.transactionDate) : new Date()))
  const [reference, setReference] = useState(deposit?.reference ?? '')
  const [note, setNote] = useState(n.note)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ask, question] = useConfirm()

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  async function act(change: (c: Challenge) => Challenge, message?: string) {
    setBusy(true)
    const problem = await run(change)
    setBusy(false)
    setError(problem)
    if (!problem && message) {
      onDone(message)
      onClose()
    }
  }

  function details() {
    // An untouched date keeps its seconds, so it is not logged as an edit.
    const untouched = deposit && date === toInputDateTime(new Date(deposit.transactionDate))
    return { transactionDate: untouched ? deposit.transactionDate : date, reference, note }
  }

  function confirmDeposit(e: FormEvent) {
    e.preventDefault()
    void act((c) => recordDeposit(c, value, 'successful', details()), `${rupees(value)} saved. Nicely done.`)
  }

  function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (deposit) void act((c) => editDeposit(c, deposit.id, Number(number), details()), 'Changes saved.')
  }

  async function undo(reason: 'reversed' | 'voided') {
    if (!deposit) return
    const [text, action, done] =
      reason === 'reversed'
        ? [`Mark the ${rupees(value)} deposit as reversed by the bank? It will stop counting.`, 'Mark as reversed', 'Marked as reversed.']
        : [`Remove the ${rupees(value)} deposit as a mistake? The history will keep a record.`, 'Remove deposit', `Removed. Number ${value} is available again.`]
    if (await ask(text, action)) await act((c) => undoDeposit(c, deposit.id, reason), done)
  }

  // A message about the old entry no longer applies once something is changed.
  const clearError = () => setError(null)

  const noteField = (
    <label className="block text-sm font-medium">
      Note (optional)
      <input className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
    </label>
  )
  const depositFields = (
    <>
        <label className="block text-sm font-medium">
          Deposit date and time
          <input className="field" type="datetime-local" required value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          Transaction reference (optional)
          <input className="field" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
        </label>
        {noteField}
      </>
    )

    return (
      <>
      <dialog
        ref={ref}
        onClose={onClose}
        aria-labelledby="number-title"
        className="m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-card p-5 text-ink backdrop:bg-black/50 sm:p-6"
      >
        <div className="-mx-5 -mt-5 mb-5 flex items-start justify-between gap-4 bg-pine p-5 text-white sm:-mx-6 sm:-mt-6 sm:p-6">
          <div>
            <p className="text-sm text-white/85">
              Number {value}: {NUMBER_STATUS[n.status].label.toLowerCase()}
            </p>
            <h2 id="number-title" className="text-5xl font-bold text-marigold tabular-nums">
              {rupees(value)}
            </h2>
          </div>
          <button className="btn-pine on-pine" onClick={() => ref.current?.close()}>
            Close
          </button>
        </div>

        {error && (
          <p role="alert" className="mb-4 rounded-lg bg-alert p-3 text-on-alert">
            {error}
          </p>
        )}

        {n.status === 'available' && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void act((c) => selectNumber(c, value, note))
            }}
          >
            <p>Choosing this number sets it aside. It counts once you confirm the deposit.</p>
            {noteField}
            <button className="btn-main w-full" disabled={busy}>
              Choose {rupees(value)}
            </button>
          </form>
        )}

        {n.status === 'awaiting_deposit' && (
          <form className="space-y-4" onSubmit={confirmDeposit} onChange={clearError}>
            <UpiPay challenge={challenge} value={value} onPay={() => setDate(toInputDateTime(new Date()))} onLeave={onClose} />
            <p>This app cannot see whether a payment went through. Confirm it here once it has.</p>
            {depositFields}
            <button className="btn-main w-full" disabled={busy}>
              Confirm deposit
            </button>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() =>
                  void act((c) => recordDeposit(c, value, 'failed', details()), 'Failed deposit recorded. Nothing was added.')
                }
              >
                Deposit failed
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void act((c) => releaseNumber(c, value), `Number ${value} is available again.`)}
              >
                Cancel choice
              </button>
            </div>
          </form>
        )}

        {n.status === 'needs_attention' && (
          <div className="space-y-4">
            <p>This deposit was reversed, so it no longer counts. Deposit again, or put the number back.</p>
            <button className="btn-main w-full" disabled={busy} onClick={() => void act((c) => selectNumber(c, value))}>
              Try this deposit again
            </button>
            <button
              className="btn w-full"
              disabled={busy}
              onClick={() => void act((c) => releaseNumber(c, value), `Number ${value} is available again.`)}
            >
              Make it available
            </button>
          </div>
        )}

        {n.status === 'completed' && deposit && !editing && (
          <div className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 break-words">
              <dt className="text-soft">Deposited</dt>
              <dd>{formatDepositDate(deposit)}</dd>
              <dt className="text-soft">Reference</dt>
              <dd className="min-w-0">{deposit.reference || 'None'}</dd>
              <dt className="text-soft">Note</dt>
              <dd className="min-w-0">{deposit.note || 'None'}</dd>
            </dl>
            <button className="btn w-full" onClick={() => setEditing(true)}>
              Edit details
            </button>
            <button
              className="btn w-full"
              disabled={busy}
              onClick={() => void undo('reversed')}
            >
              The bank reversed it
            </button>
            <button
              className="btn w-full"
              disabled={busy}
              onClick={() => void undo('voided')}
            >
              I recorded this by mistake
            </button>
          </div>
        )}

        {n.status === 'completed' && deposit && editing && (
          <form className="space-y-4" onSubmit={saveEdit} onChange={clearError}>
            <label className="block text-sm font-medium">
              Number (also sets the amount)
              <input
                className="field"
                type="number"
                min={1}
                max={365}
                required
                value={number}
                onChange={(e) => setNumber(e.target.value)}
              />
            </label>
            {depositFields}
            <button className="btn-main w-full" disabled={busy}>
              Save changes
            </button>
          </form>
        )}
      </dialog>
      {question}
    </>
  )
}
