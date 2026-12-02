import { FILTER_ARGS, parseTemplate, type Filter, type Token } from './parse'

export type TemplateValue = string | number | boolean | Date | null | undefined
export type TemplateVars = Record<string, TemplateValue>

export interface RenderResult {
  output: string
  /** Variables du modèle absentes des données. */
  missing: string[]
  /** Variables présentes mais vides (cellule Excel vide, par exemple). */
  empty: string[]
}

export const DEFAULT_DATE_FORMAT = 'AAAA-MM-JJ'

export function renderTemplate(template: string | Token[], vars: TemplateVars): RenderResult {
  const tokens = typeof template === 'string' ? parseTemplate(template) : template
  const lookup = buildLookup(vars)
  const missing: string[] = []
  const empty: string[] = []
  let output = ''

  for (const token of tokens) {
    if (token.type === 'text') {
      output += token.value
      continue
    }
    const found = lookup(token.key)
    if (!found) {
      missing.push(token.key)
      continue
    }
    const formatted = formatValue(found.value, token.format)
    if (formatted === '') empty.push(token.key)
    output += applyFilters(formatted, token.filters)
  }

  return { output, missing, empty }
}

/** Recherche exacte, puis tolérante (casse, accents, espaces autour) pour coller aux en-têtes Excel. */
function buildLookup(vars: TemplateVars) {
  const loose = new Map<string, string>()
  for (const key of Object.keys(vars)) {
    const k = normalizeKey(key)
    if (!loose.has(k)) loose.set(k, key)
  }
  return (key: string): { value: TemplateValue } | undefined => {
    if (Object.hasOwn(vars, key)) return { value: vars[key] }
    const real = loose.get(normalizeKey(key))
    return real === undefined ? undefined : { value: vars[real] }
  }
}

/** Forme utilisée pour la recherche tolérante des variables. */
export function normalizeKey(key: string): string {
  return stripAccents(key.trim().toLowerCase()).replace(/\s+/g, ' ')
}

export function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '')
}

function formatValue(value: TemplateValue, format: string | undefined): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return formatDate(value, format ?? DEFAULT_DATE_FORMAT)
  // {n:001} ou {n:000} : le nombre de chiffres du format fixe la largeur.
  if (typeof value === 'number' && format && /^\d+$/.test(format)) {
    const sign = value < 0 ? '-' : ''
    return sign + String(Math.abs(Math.trunc(value))).padStart(format.length, '0')
  }
  return String(value)
}

/** Jetons : AAAA, AA, MM, JJ, HH, mm, ss. */
export function formatDate(d: Date, format: string): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return format.replace(/AAAA|AA|MM|JJ|HH|mm|ss/g, (t) => {
    switch (t) {
      case 'AAAA': return String(d.getFullYear())
      case 'AA': return String(d.getFullYear()).slice(-2)
      case 'MM': return pad(d.getMonth() + 1)
      case 'JJ': return pad(d.getDate())
      case 'HH': return pad(d.getHours())
      case 'mm': return pad(d.getMinutes())
      default: return pad(d.getSeconds())
    }
  })
}

function applyFilters(s: string, filters: Filter[]): string {
  return filters.reduce((acc, f) => {
    switch (f.name) {
      case 'maj': return acc.toLocaleUpperCase('fr')
      case 'min': return acc.toLocaleLowerCase('fr')
      case 'titre': return acc.toLocaleLowerCase('fr').replace(/(^|[\s'’-])(\p{L})/gu, (_, sep: string, l: string) => sep + l.toLocaleUpperCase('fr'))
      case 'sansaccents': return stripAccents(acc)
      case 'sansespace': return acc.trim().replace(/\s+/g, f.arg ?? FILTER_ARGS.sansespace![0])
    }
  }, s)
}
