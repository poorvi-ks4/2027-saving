import qrcode from 'qrcode-generator'
import { useMemo, useState } from 'react'
import type { Challenge } from '../domain/challenge'
import { rupees } from '../domain/format'
import { upiLink } from '../domain/upi'

const onPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

const isApple = /iPhone|iPad|iPod/i.test(navigator.userAgent)
const MARGIN = 4 // Clear squares on each side, which scanners need.

function makeQr(text: string) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const count = qr.getModuleCount()
  const dark: [number, number][] = []
  for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (qr.isDark(y, x)) dark.push([x + MARGIN, y + MARGIN])
  return { size: count + MARGIN * 2, dark }
}

function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const { size, dark } = makeQr(text)
    return { size, path: dark.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('') }
  }, [text])
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="mx-auto w-56 max-w-full rounded-lg">
      <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
      <path fill="#000" d={path} />
    </svg>
  )
}

/** Android saves the picture. An iPhone would put it in Files, so its share sheet is used, which offers Save Image. */
async function saveQr(text: string, filename: string): Promise<string> {
  const { size, dark } = makeQr(text)
  const scale = 16
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * scale
  const draw = canvas.getContext('2d')
  if (!draw) throw new Error('No canvas')
  draw.fillStyle = '#fff'
  draw.fillRect(0, 0, canvas.width, canvas.height)
  draw.fillStyle = '#000'
  for (const [x, y] of dark) draw.fillRect(x * scale, y * scale, scale, scale)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
  if (!blob) throw new Error('No image')
  const file = new File([blob], filename, { type: 'image/png' })
  if (isApple && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] })
    return ''
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'QR image saved.'
}

interface Props {
  challenge: Challenge
  value: number
  onPay: () => void
  /** Closes the dialog when the user goes to Settings. */
  onLeave: () => void
}

/** Ways to pay from the user's own UPI app. Many apps refuse links to personal UPI IDs, so the link comes last. It cannot tell whether the payment went through. */
export function UpiPay({ challenge, value, onPay, onLeave }: Props) {
  const [copied, setCopied] = useState('')
  const { payee } = challenge

  if (challenge.saveTo !== 'upi')
    return (
      <section aria-label="Move the money" className="space-y-3 rounded-xl border border-line p-4">
        <p className="font-medium">Move {rupees(value)} into your atom in Slice</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Open the Slice app and go to your atom.</li>
          <li>Add {rupees(value)} from your main balance.</li>
          <li>Come back here and tap Confirm deposit.</li>
        </ol>
        <p className="text-sm text-soft">
          Saving somewhere else?{' '}
          <a className="font-medium text-brand underline" href="#settings" onClick={onLeave}>
            Change it in Settings
          </a>
          .
        </p>
      </section>
    )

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
    onPay()
    try {
      await navigator.clipboard.writeText(text)
      setCopied(`${what} copied.`)
    } catch {
      setCopied(`Could not copy. The ${what} is ${text}.`)
    }
  }
  const save = async () => {
    onPay()
    try {
      setCopied(await saveQr(link, `upi-${value}.png`))
    } catch (e) {
      // Closing the share sheet is not a failure.
      if (!(e instanceof DOMException && e.name === 'AbortError')) setCopied('The QR image could not be saved. Take a screenshot of it instead.')
    }
  }

  return (
    <section aria-label="Pay with UPI" className="space-y-3 rounded-xl border border-line p-4">
      <p className="text-sm break-words text-soft">
        Pay {rupees(value)} to {payee.name} ({payee.upiId}). Check the name in your UPI app, then enter your PIN there,
        never here.
      </p>
      <p className="font-medium">
        {onPhone ? 'Copy, open your UPI app yourself, paste and pay' : 'Scan with your phone’s UPI app'}
      </p>
      {!onPhone && <QrCode text={link} label={`UPI QR code to pay ${rupees(value)}`} />}
      <div className="grid gap-3">
        {payee.mobile && (
          <button type="button" className={onPhone ? 'btn-main' : 'btn'} onClick={() => void copy(payee.mobile!, 'mobile number')}>
            Copy mobile number
          </button>
        )}
        <button type="button" className={onPhone && !payee.mobile ? 'btn-main' : 'btn'} onClick={() => void copy(payee.upiId, 'UPI ID')}>
          Copy UPI ID
        </button>
      </div>
      {onPhone && (
        <>
          <p className="font-medium">Or save this QR, then open it from the gallery in your UPI app’s scanner</p>
          <QrCode text={link} label={`UPI QR code to pay ${rupees(value)}`} />
          <button type="button" className="btn w-full" onClick={() => void save()}>
            Save QR image
          </button>
          <p className="text-sm text-soft">
            Or{' '}
            <a className="font-medium text-brand underline" href={link} onClick={onPay}>
              open a UPI app directly
            </a>
            . Many apps decline this for personal accounts.
          </p>
        </>
      )}
      <p role="status" className="text-sm break-words">{copied}</p>
    </section>
  )
}
