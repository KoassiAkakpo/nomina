import {
  dedupeFileNames,
  parseTemplate,
  renderTemplate,
  sanitizeBaseName,
  splitExtension,
  TemplateSyntaxError,
  type Token,
} from '@/lib/template'

export interface SourceFile {
  name: string
  /** Date de modification, en millisecondes. */
  lastModified: number
}

export type SortOrder = 'nom' | 'date' | 'ajout'

export interface RenameOptions {
  /** Premier numéro de {n}. */
  start: number
  sort: SortOrder
  /** Texte à remplacer dans {nom}. Vide : pas de remplacement. */
  search: string
  replace: string
  lowercaseExt: boolean
}

export const DEFAULT_OPTIONS: RenameOptions = { start: 1, sort: 'nom', search: '', replace: '', lowercaseExt: false }

export const BUILTIN_VARIABLES = [
  { insert: '{nom}', title: 'nom d’origine, sans l’extension' },
  { insert: '{n:001}', title: 'numéro, sur 3 chiffres' },
  { insert: '{date:AAAA-MM-JJ}', title: 'date du jour' },
  { insert: '{datefichier:AAAA-MM-JJ}', title: 'date de modification du fichier' },
  { insert: '{ext}', title: 'extension d’origine, sans le point' },
] as const

/** Modèles prêts à l'emploi, proposés en un clic. */
export const PRESETS = [
  { label: 'Texte + numéro', template: 'Photo {n:001}' },
  { label: 'Date + numéro', template: '{datefichier:AAAA-MM-JJ} {n:001}' },
  { label: 'Nom d’origine + date', template: '{nom} {datefichier:AAAA-MM-JJ}' },
  { label: 'Nettoyer le nom', template: '{nom|sansaccents|min|sansespace:-}' },
] as const

export interface RenameItem {
  /** Position du fichier dans la liste d'origine. */
  index: number
  oldName: string
  newName: string
  empty: string[]
  deduped: boolean
  unchanged: boolean
}

export interface RenamePlan {
  /** Dans l'ordre de numérotation. */
  items: RenameItem[]
  templateError?: { message: string; position?: number }
  unknownVariables: string[]
  changedCount: number
  ready: boolean
}

export interface RenamePlanInput {
  files: SourceFile[]
  template: string
  options: RenameOptions
  /** Noms déjà pris dans le dossier par des fichiers hors du lot. */
  reserved?: string[]
  now?: Date
}

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })

export function sortFiles(files: SourceFile[], sort: SortOrder): number[] {
  const indices = files.map((_, i) => i)
  if (sort === 'nom') indices.sort((a, b) => collator.compare(files[a].name, files[b].name))
  if (sort === 'date') indices.sort((a, b) => files[a].lastModified - files[b].lastModified || collator.compare(files[a].name, files[b].name))
  return indices
}

export function buildRenamePlan({ files, template, options, reserved = [], now = new Date() }: RenamePlanInput): RenamePlan {
  let tokens: Token[] | undefined
  let templateError: RenamePlan['templateError']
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

  const order = sortFiles(files, options.sort)
  const unknown = new Set<string>()

  const rendered = order.map((index, position) => {
    const file = files[index]
    const { base, ext } = splitExtension(file.name)
    const finalExt = options.lowercaseExt ? ext.toLowerCase() : ext
    if (!tokens) return { index, wanted: file.name, empty: [] as string[] }
    const nom = options.search ? base.replaceAll(options.search, options.replace) : base
    const { output, missing, empty } = renderTemplate(tokens, {
      nom,
      ext: finalExt.slice(1),
      n: options.start + position,
      date: now,
      datefichier: new Date(file.lastModified),
    })
    missing.forEach((m) => unknown.add(m))
    return { index, wanted: sanitizeBaseName(output) + finalExt, empty }
  })

  const finalNames = tokens ? dedupeFileNames(rendered.map((r) => r.wanted), reserved) : rendered.map((r) => r.wanted)
  const items = rendered.map((r, i) => {
    const oldName = files[r.index].name
    return {
      index: r.index,
      oldName,
      newName: finalNames[i],
      empty: r.empty,
      deduped: finalNames[i] !== r.wanted,
      unchanged: finalNames[i] === oldName,
    }
  })

  const unknownVariables = [...unknown]
  const changedCount = items.filter((i) => !i.unchanged).length
  return {
    items,
    templateError,
    unknownVariables,
    changedCount,
    ready: !templateError && unknownVariables.length === 0 && items.length > 0,
  }
}
