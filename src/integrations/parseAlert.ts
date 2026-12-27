import { readReference } from './parseStatement'
import type { ImportedTransaction } from './transactionSource'

const OUT = /\b(debited|paid|sent|transferred|moved|spent|withdrawn)\b/i
const IN = /\b(credited|received|deposited|added)\b/i
const NOT_A_PAYMENT = /\b(otp|one[- ]time password|offer|cashback|win|due|request(?:ed|ing)?|will be|upcoming|apply)\b/i
const AMOUNT = /(?:₹|\bRs\.?|\bINR)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi

export interface AlertEmail {
  id: string
  /** YYYY-MM-DD, from when the email arrived. */
  day: string
  subject: string
  body: string
}

/**
 * Reads one payment from a bank's alert email. Returns null unless a single sentence names a payment and
 * exactly one amount, because a wrong guess is worse than a missed email.
 */
export function parseAlert(email: AlertEmail): ImportedTransaction | null {
  const text = `${email.subject}. ${email.body}`.replace(/\s+/g, ' ').slice(0, 5000)
  // "Rs. 159" is not the end of a sentence.
  const sentences = text.replace(/\bRs\.\s*/gi, 'Rs ').split(/(?<=[.!?])\s+/)
  const found = sentences.flatMap((sentence) => {
    if (!(OUT.test(sentence) || IN.test(sentence)) || NOT_A_PAYMENT.test(sentence)) return []
    // Leave out the balance that banks often print after the payment.
    const amounts = [...sentence.replace(/\b(?:avl|avail\w*|bal|balance|limit)\b.*/i, '').matchAll(AMOUNT)]
    return amounts.map((m) => ({ sentence, paise: Math.round(Number(m[1]!.replaceAll(',', '')) * 100) }))
  })
  if (!found.length || new Set(found.map((f) => f.paise)).size !== 1) return null
  const { sentence, paise } = found.at(-1)!
  const out = sentence.search(OUT)
  const credited = sentence.search(IN)
  return {
    key: `email|${email.id}`,
    day: email.day,
    amountPaise: paise,
    direction: out >= 0 && (credited < 0 || out < credited) ? 'out' : 'in',
    description: sentence.trim().slice(0, 160),
    reference: readReference(text),
    settled: !/\b(failed|failure|pending|declined|cancell?ed|reversed|reversal|refund(?:ed)?|unsuccessful|not)\b/i.test(sentence),
  }
}
