import type { ImportedTransaction, ParsedStatement } from './transactionSource'

/** Turns statement text or tables into transactions. Pure: no files, no network, no logging. */

interface Row {
  day: string
  amountPaise: number
  balancePaise: number | null
  direction: ImportedTransaction['direction']
  description: string
  reference: string
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DATE =
  /^(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})|(\d{1,2})[\s-]*([a-z]{3})[a-z]*[\s,'’-]*(\d{4}|\d{2})|([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4}))(?!\d)/i

/** Reads a date at the start of the text. Numeric dates are day first, as Indian banks write them. */
function readDate(text: string): { day: string; rest: string } | null {
  const m = DATE.exec(text)
  if (!m) return null
  const monthOf = (name: string) => MONTHS.indexOf(name.toLowerCase()) + 1
  let y: number, mo: number, d: number
  if (m[1]) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  else if (m[4]) [y, mo, d] = [Number(m[6]), Number(m[5]), Number(m[4])]
  else if (m[7]) [y, mo, d] = [Number(m[9]), monthOf(m[8]!), Number(m[7])]
  else [y, mo, d] = [Number(m[12]), monthOf(m[10]!), Number(m[11])]
  if (y < 100) y += 2000
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (mo < 1 || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null
  return { day: date.toISOString().slice(0, 10), rest: text.slice(m[0].length).trim() }
}

const toPaise = (s: string) => Math.round(Number(s.replace(/[^\d.]/g, '')) * 100)

export function readReference(text: string): string {
  const labelled = /\b(?:ref(?:erence)?|utr|rrn|txn|transaction)(?:\s*(?:no|number|id))?[\s.:#-]*((?=[A-Z]*\d)[A-Z0-9]{8,})/i.exec(text)
  if (labelled) return labelled[1]!
  // A bare 12-digit number is a payment reference on UPI and IMPS rows. Elsewhere it may be an account.
  return /\b(?:upi|imps)\b/i.test(text) ? (/(?<!\d)\d{12}(?!\d)/.exec(text)?.[0] ?? '') : ''
}

interface Money {
  paise: number
  direction: Row['direction']
}
const MONEY =
  /(^|[\s(])([+-]?)\s*(?:(?:₹|Rs\.?|INR)\s*([+-]?)(\d[\d,]*(?:\.\d{1,2})?)|([+-]?)(\d[\d,]*\.\d{2}))(?![\d.])(?:\s*\(?(Cr|Dr)\b\)?)?/gi

function readMoney(line: string): { found: Money[]; rest: string } {
  const found: Money[] = []
  const rest = line.replace(MONEY, (_all, _lead, s1, s2, a, s3, b, mark) => {
    const sign = s1 || s2 || s3
    const m = mark?.toLowerCase()
    found.push({
      paise: toPaise(a ?? b),
      direction: m === 'cr' || sign === '+' ? 'in' : m === 'dr' || sign === '-' ? 'out' : 'unknown',
    })
    return ' '
  })
  return { found, rest }
}

const NOT_A_ROW = /\b(page \d|opening balance|closing balance|generated|statement|total)\b/i

export function parseStatementText(lines: string[]): ParsedStatement {
  const rows: Row[] = []
  let unreadable = 0
  for (let i = 0; i < lines.length; i++) {
    const start = readDate(lines[i]!.trim().replace(/^\d{1,4}[.)]?\s+(?=\d{1,4}[-/.\s])/, (s) => (readDate(lines[i]!.trim()) ? s : '')))
    if (!start) continue
    let first = start.rest
    // Many statements print a value date next to the transaction date.
    for (let next = readDate(first); next; next = readDate(first)) first = next.rest

    const block = [first]
    while (block.length < 3 && i + 1 < lines.length) {
      const line = lines[i + 1]!.trim()
      if (readDate(line) || NOT_A_ROW.test(line)) break
      block.push(line)
      i++
    }
    if (NOT_A_ROW.test(first)) continue

    const withMoney = block.map(readMoney)
    const money = withMoney.find((x) => x.found.length)?.found
    if (!money) continue
    const balance = money.length > 1 ? money.at(-1)! : null
    const amounts = (balance ? money.slice(0, -1) : money).filter((x) => x.paise > 0)
    if (amounts.length !== 1) {
      unreadable++
      continue
    }
    const description = withMoney.map((x) => x.rest).join(' ').replace(/\s+/g, ' ').trim()
    rows.push({
      day: start.day,
      amountPaise: amounts[0]!.paise,
      balancePaise: balance?.paise ?? null,
      direction: amounts[0]!.direction,
      description,
      reference: readReference(description),
    })
  }
  return finish(rows, unreadable)
}

/** Works out money in or out from the running balance when the statement text does not say. */
function inferDirections(rows: Row[]) {
  const against = (step: -1 | 1) =>
    rows.map((r, i) => {
      const other = rows[i + step]
      if (!other || r.balancePaise === null || other.balancePaise === null) return 'unknown' as const
      const change = r.balancePaise - other.balancePaise
      return change === r.amountPaise ? 'in' : change === -r.amountPaise ? 'out' : 'unknown'
    })
  const known = (list: string[]) => list.filter((x) => x !== 'unknown').length
  const oldestFirst = against(-1)
  const newestFirst = against(1)
  const best = known(oldestFirst) >= known(newestFirst) ? oldestFirst : newestFirst
  rows.forEach((r, i) => {
    if (r.direction === 'unknown') r.direction = best[i]!
  })
}

function finish(rows: Row[], unreadable: number): ParsedStatement {
  inferDirections(rows)
  const seen = new Map<string, number>()
  const transactions = rows.map((r): ImportedTransaction => {
    const base = [r.day, r.amountPaise, r.balancePaise ?? r.description.toLowerCase()].join('|')
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    return {
      key: `${base}|${count}`,
      day: r.day,
      amountPaise: r.amountPaise,
      direction: r.direction,
      description: r.description,
      reference: r.reference,
      settled: !/\b(failed|failure|pending|declined|cancell?ed|reversed|reversal|refund(?:ed)?)\b/i.test(r.description),
    }
  })
  return { transactions, unreadable }
}

function parseCsvCells(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell.trim())
      cell = ''
    } else if (ch === '\n') {
      rows.push([...row, cell.trim()])
      row = []
      cell = ''
    } else if (ch !== '\r') cell += ch
  }
  if (cell || row.length) rows.push([...row, cell.trim()])
  return rows
}

