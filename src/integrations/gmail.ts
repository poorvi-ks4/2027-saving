import { toInputDateTime } from '../domain/format'
import type { AlertEmail } from './parseAlert'

/**
 * Finds bank statements and payment emails in the user's own Gmail accounts, straight from the browser to Google. Read-only.
 * Each account's access token lasts about an hour. It is kept for this browser tab only, so a refresh does not sign you out.
 */
export interface StatementFile {
  name: string
  data: Uint8Array<ArrayBuffer>
}

interface TokenResponse {
  access_token?: string
  expires_in?: number | string
  error?: string
}
interface GoogleOAuth {
  initTokenClient(options: {
    client_id: string
    scope: string
    callback: (r: TokenResponse) => void
    error_callback: (e: { type: string }) => void
  }): { requestAccessToken(options: { prompt: string; login_hint?: string }): void }
  hasGrantedAllScopes(r: TokenResponse, scope: string): boolean
  revoke(token: string, done: () => void): void
}
declare global {
  interface Window {
    google?: { accounts: { oauth2: GoogleOAuth } }
  }
}

/**
 * Public by design: a client ID identifies the app and is not a secret. Google only accepts it from the
 * web addresses listed for it in Google Cloud. Set VITE_GOOGLE_CLIENT_ID to use a different one.
 */
const CLIENT_ID: string =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '229614223660-8109qqgs0rno3f1k3e3aepvgilmb6ggb.apps.googleusercontent.com'

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
const API = 'https://gmail.googleapis.com/gmail/v1/users/me'
const MAX_STATEMENTS = 30
const MAX_ALERTS = 100
const MAX_BYTES = 10 * 1024 * 1024

interface Account {
  email: string
  token: string
  expires: number
}
const ACCOUNTS_KEY = '365-savings-google-accounts'

function savedAccounts(): Account[] {
  try {
    sessionStorage.removeItem('365-savings-google') // The single sign-in kept by earlier versions.
    const saved: unknown = JSON.parse(sessionStorage.getItem(ACCOUNTS_KEY) ?? '[]')
    if (!Array.isArray(saved)) return []
    return saved.filter(
      (a) => typeof a?.email === 'string' && typeof a.token === 'string' && typeof a.expires === 'number',
    )
  } catch {
    return []
  }
}

let accounts = savedAccounts()

function setAccounts(next: Account[]) {
  accounts = next
  try {
    if (next.length) sessionStorage.setItem(ACCOUNTS_KEY, JSON.stringify(next))
    else sessionStorage.removeItem(ACCOUNTS_KEY)
  } catch {
    // Storage is blocked, so the sign-in lasts until the page is refreshed.
  }
}

const isLive = (a: Account) => a.expires > Date.now()

export interface GmailAccount {
  email: string
  /** False when Google's hour is up and the account needs signing in again. */
  live: boolean
}

export const listAccounts = (): GmailAccount[] => accounts.map((a) => ({ email: a.email, live: isLive(a) }))

let script: Promise<void> | null = null

/** Load this before the button is tapped, or the browser may block Google's sign-in window. */
export function loadGoogle(): Promise<void> {
  script ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement('script')
    el.src = 'https://accounts.google.com/gsi/client'
    el.async = true
    el.onload = () => resolve()
    el.onerror = () => {
      el.remove()
      script = null
      reject(new Error('Google sign-in could not load. Check your internet connection.'))
    }
    document.head.append(el)
  })
  return script
}

export const isConnected = () => accounts.some(isLive)

/**
 * Opens Google's sign-in and adds the chosen account to those already connected. Give an email to sign that
 * account in again. Call it straight from a tap.
 */
export async function connectGmail(email?: string): Promise<void> {
  const { token, expires } = await requestToken(email)
  const profile = await call<{ emailAddress: string }>('/profile', token)
  const account = { email: profile.emailAddress, token, expires }
  const known = accounts.some((a) => a.email === account.email)
  setAccounts(known ? accounts.map((a) => (a.email === account.email ? account : a)) : [...accounts, account])
}

