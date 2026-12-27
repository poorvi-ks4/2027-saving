import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

/** Reads a PDF's text on this device, one string per printed line. */
export async function readPdfLines(data: Uint8Array, password?: string): Promise<string[]> {
  const task = getDocument({ data, password })
  try {
    const pdf = await task.promise
    const lines: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent()
      const pieces = content.items.flatMap((item) =>
        'str' in item && item.str.trim()
          ? [{ text: item.str, x: item.transform[4] as number, y: item.transform[5] as number, width: item.width }]
          : [],
      )
      pieces.sort((a, b) => b.y - a.y)
      const rows: (typeof pieces)[] = []
      for (const p of pieces) {
        const row = rows.at(-1)
        if (row && Math.abs(row[0]!.y - p.y) < 3) row.push(p)
        else rows.push([p])
      }
      for (const row of rows) {
        row.sort((a, b) => a.x - b.x)
        let line = ''
        let end = 0
        for (const p of row) {
          line += (line && p.x - end > 1 ? ' ' : '') + p.text
          end = p.x + p.width
        }
        lines.push(line)
      }
    }
    return lines
  } finally {
    await task.destroy()
  }
}
