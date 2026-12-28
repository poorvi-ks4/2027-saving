import { useEffect, useState } from 'react'
import { type Challenge, ENTRY_COUNT, getProgress, TARGET_RUPEES } from '../domain/challenge'
import { rupees } from '../domain/format'
import { connectGmail, isConnected, loadGoogle } from '../integrations/gmail'

const SAMPLE = [7, 159, 42, 300, 88, 214, 25, 131, 365, 60, 273, 11, 196, 320, 99, 5, 248, 77, 180, 341]

const STEPS = [
  ['Pick a number', 'Choose any number from 1 to 365 that you have not used yet.'],
  ['Save that amount', 'Pick 159 and put ₹159 into any savings account you like.'],
  ['Mark it done', 'Confirm the deposit. The number fills in and your total goes up.'],
] as const

const DETAILS = [
  ['Short on money this week?', 'Pick a small number, or skip a few days. There is no order to follow and nothing to catch up on.'],
  ['Which bank can I use?', 'Any bank. Download your statement as a PDF, Excel or CSV file and add it here. You choose which payments were savings, and none is counted twice.'],
  ['Made a mistake?', 'Edit or undo any deposit. The history keeps a record of every change.'],
  ['Who can see it?', 'There is no account to create, and your records stay in this browser. Google sign-in is optional. It lets the app read your Gmail, but not change it, to find bank emails. They are read on your device.'],
] as const

export function Landing({ challenge }: { challenge: Challenge }) {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set([159, 25, 300]))
  const total = [...picked].reduce((sum, n) => sum + n, 0)
  const saved = getProgress(challenge).savedRupees
  const started = challenge.numbers.some((n) => n.status !== 'available')
  const start = started ? { href: '#dashboard', label: 'Open my tracker' } : { href: '#numbers', label: 'Pick my first number' }

  const [problem, setProblem] = useState('')
  useEffect(() => {
    loadGoogle().catch(() => {}) // The button explains if this failed.
  }, [])

  async function signIn() {
    try {
      if (!isConnected()) await connectGmail()
      location.hash = 'import'
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Google sign-in did not work.')
    }
  }

  function toggle(n: number) {
    const next = new Set(picked)
    if (!next.delete(n)) next.add(n)
    setPicked(next)
  }

  return (
    <div>
      <div className="bg-pine text-white">
        <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <p className="font-bold">365 Savings Tracker</p>
          <a href="#dashboard" className="on-pine flex min-h-11 items-center font-medium underline underline-offset-4">
            Open tracker
          </a>
        </header>

        <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 pt-8 pb-14 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:pt-14 lg:pb-24">
          <div>
            <h1 className="text-4xl leading-[1.08] font-bold tracking-tight text-balance sm:text-5xl lg:text-6xl">
              Save {rupees(TARGET_RUPEES)}, one number at a time
            </h1>
            <p className="mt-5 max-w-lg text-lg text-pretty text-white/85">
              Use each number from 1 to {ENTRY_COUNT} once, and save that many rupees. You decide which number comes
              next.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
            <a
              href={start.href}
              className="on-pine inline-flex min-h-13 items-center rounded-lg bg-marigold px-6 text-lg font-semibold text-pine hover:brightness-105"
            >
              {start.label}
            </a>
              <button
                onClick={() => void signIn()}
                className="on-pine min-h-13 rounded-lg border border-white/50 px-6 text-lg font-semibold hover:border-white"
              >
                {isConnected() ? 'Check my Gmail' : 'Continue with Google'}
              </button>
            </div>
            <p className="mt-3 max-w-lg text-sm text-white/85">
              {isConnected()
                ? 'You are signed in with Google. Check for new payments any time.'
                : 'Google sign-in lets the app find your bank’s emails and suggest which numbers you have paid.'}
            </p>
            {problem && (
              <p role="alert" className="mt-3 max-w-lg rounded-lg bg-white p-3 text-pine">
                {problem}
              </p>
            )}
            {saved > 0 && <p className="mt-3 text-white/85">You have saved {rupees(saved)} so far.</p>}
          </div>

          <section aria-labelledby="try-it">
            <div className="mb-4 flex items-end justify-between gap-4">
              <h2 id="try-it" className="font-medium text-white/85">
                Try it: tap a few numbers
              </h2>
              <p aria-live="polite" className="text-4xl leading-none font-bold text-marigold tabular-nums">
                {rupees(total)}
              </p>
            </div>
            <ul className="grid grid-cols-5 gap-2">
              {SAMPLE.map((n) => (
                <li key={n}>
                  <button
                    aria-pressed={picked.has(n)}
                    onClick={() => toggle(n)}
                    className="on-pine h-14 w-full rounded-lg border border-white/30 text-lg font-semibold tabular-nums transition-colors hover:border-white aria-pressed:border-marigold aria-pressed:bg-marigold aria-pressed:text-pine sm:h-16 sm:text-xl"
                  >
                    {n}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-white/85">This is only a demo. Nothing here is saved.</p>
          </section>
        </div>
      </div>

      <main className="mx-auto max-w-6xl px-5 sm:px-8">
        <section className="py-14 lg:py-20">
          <h2 className="text-3xl font-bold tracking-tight">How it works</h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="border-t-2 border-brand pt-4">
                <h3 className="text-xl font-bold">
                  {i + 1}. {title}
                </h3>
                <p className="mt-2 text-pretty text-soft">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid gap-8 border-t border-line py-14 lg:grid-cols-[1fr_2fr] lg:gap-16 lg:py-20">
          <h2 className="text-3xl font-bold tracking-tight text-balance">Made for months that don’t go to plan</h2>
          <dl className="grid gap-8 sm:grid-cols-2">
            {DETAILS.map(([title, text]) => (
              <div key={title}>
                <dt className="text-lg font-bold">{title}</dt>
                <dd className="mt-1 text-pretty text-soft">{text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="flex flex-col items-start justify-between gap-6 border-t border-line py-14 md:flex-row md:items-center">
          <p className="max-w-xl text-2xl font-bold tracking-tight text-balance">
            The smallest deposit is ₹1. The largest is ₹{ENTRY_COUNT}. Start with whichever suits today.
          </p>
          <a href={start.href} className="btn-main inline-flex min-h-13 shrink-0 items-center px-6 text-lg">
            {start.label}
          </a>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl border-t border-line px-5 py-6 text-sm text-soft sm:px-8">
        A personal tracker, not a bank, and not affiliated with one. Totals are your own records.
      </footer>
    </div>
  )
}