function requestToken(email?: string): Promise<{ token: string; expires: number }> {
  return new Promise((resolve, reject) => {
    const oauth = window.google?.accounts.oauth2
    if (!oauth) return reject(new Error('Google sign-in has not loaded yet. Try again in a moment.'))
    oauth
      .initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        callback: (r) => {
          if (!r.access_token || !oauth.hasGrantedAllScopes(r, SCOPE))
            return reject(new Error('Gmail access was not allowed, so no emails were read.'))
          resolve({ token: r.access_token, expires: Date.now() + (Number(r.expires_in) - 60) * 1000 })
        },
        error_callback: (e) =>
          reject(
            new Error(
              e.type === 'popup_failed_to_open'
                ? 'Your browser blocked the Google sign-in window. Allow pop-ups for this page and try again.'
                : 'Google sign-in was closed before it finished.',
            ),
          ),
      })
      // Without the account list, Google may quietly reuse the account that is already connected.
      .requestAccessToken(email ? { prompt: '', login_hint: email } : { prompt: 'select_account' })
  })
}

export function disconnectGmail(email: string): Promise<void> {
  const account = accounts.find((a) => a.email === email)
  setAccounts(accounts.filter((a) => a !== account))
  return new Promise((resolve) => {
    const oauth = window.google?.accounts.oauth2
    if (account && isLive(account) && oauth) oauth.revoke(account.token, resolve)
    else resolve()
  })
}

async function call<T>(path: string, token: string): Promise<T> {
  const response = await fetch(API + path, { headers: { Authorization: `Bearer ${token}` } })
  if (response.ok) return response.json() as Promise<T>
  if (response.status === 401) {
    setAccounts(accounts.map((a) => (a.token === token ? { ...a, expires: 0 } : a)))
    throw new Error('The Gmail connection expired. Sign in again.')
  }
  if (response.status === 403) throw new Error('Google refused access. Check that the Gmail API is switched on for this app.')
  throw new Error('Gmail could not be reached. Try again in a moment.')
}

/** Commas separate banks. Only letters, digits and address characters pass, so the search cannot be widened. */
function bankNames(banks: string): string[] {
  const names = banks
    .split(',')
    .map((b) => b.replace(/[^\p{L}\p{N}@._ -]/gu, ' ').replace(/(^|\s)-+/g, ' ').trim().replace(/\s+/g, ' '))
    .filter((b) => /[\p{L}\p{N}]/u.test(b))
  if (!names.length) throw new Error('Enter your bank’s name or the address it emails you from.')
  return names
}

export function buildQuery(banks: string, kind: 'statements' | 'alerts'): string {
  const names = bankNames(banks)
  const from = names.map((n) => `from:"${n}"`).join(' ')
  // Some banks send statements from a plain "noreply", so emails that mention the bank count too.
  const mentions = names.map((n) => `"${n}" filename:"${n}"`).join(' ')
  return kind === 'statements'
    ? `{${from} ${mentions}} {filename:pdf filename:csv filename:xlsx filename:xls} newer_than:400d`
    : `{${from}} newer_than:60d`
}

interface Part {
  mimeType?: string
  filename?: string
  body?: { attachmentId?: string; data?: string; size?: number }
  parts?: Part[]
}

export function findStatementParts(part: Part): Part[] {
  const own = /\.(pdf|csv|xlsx?)$/i.test(part.filename ?? '') && (part.body?.size ?? 0) <= MAX_BYTES ? [part] : []
  return [...own, ...(part.parts ?? []).flatMap(findStatementParts)]
}

export const decodeBase64Url = (s: string) =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (ch) => ch.charCodeAt(0))

/** The email's words. HTML is parsed without running scripts or loading images. */
export function readBody(part: Part): string {
  const all = (p: Part): Part[] => [p, ...(p.parts ?? []).flatMap(all)]
  const texts = all(part).filter((p) => p.body?.data && !p.filename)
  const pick = texts.find((p) => p.mimeType === 'text/plain') ?? texts.find((p) => p.mimeType === 'text/html')
  if (!pick) return ''
  const text = new TextDecoder().decode(decodeBase64Url(pick.body!.data!))
  if (pick.mimeType === 'text/plain') return text
  const doc = new DOMParser().parseFromString(text.replace(/<(br|\/p|\/div|\/td|\/tr|\/h\d)\b/gi, ' $&'), 'text/html')
  doc.querySelectorAll('style, script').forEach((el) => el.remove())
  return doc.body.textContent ?? ''
}

