import type { Cell } from '@/lib/excel/read'
import { formatPageList, matchPages, normalizeText, type PageMatch } from '@/lib/pdf/match'
import { rangesFromBookmarks, type Bookmark, type BookmarkSplit } from '@/lib/pdf/bookmarks'
import { rangesEvery, rangesForRows, type PageRange } from '@/lib/pdf/ranges'
import {
  compileTemplate,
  folderSegments,
  formatDate,
  joinPath,
  normalizeKey,
  placeFiles,
  renderTemplate,
  sanitizeBaseName,
  type TemplateVars,
} from '@/lib/template'

/** Variables fournies en plus des colonnes Excel. Une colonne du même nom a la priorité. */
export const BUILTIN_VARIABLES = [
  { key: 'n', example: '{n:001}', label: 'numéro de la ligne' },
  { key: 'pages', example: '{pages}', label: 'pages du fichier, ex. 4-6' },
  { key: 'date', example: '{date:AAAA-MM-JJ}', label: 'date du jour' },
] as const

/** Variables des découpes sans Excel (toutes les N pages, par signet). */
export const PAGES_VARIABLES = [
  { key: 'nom', example: '{nom}', label: 'nom du PDF, sans extension' },
  { key: 'n', example: '{n:01}', label: 'numéro du fichier' },
  { key: 'pages', example: '{pages}', label: 'pages du fichier, ex. 4-6' },
  { key: 'date', example: '{date:AAAA-MM-JJ}', label: 'date du jour' },
] as const

export const BOOKMARK_VARIABLES = [{ key: 'signet', example: '{signet}', label: 'titre du signet' }, ...PAGES_VARIABLES] as const