/** Excel stores a date as days since 30 December 1899. */
function readDateCell(cell: string): string | null {
  const date = readDate(cell)
  if (date) return date.day
  const serial = /^\d{5}(\.\d+)?$/.test(cell) ? Math.floor(Number(cell)) : 0
  return serial ? new Date(Date.UTC(1899, 11, 30 + serial)).toISOString().slice(0, 10) : null
}

export const parseStatementCsv = (text: string) => parseStatementTable(parseCsvCells(text.replace(/^\uFEFF/, '')))

/** Reads rows of cells, from CSV or Excel, using the column headings. */
export function parseStatementTable(cells: string[][]): ParsedStatement {
  const headerAt = cells.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /amount|debit|credit|withdraw|deposit/i.test(c)))
  if (headerAt < 0) return { transactions: [], unreadable: 0 }
  const header = cells[headerAt]!
  const column = (pattern: RegExp) => header.findIndex((h) => pattern.test(h))
  const at = {
    date: column(/date/i),
    out: column(/debit|withdraw|money out|paid out/i),
    in: column(/credit|deposit|money in|paid in/i),
    amount: column(/amount/i),
    type: column(/type|dr\s*\/\s*cr|cr\s*\/\s*dr/i),
    balance: column(/balance/i),
    reference: column(/ref|utr|transaction id|txn id/i),
    status: column(/status/i),
  }
  if (at.out >= 0 && at.out === at.in) {
    // One "Debit/Credit" column holds either the direction or a signed amount.
    if (at.amount >= 0) at.type = at.out
    else at.amount = at.out
    at.out = at.in = -1
  }
  const description = header.flatMap((h, i) => (/desc|narration|particular|detail|remark|status/i.test(h) ? [i] : []))

  const rows: Row[] = []
  let unreadable = 0
  for (const r of cells.slice(headerAt + 1)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? '') : '')
    const day = readDateCell(get(at.date))
    if (!day) continue
    const out = toPaise(get(at.out))
    const credited = toPaise(get(at.in))
    const amountText = get(at.amount)
    let amountPaise = 0
    let direction: Row['direction'] = 'unknown'
    if (out > 0 !== credited > 0) {
      amountPaise = out || credited
      direction = out > 0 ? 'out' : 'in'
    } else if (!out && !credited) {
      amountPaise = toPaise(amountText)
      const mark = `${get(at.type)} ${amountText}`
      if (/\b(cr|credit)\b/i.test(mark)) direction = 'in'
      else if (/\b(dr|debit)\b/i.test(mark) || /^\W*-/.test(amountText)) direction = 'out'
    }
    if (!(amountPaise > 0)) {
      unreadable++
      continue
    }
    const text = description.map(get).filter(Boolean).join(' ')
    rows.push({
      day,
      amountPaise,
      balancePaise: get(at.balance) ? toPaise(get(at.balance)) : null,
      direction,
      description: text,
      reference: get(at.reference) || readReference(text),
    })
  }
  return finish(rows, unreadable)
}