interface Message {
  id: string
  internalDate: string
  payload?: Part & { headers?: { name: string; value: string }[] }
}

async function search(query: string, limit: number, access: string): Promise<Message[]> {
  const list = await call<{ messages?: { id: string }[] }>(
    `/messages?${new URLSearchParams({ q: query, maxResults: String(limit) })}`,
    access,
  )
  const ids = (list.messages ?? []).map((m) => m.id)
  const messages: Message[] = []
  // Ten at a time keeps well inside Gmail's rate limit.
  for (let i = 0; i < ids.length; i += 10)
    messages.push(...(await Promise.all(ids.slice(i, i + 10).map((id) => call<Message>(`/messages/${id}?format=full`, access)))))
  return messages
}

const headerOf = (m: Message, name: string) =>
  m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? ''

/** True when the sender, subject or a statement's file name names the bank. A passing mention is not enough. */
export function isFromBank(m: Message, banks: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const places = [headerOf(m, 'from'), headerOf(m, 'subject'), ...findStatementParts(m.payload ?? {}).map((p) => p.filename!)]
  return bankNames(banks).some((name) => places.some((place) => plain(place).includes(plain(name))))
}

export interface BankEmail extends AlertEmail {
  /** The Gmail address it was found in. */
  account: string
  /** Names of the statement files attached to it. */
  files: string[]
}

export interface BankMail {
  files: StatementFile[]
  emails: BankEmail[]
  /** Accounts that could not be checked, and why. */
  problems: string[]
}

/** An email forwarded between two connected accounts arrives in both, so it is kept once. */
export function dropCopies(emails: BankEmail[]): BankEmail[] {
  const first = new Map<string, string>()
  return emails.filter((e) => {
    const content = JSON.stringify([e.day, e.subject, e.body, e.files])
    const account = first.get(content)
    if (account === undefined) first.set(content, e.account)
    return account === undefined || account === e.account
  })
}

/** Checks every connected account. One that fails is reported and does not stop the others. */
export async function fetchBankEmails(banks: string): Promise<BankMail> {
  bankNames(banks) // Complains about a missing bank once, not once per account.
  const checked = [...accounts]
  const results = await Promise.allSettled(
    checked.map(async (a) => {
      if (!isLive(a)) throw new Error('The Gmail connection expired. Sign in again.')
      return fetchAccount(banks, a.email, a.token)
    }),
  )
  const done = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  const problems = results.flatMap((r, i) =>
    r.status === 'rejected' ? [`${checked[i]!.email} was not checked. ${(r.reason as Error).message}`] : [],
  )
  if (!done.length) throw new Error(problems.join(' ') || 'Connect a Gmail account first.')
  const emails = done.flatMap((d) => d.emails).sort((a, b) => b.day.localeCompare(a.day))
  return { files: done.flatMap((d) => d.files), emails: dropCopies(emails), problems }
}

async function fetchAccount(banks: string, account: string, access: string) {
  const [found, plain] = await Promise.all([
    search(buildQuery(banks, 'statements'), MAX_STATEMENTS, access),
    search(buildQuery(banks, 'alerts'), MAX_ALERTS, access),
  ])
  const withFiles = found.filter((m) => isFromBank(m, banks))
  const files = await Promise.all(
    withFiles.flatMap((m) =>
      findStatementParts(m.payload ?? {}).map(async (part) => {
        const data =
          part.body?.data ??
          (await call<{ data: string }>(`/messages/${m.id}/attachments/${part.body?.attachmentId}`, access)).data
        return { name: part.filename!, data: decodeBase64Url(data) }
      }),
    ),
  )
  // The two searches overlap, so keep each email once.
  const all = [...new Map([...withFiles, ...plain].map((m) => [m.id, m])).values()]
  const emails = all.map((m) => ({
    id: m.id,
    account,
    day: toInputDateTime(new Date(Number(m.internalDate))).slice(0, 10),
    subject: headerOf(m, 'subject'),
    body: readBody(m.payload ?? {}),
    files: findStatementParts(m.payload ?? {}).map((part) => part.filename!),
  }))
  return { files, emails }
}
