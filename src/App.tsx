import { useEffect, useState } from 'react'
import { Board } from './components/Board'
import { Calendar } from './components/Calendar'
import { Dashboard, Summary } from './components/Dashboard'
import { History } from './components/History'
import { Import } from './components/Import'
import { Landing } from './components/Landing'
import { NumberDialog } from './components/NumberDialog'
import { Settings } from './components/Settings'
import { useConfirm } from './components/useConfirm'
import { download } from './download'
import { browserRepository, STORAGE_KEY } from './storage/repository'
import { useChallenge } from './useChallenge'
import { useUpdate } from './useUpdate'

const TABS = {
  dashboard: 'Dashboard',
  numbers: 'Numbers',
  calendar: 'Calendar',
  import: 'Import',
  history: 'History',
  settings: 'Settings',
}
type Tab = keyof typeof TABS
const HEADINGS: Record<Exclude<Tab, 'dashboard'>, string> = {
  numbers: 'Choose any unused number',
  calendar: 'Savings calendar',
  import: 'Add from your bank',
  history: 'Deposit history',
  settings: 'Settings',
}

/** The plain address opens the landing page. The installed app starts at #dashboard (see the manifest). */
function readTab(): Tab | 'welcome' {
  const hash = location.hash.slice(1)
  return Object.hasOwn(TABS, hash) ? (hash as Tab) : 'welcome'
}

export function App() {
  const { challenge, loadError, run, replace } = useChallenge(browserRepository)
  const [tab, setTab] = useState(readTab)
  const [open, setOpen] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [ask, question] = useConfirm()
  const updateReady = useUpdate()

  useEffect(() => {
    const onHash = () => {
      setTab(readTab())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 5000)
    return () => clearTimeout(timer)
  }, [message])

  if (loadError)
    return (
      <main className="mx-auto max-w-xl p-6">
        <h1 className="text-2xl font-bold">Your saved data could not be read</h1>
        <p className="my-4">{loadError} Nothing has been changed. Download a copy before you start again.</p>
        <div className="flex flex-wrap gap-3">
          <button
            className="btn-main"
            onClick={() => download('365-savings-damaged.json', localStorage.getItem(STORAGE_KEY) ?? '', 'application/json')}
          >
            Download saved data
          </button>
          <button
            className="btn"
            onClick={async () => {
              if (await ask('Delete the unreadable data and start a new challenge?', 'Start again')) await replace(null)
            }}
          >
            Start again
          </button>
        </div>
        {question}
      </main>
    )

  if (!challenge) return <p className="p-6">Loading…</p>

  if (tab === 'welcome') return <Landing challenge={challenge} />

  return (
    <div className="pb-24">
      {updateReady && (
        <div role="status" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-marigold px-4 py-2 text-pine">
          <p className="font-medium">A new version is ready.</p>
          <button className="min-h-11 font-bold underline underline-offset-4" onClick={() => location.reload()}>
            Update now
          </button>
        </div>
      )}
      <div className="bg-pine text-white">
        <div className="mx-auto max-w-5xl px-4 pb-7 sm:px-6 sm:pb-9">
          <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4">
            <h1 className="min-w-0 text-lg font-bold break-words">
              <a href="#welcome" title="Back to the landing page" className="on-pine inline-flex min-h-11 items-center">
                {challenge.name}
              </a>
            </h1>
            <nav aria-label="Main" className="grid w-full grid-cols-4 gap-1 md:flex md:w-auto">
              {[['welcome', 'Home'], ...Object.entries(TABS)].map(([id, label]) => (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={tab === id ? 'page' : undefined}
                  className="on-pine flex min-h-11 items-center justify-center rounded-lg px-1 text-sm font-medium text-white/85 hover:text-white aria-[current]:bg-white/15 aria-[current]:text-marigold md:px-3"
                >
                  {label}
                </a>
              ))}
            </nav>
          </header>
          {tab === 'dashboard' ? (
            <Summary challenge={challenge} />
          ) : (
            <h2 className="mt-4 text-3xl font-bold tracking-tight text-balance sm:text-4xl">{HEADINGS[tab]}</h2>
          )}
        </div>
      </div>

      <main className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
        {tab === 'dashboard' && <Dashboard challenge={challenge} onOpen={setOpen} />}
        {tab === 'numbers' && <Board challenge={challenge} onOpen={setOpen} />}
        {tab === 'calendar' && <Calendar challenge={challenge} onOpen={setOpen} />}
        {tab === 'import' && <Import challenge={challenge} run={run} onDone={setMessage} />}
        {tab === 'history' && <History challenge={challenge} onOpen={setOpen} />}
        {tab === 'settings' && <Settings challenge={challenge} run={run} replace={replace} onDone={setMessage} />}
      </main>

      <footer className="mx-auto mt-10 max-w-5xl px-4 text-sm text-soft sm:px-6">
        This tracker is not a bank. Its totals are your own records, not your bank balance.{' '}
        <a href="#welcome" className="underline">
          How the challenge works
        </a>
      </footer>

      {open !== null && (
        <NumberDialog
          key={open}
          challenge={challenge}
          value={open}
          run={run}
          onClose={() => setOpen(null)}
          onDone={setMessage}
        />
      )}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-5 z-10 flex justify-center">
        {message && <p className="rounded-lg border border-white/30 bg-pine px-4 py-3 font-medium text-white shadow-lg">{message}</p>}
      </div>
    </div>
  )
}
