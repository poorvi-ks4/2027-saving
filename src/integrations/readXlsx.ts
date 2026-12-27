/** Reads the cells of an .xlsx file on this device. An .xlsx is a zip of XML files, and browsers can unzip it. */

const MAX_UNZIPPED = 50 * 1024 * 1024

/** Returns a reader for the files inside a zip, by path. */
export function openZip(data: Uint8Array<ArrayBuffer>) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let end = data.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('Not a zip file')
  const entries = new Map<string, { method: number; size: number; unzipped: number; offset: number }>()
  let at = view.getUint32(end + 16, true)
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const nameLength = view.getUint16(at + 28, true)
    entries.set(new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength)), {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      unzipped: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
    })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return {
    names: [...entries.keys()],
    async text(name: string): Promise<string | null> {
      const entry = entries.get(name)
      if (!entry) return null
      if (entry.unzipped > MAX_UNZIPPED) throw new Error('File too large')
      const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true)
      const packed = data.subarray(start, start + entry.size)
      if (entry.method === 0) return new TextDecoder().decode(packed)
      return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
    },
  }
}

const parseXml = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml')
const all = (el: Document | Element, tag: string) => [...el.getElementsByTagNameNS('*', tag)]
const textOf = (el: Element) => all(el, 't').map((t) => t.textContent ?? '').join('')

/** One table of text per sheet. Dates stay as Excel's day numbers. */
export async function readXlsxSheets(data: Uint8Array<ArrayBuffer>): Promise<string[][][]> {
  const zip = openZip(data)
  const sharedXml = await zip.text('xl/sharedStrings.xml')
  const shared = sharedXml ? all(parseXml(sharedXml), 'si').map(textOf) : []
  const sheets: string[][][] = []
  for (const name of zip.names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n))) {
    const rows = all(parseXml((await zip.text(name)) ?? ''), 'row').map((row) => {
      const cells: string[] = []
      for (const c of all(row, 'c')) {
        // "AB12" is column 28. Empty cells are left out of the file, so the position matters.
        const letters = /^[A-Z]+/.exec(c.getAttribute('r') ?? '')?.[0]
        const index = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : cells.length
        const type = c.getAttribute('t')
        const value = all(c, 'v')[0]?.textContent ?? ''
        cells[index] = (type === 's' ? (shared[Number(value)] ?? '') : type === 'inlineStr' ? textOf(c) : value).trim()
      }
      return Array.from(cells, (cell) => cell ?? '')
    })
    sheets.push(rows)
  }
  return sheets
}
