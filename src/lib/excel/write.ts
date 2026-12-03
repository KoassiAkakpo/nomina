import { utils, write } from 'xlsx'
import type { Cell } from './read'

/**
 * Un classeur d'une feuille, la première ligne en en-têtes (avec un filtre) et des colonnes à la
 * largeur de leur contenu. SheetJS est lourd : importe ce fichier avec `import()`, au clic.
 */
export function writeWorkbook(sheetName: string, grid: Cell[][]): Uint8Array {
  const sheet = utils.aoa_to_sheet(grid, { cellDates: true })
  const width = (c: Cell) => (c instanceof Date ? 10 : String(c ?? '').length)
  const columns = grid[0]?.length ?? 0
  sheet['!cols'] = Array.from({ length: columns }, (_, i) => ({ wch: Math.min(60, Math.max(6, ...grid.map((row) => width(row[i] ?? null) + 2))) }))
  if (grid.length > 1 && columns > 0) sheet['!autofilter'] = { ref: utils.encode_range({ s: { r: 0, c: 0 }, e: { r: grid.length - 1, c: columns - 1 } }) }
  const book = utils.book_new()
  utils.book_append_sheet(book, sheet, sheetName.slice(0, 31))
  return write(book, { type: 'array', bookType: 'xlsx', compression: true }) as Uint8Array
}
