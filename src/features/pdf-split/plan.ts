import type { Cell } from '@/lib/excel/read'
import { formatPageList, matchPages, normalizeText, type PageMatch } from '@/lib/pdf/match'
import { rangesForRows, type PageRange } from '@/lib/pdf/ranges'
import {
  dedupeFileNames,
  formatDate,
  normalizeKey,
  parseTemplate,
  renderTemplate,
  sanitizeBaseName,
  TemplateSyntaxError,
  type TemplateVars,
  type Token,
} from '@/lib/template'

/** Variables fournies en plus des colonnes Excel. Une colonne du même nom a la priorité. */
export const BUILTIN_VARIABLES = [
  { key: 'n', example: '{n:001}', label: 'numéro de la ligne' },
  { key: 'pages', example: '{pages}', label: 'pages du fichier, ex. 4-6' },
  { key: 'date', example: '{date:AAAA-MM-JJ}', label: 'date du jour' },
] as const

export interface PlanItem {
  /** Numéro de la ligne dans les données, à partir de 1. */
  n: number
  range?: PageRange
  fileName: string
  /** Colonnes utilisées par le modèle mais vides sur cette ligne. */
  empty: string[]
  /** Nom modifié pour éviter un doublon. */
  deduped: boolean
  /** Mode texte : la ligne n'a été trouvée sur aucune page, aucun fichier ne sera créé. */
  notFound: boolean
}

export interface SplitPlan {
  items: PlanItem[]
  pagesPerFile?: number
  pagesError?: string
  templateError?: { message: string; position?: number }
  /** Variables du modèle qui ne correspondent à aucune colonne. */
  unknownVariables: string[]
  /** Mode texte : résultat de la recherche des lignes dans les pages. */
  match?: PageMatch
  /** Nombre de fichiers qui seront créés. */
  fileCount: number
  ready: boolean
}

/**
 * Comment les pages sont attribuées aux lignes :
 * - `egal` : à parts égales et dans l'ordre ;
 * - `texte` : chaque page va à la ligne dont les valeurs des `columns` apparaissent dans son texte.
 *   `pageTexts` est absent tant que le texte n'a pas été extrait.
 */
export type PageAssignment = { mode: 'egal' } | { mode: 'texte'; columns: string[]; pageTexts?: string[] }

export interface SplitPlanInput {
  /** Absent tant que le PDF n'est pas chargé : on peut déjà prévisualiser les noms. */
  pageCount?: number
  rows: Record<string, Cell>[]
  template: string
  assignment?: PageAssignment
  now?: Date
}

