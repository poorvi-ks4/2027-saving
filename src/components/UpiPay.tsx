import qrcode from 'qrcode-generator'
import { useMemo, useState } from 'react'
import type { Challenge } from '../domain/challenge'
import { rupees } from '../domain/format'
import { upiLink } from '../domain/upi'

const onPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    const count = qr.getModuleCount()
    let path = ''
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`
    return { size: count + 8, path } // Four clear squares on each side, which scanners need.
  }, [text])
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="mx-auto w-56 max-w-full rounded-lg">
      <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
      <path fill="#000" d={path} />
    </svg>
  )
}

interface Props {
  challenge: Challenge
  value: number
  onPay: () => void
  /** Closes the dialog when the user goes to Settings. */
  onLeave: () => void
}

/** Opens the user's UPI app with the payment filled in. It cannot tell whether the payment went through. */
export function UpiPay({ challenge, value, onPay, onLeave }: Props) {
  const [copied, setCopied] = useState('')
  const { payee } = challenge

  if (!payee)
    return (
      <p>
        Deposit {rupees(value)} into your savings account. To pay from here,{' '}
        <a className="font-medium text-brand underline" href="#settings" onClick={onLeave}>
          add your savings UPI ID
        </a>
        .
      </p>
    )

  const link = upiLink(challenge, value)
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(`${what} copied.`)
    } catch {
      setCopied(`Could not copy. The ${what} is ${text}.`)
    }
  }

  return (
    <section aria-label="Pay with UPI" className="space-y-3 rounded-xl border border-line p-4">
      {onPhone ? (
        <a className="btn-main flex w-full items-center justify-center" href={link} onClick={onPay}>
          Pay {rupees(value)}
        </a>
      ) : (
        <>
          <p className="font-medium">Scan with your phone’s UPI app to pay {rupees(value)}</p>
          <QrCode text={link} label={`UPI QR code to pay ${rupees(value)}`} />
        </>
      )}
      <p className="text-sm break-words text-soft">
        To {payee.name} ({payee.upiId}). Check the name in your UPI app, then enter your PIN there, never here.
      </p>
      <p className="text-sm text-soft">If your UPI app blocks the payment, copy these and pay from the app itself:</p>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="btn" onClick={() => void copy(payee.upiId, 'UPI ID')}>
          Copy UPI ID
        </button>
        <button type="button" className="btn" onClick={() => void copy(String(value), 'amount')}>
          Copy amount
        </button>
      </div>
      <p role="status" className="text-sm break-words">{copied}</p>
    </section>
  )
}
