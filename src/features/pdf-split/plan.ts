import type { Cell } from '@/lib/excel/read'
import { rangesForRows, type PageRange } from '@/lib/pdf/ranges'
import {
  dedupeFileNames,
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
}

export interface SplitPlan {
  items: PlanItem[]
  pagesPerFile?: number
  pagesError?: string
  templateError?: { message: string; position?: number }
  /** Variables du modèle qui ne correspondent à aucune colonne. */
  unknownVariables: string[]
  ready: boolean
}

export interface SplitPlanInput {
  /** Absent tant que le PDF n'est pas chargé : on peut déjà prévisualiser les noms. */
  pageCount?: number
  rows: Record<string, Cell>[]
  template: string
  now?: Date
}

export function buildSplitPlan({ pageCount, rows, template, now = new Date() }: SplitPlanInput): SplitPlan {
  let ranges: PageRange[] | undefined
  let pagesError: string | undefined
  if (pageCount !== undefined) {
    try {
      ranges = rangesForRows(pageCount, rows.length)
    } catch (e) {
      pagesError = (e as Error).message
    }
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

  const wanted = rendered.map((r) => `${r.base}.pdf`)
  const finalNames = tokens ? dedupeFileNames(wanted) : wanted.map(() => '')
  const items = rendered.map((r, i) => ({
    n: i + 1,
    range: r.range,
    fileName: finalNames[i],
    empty: r.empty,
    deduped: finalNames[i] !== wanted[i],
  }))

  const unknownVariables = [...unknown]
  return {
    items,
    pagesPerFile: ranges && ranges.length > 0 ? ranges[0].end - ranges[0].start + 1 : undefined,
    pagesError,
    templateError,
    unknownVariables,
    ready: ranges !== undefined && !templateError && unknownVariables.length === 0 && items.length > 0,
  }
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
