import { type Challenge, parseChallenge } from '../domain/challenge'

/** The app only talks to this interface, so a hosted database can replace the browser store. */
export interface ChallengeRepository {
  /** Null when nothing is saved yet. Throws if saved data cannot be trusted. */
  load(): Promise<Challenge | null>
  save(challenge: Challenge): Promise<void>
  clear(): Promise<void>
  /** Calls back when another tab changes the data. */
  subscribe(onChange: () => void): () => void
}

export const STORAGE_KEY = '365-savings-tracker'
const VERSION = 1

export const serialise = (challenge: Challenge) => JSON.stringify({ version: VERSION, challenge }, null, 2)

export function deserialise(text: string): Challenge {
  let data: { version?: unknown; challenge?: unknown } | null
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This is not valid tracker data: the file is not JSON.')
  }
  if (data?.version !== VERSION) throw new Error('This data is from an unsupported version of the tracker.')
  return parseChallenge(data.challenge)
}

export const browserRepository: ChallengeRepository = {
  async load() {
    const text = localStorage.getItem(STORAGE_KEY)
    return text === null ? null : deserialise(text)
  },
  async save(challenge) {
    localStorage.setItem(STORAGE_KEY, serialise(challenge))
  },
  async clear() {
    localStorage.removeItem(STORAGE_KEY)
  },
  subscribe(onChange) {
    const listener = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) onChange()
    }
    window.addEventListener('storage', listener)
    return () => window.removeEventListener('storage', listener)
  },
}
