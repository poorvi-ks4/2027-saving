import { useCallback, useEffect, useRef, useState } from 'react'
import { type Challenge, createChallenge } from './domain/challenge'
import type { ChallengeRepository } from './storage/repository'

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')

/** Runs a change. Resolves to an error message, or null when it was saved. */
export type Run = (change: (c: Challenge) => Challenge) => Promise<string | null>

export function useChallenge(repository: ChallengeRepository) {
  const [challenge, setChallenge] = useState<Challenge | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const reload = useCallback(async () => {
    try {
      setChallenge((await repository.load()) ?? createChallenge())
      setLoadError(null)
    } catch (e) {
      setLoadError(messageOf(e))
    }
  }, [repository])

  useEffect(() => {
    void reload()
    return repository.subscribe(() => void reload())
  }, [reload, repository])

  // Changes run one at a time against the latest saved copy, so another tab's work is not overwritten.
  const run: Run = useCallback(
    (change) => {
      const result = queue.current.then(async () => {
        try {
          const next = change((await repository.load()) ?? createChallenge())
          await repository.save(next)
          setChallenge(next)
          return null
        } catch (e) {
          return messageOf(e)
        }
      })
      queue.current = result
      return result
    },
    [repository],
  )

  /** Replaces everything, without reading what is there. Null starts afresh. */
  const replace = useCallback(
    async (next: Challenge | null) => {
      try {
        if (next) await repository.save(next)
        else await repository.clear()
        await reload()
        return null
      } catch (e) {
        return messageOf(e)
      }
    },
    [reload, repository],
  )

  return { challenge, loadError, run, replace }
}