export interface PlanItem {
  /** Numéro de la ligne dans les données, à partir de 1. */
  n: number
  range?: PageRange
  fileName: string
  /** Dossier dans le ZIP (« Finances/2026 »), « » à la racine. */
  folder: string
  /** Chemin dans le ZIP : dossier et nom. */
  path: string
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
  folderError?: { message: string; position?: number }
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
 *   `pageTexts` est absent tant que le texte n'a pas été extrait ;
 * - `fixe` : une plage par ligne, calculée à l'avance (toutes les N pages, signets). `error` bloque la découpe.
 */
export type PageAssignment =
  | { mode: 'egal' }
  | { mode: 'texte'; columns: string[]; pageTexts?: string[] }
  | { mode: 'fixe'; ranges: PageRange[]; error?: string }

export interface SplitPlanInput {
  /** Absent tant que le PDF n'est pas chargé : on peut déjà prévisualiser les noms. */
  pageCount?: number
  rows: Record<string, Cell>[]
  template: string
  assignment?: PageAssignment
  /** Ranger les fichiers dans des dossiers d'après ce modèle. Absent : tout à la racine du ZIP. */
  folderTemplate?: string
  now?: Date
}

export function buildSplitPlan({
  pageCount,
  rows,
  template,
  assignment = { mode: 'egal' },
  folderTemplate,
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
  } else if (assignment.mode === 'fixe') {
    ranges = assignment.ranges
    pagesError = assignment.error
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

  const { tokens, error: templateError } = compileTemplate(template, 'Le modèle de nom est vide.')
  const folderCompiled = folderTemplate === undefined ? undefined : compileTemplate(folderTemplate, 'Le modèle de dossier est vide.')

  const unknown = new Set<string>()
  const rendered = rows.map((row, i) => {
    const range = ranges?.[i]
    if (!tokens) return { base: '', folders: [] as string[], empty: [] as string[], range }
    const vars = withBuiltins(row, i + 1, range, now)
    const { output, missing, empty } = renderTemplate(tokens, vars)
    missing.forEach((m) => unknown.add(m))
    let folders: string[] = []
    if (folderCompiled?.tokens) {
      const folder = renderTemplate(folderCompiled.tokens, vars)
      folder.missing.forEach((m) => unknown.add(m))
      folder.empty.forEach((e) => empty.includes(e) || empty.push(e))
      folders = folderSegments(folder.output)
    }
    return { base: sanitizeBaseName(output), folders, empty, range }
  })

  // Une ligne introuvable ne crée pas de fichier : elle ne doit pas prendre son nom à une autre.
  const notFound = rendered.map((r) => match !== undefined && r.range === undefined)
  const wanted = rendered.map((r) => (tokens ? `${r.base}.pdf` : ''))
  const created = rendered.flatMap((_, i) => (tokens && !notFound[i] ? [i] : []))
  const { placed } = placeFiles(created.map((i) => ({ folders: rendered[i].folders, name: wanted[i] })))
  const items = rendered.map((r, i) => {
    const k = created.indexOf(i)
    const folder = k < 0 ? '' : placed[k].folder
    const fileName = k < 0 ? wanted[i] : placed[k].name
    return {
      n: i + 1,
      range: r.range,
      fileName,
      folder,
      path: joinPath(folder, fileName),
      empty: r.empty,
      deduped: fileName !== wanted[i],
      notFound: notFound[i],
    }
  })

  const unknownVariables = [...unknown]
  const first = ranges?.[0]
  const fileCount = items.filter((i) => i.range).length
  return {
    items,
    pagesPerFile: assignment.mode === 'egal' && first ? first.end - first.start + 1 : undefined,
    pagesError,
    templateError,
    folderError: folderCompiled?.error,
    unknownVariables,
    match,
    fileCount,
    ready: ranges !== undefined && !pagesError && !templateError && !folderCompiled?.error && unknownVariables.length === 0 && fileCount > 0,
  }
}

/** Ce qui empêche de découper en mode texte. Les lignes introuvables ne bloquent pas : elles sont signalées. */
function matchError(m: PageMatch): string | undefined {
  if (m.noText) return 'Ce PDF ne contient pas de texte lisible. Si c’est un scan, fais reconnaître son texte (bouton ci-dessus), ou utilise la répartition à parts égales.'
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

/** Lignes et plages d'une découpe sans Excel, à passer à `buildSplitPlan()`. */
export interface FixedSplit {
  rows: Record<string, Cell>[]
  assignment: PageAssignment
  /** Découpe par signets : détail des signets retenus ou écartés. */
  split?: BookmarkSplit
}

/** Un fichier toutes les `size` pages. */
export function everyNPages(pdfName: string, pageCount: number, size: number): FixedSplit {
  try {
    const ranges = rangesEvery(pageCount, size)
    return { rows: ranges.map(() => ({ nom: pdfName })), assignment: { mode: 'fixe', ranges } }
  } catch (e) {
    return { rows: [], assignment: { mode: 'fixe', ranges: [], error: (e as Error).message } }
  }
}

/** Un fichier par signet, jusqu'au niveau `level`. */
export function byBookmarks(pdfName: string, pageCount: number, bookmarks: Bookmark[], level: number): FixedSplit & { split: BookmarkSplit } {
  const split = rangesFromBookmarks(pageCount, bookmarks, level)
  const error =
    bookmarks.length === 0
      ? 'Ce PDF n’a pas de signets. Découpe-le plutôt toutes les N pages.'
      : split.sections.length === 0
        ? 'Aucun signet ne vise une page de ce PDF.'
        : undefined
  return {
    rows: split.sections.map((s) => ({ signet: s.title, nom: pdfName })),
    assignment: { mode: 'fixe', ranges: split.sections.map((s) => s.range), error },
    split,
  }
}

export const DEFAULT_PAGES_TEMPLATE = '{nom} p{pages}'

/** « {n:00} {signet} », avec assez de chiffres pour que les fichiers restent dans l'ordre. */
export function defaultBookmarkTemplate(count: number): string {
  return `{n:${'0'.repeat(Math.max(2, String(count).length))}} {signet}`
}

/** Modèle proposé quand on charge un fichier Excel : les deux premières colonnes. */
export function defaultTemplate(columns: string[]): string {
  return columns.slice(0, 2).map((c) => `{${c}}`).join(' ')
}
