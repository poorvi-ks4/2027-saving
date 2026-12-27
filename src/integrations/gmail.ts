import { toInputDateTime } from '../domain/format'
import type { AlertEmail } from './parseAlert'

/**
 * Finds bank statements and payment emails in the user's own Gmail, straight from the browser to Google. Read-only.
 * The access token lasts about an hour. It is kept for this browser tab only, so a refresh does not sign you out.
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
  }): { requestAccessToken(): void }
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
const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages'
const MAX_STATEMENTS = 30
const MAX_ALERTS = 100
const MAX_BYTES = 10 * 1024 * 1024

interface Token {
  value: string
  expires: number
}
const TOKEN_KEY = '365-savings-google'

function savedToken(): Token | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null
    return typeof saved?.value === 'string' && saved.expires > Date.now() ? saved : null
  } catch {
    return null
  }
}

let token = savedToken()

function setToken(next: Token | null) {
  token = next
  try {
    if (next) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(next))
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // Storage is blocked, so the sign-in lasts until the page is refreshed.
  }
}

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

export const isConnected = () => token !== null && token.expires > Date.now()

/** Opens Google's sign-in if needed. Call it straight from a tap. */
export function connectGmail(): Promise<string> {
  if (token && token.expires > Date.now()) return Promise.resolve(token.value)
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
          setToken({ value: r.access_token, expires: Date.now() + (Number(r.expires_in) - 60) * 1000 })
          resolve(r.access_token)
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
      .requestAccessToken()
  })
}

export function disconnectGmail(): Promise<void> {
  const value = token?.value
  setToken(null)
  return new Promise((resolve) => {
    const oauth = window.google?.accounts.oauth2
    if (value && oauth) oauth.revoke(value, resolve)
    else resolve()
  })
}

async function call<T>(path: string, accessToken: string): Promise<T> {
  const response = await fetch(API + path, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (response.ok) return response.json() as Promise<T>
  if (response.status === 401) {
    setToken(null)
    throw new Error('The Gmail connection expired. Tap Check my Gmail again.')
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
    `?${new URLSearchParams({ q: query, maxResults: String(limit) })}`,
    access,
  )
  const ids = (list.messages ?? []).map((m) => m.id)
  const messages: Message[] = []
  // Ten at a time keeps well inside Gmail's rate limit.
  for (let i = 0; i < ids.length; i += 10)
    messages.push(...(await Promise.all(ids.slice(i, i + 10).map((id) => call<Message>(`/${id}?format=full`, access)))))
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
  /** Names of the statement files attached to it. */
  files: string[]
}

export async function fetchBankEmails(banks: string): Promise<{ files: StatementFile[]; emails: BankEmail[] }> {
  const statementQuery = buildQuery(banks, 'statements')
  const access = await connectGmail()
  const [found, plain] = await Promise.all([
    search(statementQuery, MAX_STATEMENTS, access),
    search(buildQuery(banks, 'alerts'), MAX_ALERTS, access),
  ])
  const withFiles = found.filter((m) => isFromBank(m, banks))
  const files = await Promise.all(
    withFiles.flatMap((m) =>
      findStatementParts(m.payload ?? {}).map(async (part) => {
        const data =
          part.body?.data ??
          (await call<{ data: string }>(`/${m.id}/attachments/${part.body?.attachmentId}`, access)).data
        return { name: part.filename!, data: decodeBase64Url(data) }
      }),
    ),
  )
  // The two searches overlap, so keep each email once.
  const all = [...new Map([...withFiles, ...plain].map((m) => [m.id, m])).values()]
  const emails = all.map((m) => ({
    id: m.id,
    day: toInputDateTime(new Date(Number(m.internalDate))).slice(0, 10),
    subject: headerOf(m, 'subject'),
    body: readBody(m.payload ?? {}),
    files: findStatementParts(m.payload ?? {}).map((part) => part.filename!),
  }))
  return { files, emails: emails.sort((a, b) => b.day.localeCompare(a.day)) }
}
