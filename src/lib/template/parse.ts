/**
 * Syntaxe des modèles de noms :
 *   texte libre
 *   {Variable}                    valeur de la variable
 *   {Variable:format}             format (date : AAAA-MM-JJ, nombre : 001 = 3 chiffres)
 *   {Variable|filtre|filtre}      filtres appliqués dans l'ordre
 *   {Variable|filtre:paramètre}   filtre avec paramètre, ex. {Nom|sansespace:-}
 *   {{ et }}                      accolades littérales
 */

export const FILTERS = ['maj', 'min', 'titre', 'sansaccents', 'sansespace'] as const
export type FilterName = (typeof FILTERS)[number]

/** Paramètres acceptés par les filtres qui en ont un. Le premier est la valeur par défaut. */
export const FILTER_ARGS: Partial<Record<FilterName, readonly string[]>> = {
  sansespace: ['_', '-'],
}

export interface Filter {
  name: FilterName
  arg?: string
}

export type Token =
  | { type: 'text'; value: string }
  | { type: 'var'; key: string; format?: string; filters: Filter[] }

export class TemplateSyntaxError extends Error {
  readonly position: number
  constructor(message: string, position: number) {
    super(message)
    this.name = 'TemplateSyntaxError'
    this.position = position
  }
}

export function parseTemplate(source: string): Token[] {
  const tokens: Token[] = []
  let text = ''
  let i = 0

  const flushText = () => {
    if (text) tokens.push({ type: 'text', value: text })
    text = ''
  }

  while (i < source.length) {
    const ch = source[i]
    const next = source[i + 1]

    if (ch === '{' && next === '{') {
      text += '{'
      i += 2
    } else if (ch === '}' && next === '}') {
      text += '}'
      i += 2
    } else if (ch === '}') {
      throw new TemplateSyntaxError('Accolade fermante « } » sans accolade ouvrante. Écris « }} » pour une accolade littérale.', i)
    } else if (ch === '{') {
      const close = source.indexOf('}', i + 1)
      if (close === -1) {
        throw new TemplateSyntaxError('Accolade « { » jamais refermée.', i)
      }
      flushText()
      tokens.push(parseVariable(source.slice(i + 1, close), i))
      i = close + 1
    } else {
      text += ch
      i += 1
    }
  }

  flushText()
  return tokens
}

function parseVariable(inner: string, position: number): Token {
  if (inner.includes('{')) {
    throw new TemplateSyntaxError('Accolade « { » à l’intérieur d’une variable.', position)
  }
  const [head, ...filterParts] = inner.split('|')
  const colon = head.indexOf(':')
  const key = (colon === -1 ? head : head.slice(0, colon)).trim()
  const format = colon === -1 ? undefined : head.slice(colon + 1).trim() || undefined

  if (!key) throw new TemplateSyntaxError('Variable vide « {} ».', position)

  const filters = filterParts.map((raw) => parseFilter(raw, position))

  return { type: 'var', key, format, filters }
}

function parseFilter(raw: string, position: number): Filter {
  const colon = raw.indexOf(':')
  const name = (colon === -1 ? raw : raw.slice(0, colon)).trim().toLowerCase()
  const arg = colon === -1 ? undefined : raw.slice(colon + 1).trim()

  if (!(FILTERS as readonly string[]).includes(name)) {
    throw new TemplateSyntaxError(`Filtre inconnu « ${raw.trim()} ». Filtres possibles : ${FILTERS.join(', ')}.`, position)
  }
  const allowed = FILTER_ARGS[name as FilterName]
  if (arg === undefined) return { name: name as FilterName }
  if (!allowed) throw new TemplateSyntaxError(`Le filtre « ${name} » ne prend pas de paramètre.`, position)
  if (!allowed.includes(arg)) {
    throw new TemplateSyntaxError(`Paramètre « ${arg} » invalide pour « ${name} ». Valeurs possibles : ${allowed.join(' ou ')}.`, position)
  }
  return { name: name as FilterName, arg }
}
