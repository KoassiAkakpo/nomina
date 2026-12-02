import { read, utils } from 'xlsx'

export type Cell = string | number | boolean | Date | null

export interface Sheet {
  name: string
  columns: string[]
  rows: Record<string, Cell>[]
}

/**
 * Lit un classeur (.xlsx, .xls, .ods, .csv). Pour chaque feuille, la première ligne non vide
 * sert d'en-têtes. Les lignes entièrement vides sont ignorées.
 */
export function readWorkbook(data: ArrayBuffer | Uint8Array): Sheet[] {
  const wb = read(data, { type: 'array', cellDates: true })
  return wb.SheetNames.map((name) => {
    const grid = utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, defval: null, raw: true, blankrows: false })
    const nonEmpty = grid.filter((row) => row.some((c) => c !== null && c !== ''))
    const [header = [], ...body] = nonEmpty
    const columns = makeColumnNames(header)
    const rows = body.map((row) => Object.fromEntries(columns.map((col, i) => [col, row[i] ?? null])))
    return { name, columns, rows }
  })
}

function makeColumnNames(header: Cell[]): string[] {
  const seen = new Map<string, number>()
  return header.map((cell, i) => {
    // { } | : ont un sens dans les modèles de noms : on les retire pour que chaque colonne reste utilisable.
    const cleaned = cell === null ? '' : String(cell).replace(/[{}|:]/g, ' ').replace(/\s+/g, ' ').trim()
    const base = cleaned || `Colonne ${i + 1}`
    const count = (seen.get(base.toLowerCase()) ?? 0) + 1
    seen.set(base.toLowerCase(), count)
    return count === 1 ? base : `${base} (${count})`
  })
}
