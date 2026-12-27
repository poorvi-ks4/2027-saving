import { type ReactNode, useEffect, useRef, useState } from 'react'

interface Question {
  message: string
  /** The words on the button that goes ahead. */
  action: string
  answer: (yes: boolean) => void
}

function ConfirmDialog({ message, action, answer }: Question) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby="confirm-message"
      // Escape closes the dialog, which counts as no.
      onClose={() => answer(false)}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-card p-5 text-ink backdrop:bg-black/50 sm:p-6"
    >
      <p id="confirm-message" className="text-lg font-medium text-pretty break-words">
        {message}
      </p>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <button className="btn" onClick={() => answer(false)}>
          Cancel
        </button>
        <button className="btn-main" onClick={() => answer(true)}>
          {action}
        </button>
      </div>
    </dialog>
  )
}

/**
 * Asks a yes or no question inside the app. Render the returned element next to any other dialog, not
 * inside it: React passes the close event up to parents, which would close that dialog too.
 */
export function useConfirm(): [(message: string, action: string) => Promise<boolean>, ReactNode] {
  const [question, setQuestion] = useState<Question | null>(null)
  const ask = (message: string, action: string) =>
    new Promise<boolean>((resolve) =>
      setQuestion({
        message,
        action,
        answer: (yes) => {
          setQuestion(null)
          resolve(yes)
        },
      }),
    )
  return [ask, question && <ConfirmDialog {...question} />]
}
