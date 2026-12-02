// Renommer d'après un fichier Excel : retrouver la ligne de chaque fichier grâce à son nom actuel.

import type { Cell } from '@/lib/excel/read'
import { splitExtension } from '@/lib/template'

export interface ExcelSource {
  rows: Record<string, Cell>[]
  /** Colonne qui contient le nom actuel des fichiers, avec ou sans extension. */
  keyColumn: string
}

/** Clé de comparaison des noms : sans espaces autour, sans tenir compte de la casse. */
function nameKey(value: string): string {
  return value.normalize('NFC').trim().toLowerCase()
}

function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined || cell instanceof Date) return ''
  return String(cell)
}

export interface ExcelIndex {
  /** Ligne (index à partir de 0) pour chaque nom de la colonne clé. */
  byKey: Map<string, number>
  /** Noms présents sur plusieurs lignes (numéros de ligne à partir de 1). */
  duplicates: { name: string; rows: number[] }[]
}

export function indexRows({ rows, keyColumn }: ExcelSource): ExcelIndex {
  const seen = new Map<string, number[]>()
  rows.forEach((row, i) => {
    const key = nameKey(cellText(row[keyColumn]))
    if (!key) return
    seen.set(key, [...(seen.get(key) ?? []), i])
  })
  const byKey = new Map<string, number>()
  const duplicates: ExcelIndex['duplicates'] = []
  for (const [key, list] of seen) {
    if (list.length > 1) duplicates.push({ name: cellText(rows[list[0]][keyColumn]).trim(), rows: list.map((i) => i + 1) })
    else byKey.set(key, list[0])
  }
  return { byKey, duplicates }
}

/** Ligne du fichier : d'abord par son nom complet, puis par son nom sans extension. */
export function findRow(index: ExcelIndex, fileName: string): number | undefined {
  return matchingRows(index, fileName)[0]
}

/**
 * Toutes les lignes qui visent ce fichier : par son nom complet et par son nom sans extension.
 * Plus d'une ligne (« rapport.pdf » et « rapport ») veut dire qu'on ne sait pas laquelle prendre.
 */
export function matchingRows(index: ExcelIndex, fileName: string): number[] {
  const rows = [index.byKey.get(nameKey(fileName)), index.byKey.get(nameKey(splitExtension(fileName).base))]
  return [...new Set(rows.filter((r) => r !== undefined))]
}

/** Colonne proposée comme clé : celle qui retrouve le plus de fichiers (la première en cas d'égalité). */
export function guessKeyColumn(columns: string[], rows: Record<string, Cell>[], fileNames: string[]): string | undefined {
  let best: string | undefined
  let bestScore = -1
  for (const column of columns) {
    const index = indexRows({ rows, keyColumn: column })
    const score = fileNames.filter((f) => findRow(index, f) !== undefined).length
    if (score > bestScore) {
      best = column
      bestScore = score
    }
  }
  return best
}

/** Modèle proposé : la colonne « nouveau nom » si elle existe, sinon la première autre colonne. */
export function defaultExcelTemplate(columns: string[], keyColumn: string | undefined): string {
  const others = columns.filter((c) => c !== keyColumn)
  const named = others.find((c) => /nouveau|new|renomm/i.test(c))
  const pick = named ?? others[0]
  return pick ? `{${pick}}` : ''
}
