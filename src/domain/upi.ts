/** UPI payment links. The app only fills in the payment; the user approves it with their PIN in their own UPI app. */
import { type Challenge, ChallengeError, getNumber } from './challenge'

export interface Payee {
  upiId: string
  name: string
  /** Ten digits, for UPI apps that pay a mobile number. */
  mobile?: string
}

const UPI_ID = /^[a-z0-9][a-z0-9._-]{0,254}@[a-z][a-z0-9]{1,63}$/i

export function checkPayee(payee: Payee): Payee {
  const upiId = payee.upiId.trim()
  const name = payee.name.trim()
  if (!UPI_ID.test(upiId)) throw new ChallengeError('Enter a UPI ID like name@bank. An email address or phone number alone will not work.')
  if (!name) throw new ChallengeError('Enter the account holder’s name.')
  const mobile = (payee.mobile ?? '').replace(/[\s-]/g, '').replace(/^(?:\+91|91(?=\d{10}$)|0)/, '')
  if (mobile && !/^[6-9]\d{9}$/.test(mobile)) throw new ChallengeError('Enter a 10-digit Indian mobile number, or leave it empty.')
  return { upiId, name, ...(mobile && { mobile }) }
}

export const setSaveTo = (c: Challenge, saveTo: 'atom' | 'upi'): Challenge => ({ ...c, saveTo })

/** Null removes the saved UPI ID. */
export function setPayee(c: Challenge, payee: Payee | null): Challenge {
  const { payee: _, ...rest } = c
  return payee ? { ...rest, payee: checkPayee(payee) } : rest
}

export function upiLink(c: Challenge, value: number): string {
  if (!c.payee) throw new ChallengeError('Add your savings UPI ID in Settings first.')
  const { upiId, name } = checkPayee(c.payee)
  const amount = getNumber(c, value).value.toFixed(2)
  // Not URLSearchParams: it writes spaces as "+", which some UPI apps show as typed.
  return `upi://pay?pa=${upiId}&pn=${encodeURIComponent(name)}&am=${amount}&cu=INR&tn=${encodeURIComponent(`365 Savings ${value}`)}`
}
