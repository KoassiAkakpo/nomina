// Journal d'un renommage : écrit juste après, relu plus tard pour l'annuler.

import type { RenameOp } from './apply'

const HEADER = ['Ancien nom', 'Nouveau nom']

/** Journal CSV « ancien nom ; nouveau nom », lisible par Excel en français (séparateur ; et BOM). */
export function renameLogCsv(ops: RenameOp[]): string {
  const cell = (s: string) => (/[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s)
  const lines = [HEADER.join(';'), ...ops.map((op) => `${cell(op.from)};${cell(op.to)}`)]
  return '﻿' + lines.join('\r\n') + '\r\n'
}

export interface ParsedLog {
  /** Une opération par ligne valide, dans le sens du renommage d'origine (ancien → nouveau). */
  ops: (RenameOp & { line: number })[]
  /** Lignes ignorées (une case vide, ou une seule colonne), numérotées comme dans le fichier. */
  invalidLines: number[]
}

/**
 * Relit un journal. Tolère ce qu'Excel fait en réenregistrant le fichier : BOM absent, séparateur
 * « , » ou tabulation à la place de « ; », lignes vides, espaces autour des noms.
 */
export function parseRenameLog(text: string): ParsedLog {
  const rows = parseCsv(text.replace(/^﻿/, ''))
  const ops: ParsedLog['ops'] = []
  const invalidLines: number[] = []
  rows.forEach(({ cells, line }, i) => {
    const values = cells.map((c) => c.trim())
    if (values.every((v) => !v)) return
    if (i === 0 && /ancien/i.test(values[0] ?? '') && /nouveau/i.test(values[1] ?? '')) return
    const [from, to] = values
    if (!from || !to) invalidLines.push(line)
    else ops.push({ from, to, line })
  })
  if (ops.length === 0) {
    throw new Error('Ce fichier ne contient aucune ligne « ancien nom ; nouveau nom ». Choisis le journal CSV enregistré après le renommage.')
  }
  return { ops, invalidLines }
}

/** CSV avec guillemets (« "" » pour un guillemet), séparateur deviné sur la première ligne. */
function parseCsv(text: string): { cells: string[]; line: number }[] {
  const firstLine = text.split(/\r?\n/, 1)[0]
  const sep = firstLine.includes(';') ? ';' : firstLine.includes('\t') ? '\t' : ','
  const rows: { cells: string[]; line: number }[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let rowLine = 1
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else {
        if (c === '\n') line++
        cell += c
      }
    } else if (c === '"') quoted = true
    else if (c === sep) {
      cells.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      cells.push(cell)
      rows.push({ cells, line: rowLine })
      cells = []
      cell = ''
      rowLine = ++line
    } else cell += c
  }
  if (cell || cells.length) {
    cells.push(cell)
    rows.push({ cells, line: rowLine })
  }
  return rows
}