export function buildSplitPlan({
  pageCount,
  rows,
  template,
  assignment = { mode: 'egal' },
  now = new Date(),
}: SplitPlanInput): SplitPlan {
  let ranges: (PageRange | undefined)[] | undefined
  let pagesError: string | undefined
  let match: PageMatch | undefined
  if (assignment.mode === 'egal') {
    if (pageCount !== undefined) {
      try {
        ranges = rangesForRows(pageCount, rows.length)
      } catch (e) {
        pagesError = (e as Error).message
      }
    }
  } else if (assignment.columns.length === 0) {
    pagesError = 'Choisis au moins une colonne à chercher dans les pages.'
  } else if (assignment.pageTexts) {
    match = matchPages(
      assignment.pageTexts,
      rows.map((row) => assignment.columns.map((c) => cellToText(row[c]))),
    )
    pagesError = matchError(match)
    ranges = match.ranges
  }

  let tokens: Token[] | undefined
  let templateError: SplitPlan['templateError']
  if (!template.trim()) {
    templateError = { message: 'Le modèle de nom est vide.' }
  } else {
    try {
      tokens = parseTemplate(template)
    } catch (e) {
      if (!(e instanceof TemplateSyntaxError)) throw e
      templateError = { message: e.message, position: e.position }
    }
  }

  const unknown = new Set<string>()
  const rendered = rows.map((row, i) => {
    const range = ranges?.[i]
    if (!tokens) return { base: '', empty: [] as string[], range }
    const { output, missing, empty } = renderTemplate(tokens, withBuiltins(row, i + 1, range, now))
    missing.forEach((m) => unknown.add(m))
    return { base: sanitizeBaseName(output), empty, range }
  })

  // Une ligne introuvable ne crée pas de fichier : elle ne doit pas prendre son nom à une autre.
  const notFound = rendered.map((r) => match !== undefined && r.range === undefined)
  const wanted = rendered.map((r) => (tokens ? `${r.base}.pdf` : ''))
  const deduped = tokens ? dedupeFileNames(wanted.filter((_, i) => !notFound[i])) : []
  let next = 0
  const finalNames = wanted.map((name, i) => (notFound[i] || !tokens ? name : deduped[next++]))
  const items = rendered.map((r, i) => ({
    n: i + 1,
    range: r.range,
    fileName: finalNames[i],
    empty: r.empty,
    deduped: finalNames[i] !== wanted[i],
    notFound: notFound[i],
  }))

  const unknownVariables = [...unknown]
  const first = ranges?.[0]
  const fileCount = items.filter((i) => i.range).length
  return {
    items,
    pagesPerFile: assignment.mode === 'egal' && first ? first.end - first.start + 1 : undefined,
    pagesError,
    templateError,
    unknownVariables,
    match,
    fileCount,
    ready: ranges !== undefined && !pagesError && !templateError && unknownVariables.length === 0 && fileCount > 0,
  }
}

/** Ce qui empêche de découper en mode texte. Les lignes introuvables ne bloquent pas : elles sont signalées. */
function matchError(m: PageMatch): string | undefined {
  if (m.noText) return 'Ce PDF ne contient pas de texte lisible (c’est peut-être un scan). Utilise la répartition à parts égales.'
  if (m.ambiguousPages.length > 0) {
    const list = m.ambiguousPages.map((a) => `page ${a.page} (lignes ${a.rows.join(', ')})`).join(', ')
    return `Plusieurs lignes correspondent à la même page : ${list}. Ajoute une colonne à chercher pour les distinguer.`
  }
  if (m.scatteredRows.length > 0) {
    const list = m.scatteredRows.map((s) => `ligne ${s.row} (pages ${formatPageList(s.pages)})`).join(', ')
    return `Une même ligne est trouvée à plusieurs endroits du PDF : ${list}.`
  }
  if (m.ranges.every((r) => !r)) return 'Aucune ligne de l’Excel n’a été trouvée dans le texte des pages. Vérifie les colonnes choisies.'
  return undefined
}

function cellToText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return ''
  if (cell instanceof Date) return formatDate(cell, 'JJ/MM/AAAA')
  return String(cell)
}

/**
 * Colonne proposée pour le mode texte : la première dont toutes les valeurs sont remplies
 * et différentes (un matricule, un nom complet…), sinon la première colonne.
 */
export function suggestMatchColumns(columns: string[], rows: Record<string, Cell>[]): string[] {
  const unique = columns.find((c) => {
    const values = rows.map((r) => normalizeText(cellToText(r[c])))
    return values.every(Boolean) && new Set(values).size === values.length
  })
  const pick = unique ?? columns[0]
  return pick ? [pick] : []
}

function withBuiltins(row: Record<string, Cell>, n: number, range: PageRange | undefined, now: Date): TemplateVars {
  const taken = new Set(Object.keys(row).map(normalizeKey))
  const builtins: TemplateVars = {
    n,
    pages: range ? (range.start === range.end ? String(range.start) : `${range.start}-${range.end}`) : '',
    date: now,
  }
  const vars: TemplateVars = { ...row }
  for (const [key, value] of Object.entries(builtins)) {
    if (!taken.has(normalizeKey(key))) vars[key] = value
  }
  return vars
}

/** Modèle proposé quand on charge un fichier Excel : les deux premières colonnes. */
export function defaultTemplate(columns: string[]): string {
  return columns.slice(0, 2).map((c) => `{${c}}`).join(' ')
}
