// Associe les pages d'un PDF aux lignes d'un fichier Excel d'après le texte des pages.
// Sans dépendance à pdf-lib ni pdf.js : le texte est extrait ailleurs, ici on ne fait que comparer.

import type { PageRange } from './ranges'

/**
 * Met un texte sous une forme comparable : minuscules, sans accents, et tout ce qui
 * n'est ni lettre ni chiffre devient un espace simple. « DUPONT-Martin, Élise » → « dupont martin elise ».
 */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export interface PageMatch {
  /** Pages de chaque ligne, dans l'ordre des lignes. Absent si la ligne n'a été trouvée sur aucune page. */
  ranges: (PageRange | undefined)[]
  /** Pages au début du PDF, avant la première page reconnue. Elles ne vont dans aucun fichier. */
  leadingPages?: PageRange
  /** Pages où plusieurs lignes sont reconnues avec la même force : impossible de choisir. */
  ambiguousPages: { page: number; rows: number[] }[]
  /** Lignes reconnues à plusieurs endroits du PDF, séparées par d'autres lignes. */
  scatteredRows: { row: number; pages: number[] }[]
  /** Lignes dont les colonnes de recherche sont vides : on ne peut pas les chercher. */
  blankRows: number[]
  /** Aucune page ne contient de texte (PDF scanné, par exemple). */
  noText: boolean
}

/**
 * Pour chaque page, cherche la ligne dont toutes les valeurs (`keys[ligne]`) apparaissent
 * dans le texte de la page, en mots entiers et dans n'importe quel ordre.
 *
 * Une page reconnue commence le fichier de sa ligne. Une page où rien n'est reconnu
 * prolonge le fichier précédent (la page 2 d'une attestation ne répète pas toujours le nom).
 * Si plusieurs lignes sont reconnues, celle dont les valeurs sont les plus longues gagne :
 * « Awa Diop » l'emporte sur « Diop ». À égalité, la page est signalée comme ambiguë.
 *
 * Les numéros de ligne et de page renvoyés commencent à 1.
 */
export function matchPages(pageTexts: string[], keys: string[][]): PageMatch {
  const rows = keys.map((values) => values.map(normalizeText).filter(Boolean))
  const blankRows = rows.flatMap((values, i) => (values.length === 0 ? [i + 1] : []))
  const pages = pageTexts.map((t) => ` ${normalizeText(t)} `)
  const noText = pages.every((p) => p.trim() === '')

  const ambiguousPages: PageMatch['ambiguousPages'] = []
  // Ligne attribuée à chaque page (index 0), ou -1 pour une page de suite.
  const found = pages.map((page, p) => {
    let best: number[] = []
    let bestScore = 0
    rows.forEach((values, r) => {
      if (values.length === 0 || !values.every((v) => page.includes(` ${v} `))) return
      const score = values.reduce((sum, v) => sum + v.length, 0)
      if (score > bestScore) {
        best = [r]
        bestScore = score
      } else if (score === bestScore) {
        best.push(r)
      }
    })
    if (best.length > 1) ambiguousPages.push({ page: p + 1, rows: best.map((r) => r + 1) })
    return best.length === 1 ? best[0] : -1
  })

  // Chaque page de suite rejoint la dernière ligne reconnue avant elle.
  const owner: number[] = []
  let current = -1
  for (const r of found) {
    if (r !== -1) current = r
    owner.push(current)
  }

  const first = owner.findIndex((r) => r !== -1)
  const leadingCount = first === -1 ? pages.length : first
  const leadingPages = leadingCount > 0 ? { start: 1, end: leadingCount } : undefined

  const pagesByRow = new Map<number, number[]>()
  owner.forEach((r, p) => {
    if (r === -1) return
    const list = pagesByRow.get(r) ?? []
    list.push(p + 1)
    pagesByRow.set(r, list)
  })

  const ranges: (PageRange | undefined)[] = rows.map(() => undefined)
  const scatteredRows: PageMatch['scatteredRows'] = []
  for (const [r, list] of pagesByRow) {
    const contiguous = list.every((page, i) => i === 0 || page === list[i - 1] + 1)
    if (contiguous) ranges[r] = { start: list[0], end: list[list.length - 1] }
    else scatteredRows.push({ row: r + 1, pages: list })
  }
  scatteredRows.sort((a, b) => a.row - b.row)

  return { ranges, leadingPages, ambiguousPages, scatteredRows, blankRows, noText }
}

/** Écrit une liste de pages de façon compacte : [1, 2, 3, 7, 9, 10] → « 1-3, 7, 9-10 ». */
export function formatPageList(pages: number[]): string {
  const parts: string[] = []
  let start = pages[0]
  for (let i = 1; i <= pages.length; i++) {
    if (pages[i] === pages[i - 1] + 1) continue
    const end = pages[i - 1]
    parts.push(start === end ? String(start) : `${start}-${end}`)
    start = pages[i]
  }
  return parts.join(', ')
}
