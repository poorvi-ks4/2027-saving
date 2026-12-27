import type { StatementFile } from './gmail'
import { parseStatementCsv, parseStatementTable, parseStatementText } from './parseStatement'
import type { ImportedTransaction, ParsedStatement } from './transactionSource'

export interface ReadResult extends ParsedStatement {
  /** Files that need a password, or a different one. */
  locked: StatementFile[]
  /** Names of files with no payments the app could read. */
  failed: string[]
  /** Excel files that are password-protected or in the old .xls format. */
  unsupported: string[]
}

const startsWith = (data: Uint8Array, ...bytes: number[]) => bytes.every((b, i) => data[i] === b)

/** Overlapping statements repeat rows, so each payment is kept once. */
export function mergeStatements(all: ParsedStatement[]): ParsedStatement {
  const byKey = new Map(all.flatMap((p) => p.transactions).map((t) => [t.key, t]))
  return { transactions: [...byKey.values()], unreadable: all.reduce((sum, p) => sum + p.unreadable, 0) }
}

/** Drops payment emails that a statement already covers. The two can be dated a day apart. */
export function addAlerts(statement: ParsedStatement, alerts: ImportedTransaction[]): ParsedStatement {
  const covered = (a: ImportedTransaction) =>
    statement.transactions.some(
      (t) => t.amountPaise === a.amountPaise && Math.abs(Date.parse(t.day) - Date.parse(a.day)) <= 86_400_000,
    )
  return { ...statement, transactions: [...statement.transactions, ...alerts.filter((a) => !covered(a))] }
}

export async function readStatements(files: StatementFile[], password?: string): Promise<ReadResult> {
  const parsed: ParsedStatement[] = []
  const locked: StatementFile[] = []
  const failed: string[] = []
  const unsupported: string[] = []
  for (const file of files) {
    try {
      let result: ParsedStatement
      if (/\.pdf$/i.test(file.name)) {
        const { readPdfLines } = await import('./readPdf')
        // The PDF reader takes over the bytes it is given, so it gets a copy.
        result = parseStatementText(await readPdfLines(file.data.slice(), password))
      } else if (startsWith(file.data, 0xd0, 0xcf, 0x11, 0xe0)) {
        unsupported.push(file.name)
        continue
      } else if (startsWith(file.data, 0x50, 0x4b)) {
        const { readXlsxSheets } = await import('./readXlsx')
        result = mergeStatements((await readXlsxSheets(file.data)).map(parseStatementTable))
      } else result = parseStatementCsv(new TextDecoder().decode(file.data))
      if (result.transactions.length) parsed.push(result)
      else failed.push(file.name)
    } catch (e) {
      if (e instanceof Error && e.name === 'PasswordException') locked.push(file)
      else failed.push(file.name)
    }
  }
  return { ...mergeStatements(parsed), locked, failed, unsupported }
}
