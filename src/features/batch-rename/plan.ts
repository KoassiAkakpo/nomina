import {
  compileTemplate,
  folderSegments,
  joinPath,
  normalizeKey,
  placeFiles,
  renderTemplate,
  sanitizeBaseName,
  splitExtension,
  type ExistingEntry,
  type TemplateVars,
  type Token,
} from '@/lib/template'
import type { PhotoInfo } from '@/lib/photo'
import { indexRows, matchingRows, type ExcelIndex, type ExcelSource } from './excel'

export interface SourceFile {
  name: string
  /** Date de modification, en millisecondes. */
  lastModified: number
}

export type SortOrder = 'nom' | 'date' | 'prise' | 'ajout'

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
  { insert: '{dateprise:AAAA-MM-JJ}', title: 'photos : date de prise de vue' },
  { insert: '{appareil}', title: 'photos : marque et modèle de l’appareil' },
] as const

/** Variables lues dans les photos : le plan attend qu'elles soient lues avant d'être prêt. */
const PHOTO_VARIABLES = ['dateprise', 'appareil']

/** Modèles prêts à l'emploi, proposés en un clic. */
export const PRESETS = [
  { label: 'Texte + numéro', template: 'Photo {n:001}' },
  { label: 'Date + numéro', template: '{datefichier:AAAA-MM-JJ} {n:001}' },
  { label: 'Nom d’origine + date', template: '{nom} {datefichier:AAAA-MM-JJ}' },
  { label: 'Prise de vue + numéro', template: '{dateprise:AAAA-MM-JJ} {n:001}' },
  { label: 'Nettoyer le nom', template: '{nom|sansaccents|min|sansespace:-}' },
] as const

/** Modèles de dossiers proposés en un clic. */
export const FOLDER_PRESETS = [
  { label: 'Année / mois', template: '{datefichier:AAAA}/{datefichier:MM}' },
  { label: 'Année', template: '{datefichier:AAAA}' },
  { label: 'Prise de vue : année / mois', template: '{dateprise:AAAA}/{dateprise:MM}' },
  { label: 'Type de fichier', template: '{ext|maj}' },
] as const

export interface RenameItem {
  /** Position du fichier dans la liste d'origine. */
  index: number
  oldName: string
  newName: string
  /** Dossier d'arrivée (« 2026/12 »), « » s'il reste à la racine. */
  folder: string
  /** Chemin d'arrivée : dossier et nouveau nom. */
  newPath: string
  empty: string[]
  deduped: boolean
  unchanged: boolean
  /** Mode Excel : le nom actuel n'est sur aucune ligne, le fichier garde son nom. */
  notInExcel?: boolean
  /** Mode Excel : le modèle ne donne rien pour cette ligne (case vide), le fichier garde son nom. */
  blank?: boolean
}

export interface RenamePlan {
  /** Dans l'ordre de numérotation. */
  items: RenameItem[]
  templateError?: { message: string; position?: number }
  /** Erreur dans le modèle de dossier. */
  folderError?: { message: string; position?: number }
  /** Dossiers qui seront créés, chacun avant ses sous-dossiers. */
  newFolders: string[]
  /** Dossiers impossibles à créer : un fichier qui reste en place porte déjà ce nom. */
  folderConflicts: string[]
  unknownVariables: string[]
  changedCount: number
  /** Le modèle utilise {dateprise} ou {appareil} et des photos sont encore en cours de lecture. */
  waitingForPhotos: boolean
  /** Mode Excel : lignes sans fichier, et noms présents sur plusieurs lignes (qui bloquent). */
  excel?: { unusedRows: { row: number; name: string }[]; duplicates: ExcelIndex['duplicates']; matchedCount: number }
  ready: boolean
}

export interface RenamePlanInput {
  files: SourceFile[]
  template: string
  options: RenameOptions
  /** Ce qui occupe déjà le dossier, hors des fichiers du lot (sous-dossiers et leur contenu compris). */
  existing?: ExistingEntry[]
  /** Ranger les fichiers dans des dossiers d'après ce modèle (« {datefichier:AAAA}/{datefichier:MM} »). Absent : pas de dossiers. */
  folderTemplate?: string
  /** Renommer d'après un fichier Excel : chaque fichier prend les colonnes de sa ligne. */
  excel?: ExcelSource
  /**
   * Métadonnées des photos, dans l'ordre de `files` : null si le fichier n'en a pas (ou n'est pas
   * une photo), undefined si elles sont en cours de lecture.
   */
  photos?: (PhotoInfo | null | undefined)[]
  now?: Date
}

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })

/** `photos` : pour le tri par date de prise de vue. Un fichier sans cette date est classé à sa date de modification. */
export function sortFiles(files: SourceFile[], sort: SortOrder, photos: PlanPhotos = []): number[] {
  const indices = files.map((_, i) => i)
  const byDate = (date: (i: number) => number) => (a: number, b: number) => date(a) - date(b) || collator.compare(files[a].name, files[b].name)
  if (sort === 'nom') indices.sort((a, b) => collator.compare(files[a].name, files[b].name))
  if (sort === 'date') indices.sort(byDate((i) => files[i].lastModified))
  if (sort === 'prise') indices.sort(byDate((i) => photos[i]?.dateprise?.getTime() ?? files[i].lastModified))
  return indices
}

type PlanPhotos = NonNullable<RenamePlanInput['photos']>

function usesPhotos(tokens: Token[] | undefined): boolean {
  return Boolean(tokens?.some((t) => t.type === 'var' && PHOTO_VARIABLES.includes(normalizeKey(t.key))))
}

export function buildRenamePlan({
  files,
  template,
  options,
  existing = [],
  folderTemplate,
  excel,
  photos = [],
  now = new Date(),
}: RenamePlanInput): RenamePlan {
  const { tokens, error: templateError } = compileTemplate(template, 'Le modèle de nom est vide.')
  const folderCompiled = folderTemplate === undefined ? undefined : compileTemplate(folderTemplate, 'Le modèle de dossier est vide.')
  const folderTokens = folderCompiled?.tokens

  const order = sortFiles(files, options.sort, photos)
  const waitingForPhotos =
    (usesPhotos(tokens) || usesPhotos(folderTokens) || options.sort === 'prise') &&
    photos.length > 0 &&
    files.some((_, i) => photos[i] === undefined)
  const unknown = new Set<string>()
  const index = excel && indexRows(excel)
  const usedRows = new Set<number>()
  // Fichiers visés par deux lignes (« rapport.pdf » et « rapport ») : ils bloquent comme des doublons.
  const conflicts: ExcelIndex['duplicates'] = []

  const rendered = order.map((fileIndex, position): Rendered => {
    const file = files[fileIndex]
    const { base, ext } = splitExtension(file.name)
    const finalExt = options.lowercaseExt ? ext.toLowerCase() : ext
    const keep = (flags: { notInExcel?: boolean; blank?: boolean } = {}): Rendered => ({
      index: fileIndex,
      wanted: file.name,
      folders: [],
      empty: [],
      keep: true,
      ...flags,
    })
    if (!tokens) return keep()

    const nom = options.search ? base.replaceAll(options.search, options.replace) : base
    const builtins: TemplateVars = {
      nom,
      ext: finalExt.slice(1),
      n: options.start + position,
      date: now,
      datefichier: new Date(file.lastModified),
      dateprise: photos[fileIndex]?.dateprise ?? null,
      appareil: photos[fileIndex]?.appareil ?? null,
    }
    let vars = builtins
    if (excel && index) {
      const rows = matchingRows(index, file.name)
      rows.forEach((r) => usedRows.add(r))
      if (rows.length > 1) conflicts.push({ name: file.name, rows: rows.map((r) => r + 1).sort((a, b) => a - b) })
      if (rows.length !== 1) return keep({ notInExcel: rows.length === 0 })
      const row = rows[0]
      vars = withColumns(builtins, excel.rows[row])
    }

    const { output, missing, empty } = renderTemplate(tokens, vars)
    missing.forEach((m) => unknown.add(m))
    // En mode Excel, une case vide ne doit pas donner « sans-nom » : le fichier garde son nom.
    const cleaned = stripExtension(output, ext)
    if (excel && !cleaned.trim()) return keep({ blank: true })
    let folders: string[] = []
    if (folderTokens) {
      const folder = renderTemplate(folderTokens, vars)
      folder.missing.forEach((m) => unknown.add(m))
      folder.empty.forEach((e) => empty.includes(e) || empty.push(e))
      folders = folderSegments(folder.output)
    }
    return { index: fileIndex, wanted: sanitizeBaseName(cleaned) + finalExt, folders, empty, keep: false }
  })

  // Les fichiers qui gardent leur nom le réservent : aucun autre ne peut le prendre.
  const placement = placeFiles(
    rendered.map((r) => ({ folders: r.folders, name: r.wanted, keep: r.keep || !tokens })),
    existing,
  )
  const items: RenameItem[] = rendered.map((r, i) => {
    const oldName = files[r.index].name
    const { folder, name: newName, deduped } = placement.placed[i]
    const newPath = joinPath(folder, newName)
    return {
      index: r.index,
      oldName,
      newName,
      folder,
      newPath,
      empty: r.empty,
      deduped,
      unchanged: newPath === oldName,
      notInExcel: r.notInExcel,
      blank: r.blank,
    }
  })

  const unknownVariables = [...unknown]
  const changedCount = items.filter((i) => !i.unchanged).length
  const excelSummary =
    excel && index
      ? {
          unusedRows: excel.rows.flatMap((row, i) => {
            const name = String(row[excel.keyColumn] ?? '').trim()
            return name && !usedRows.has(i) && !index.duplicates.some((d) => d.rows.includes(i + 1))
              ? [{ row: i + 1, name }]
              : []
          }),
          duplicates: [...index.duplicates, ...conflicts],
          matchedCount: items.filter((i) => !i.notInExcel).length,
        }
      : undefined
  return {
    items,
    templateError,
    folderError: folderCompiled?.error,
    newFolders: placement.newFolders,
    folderConflicts: placement.conflicts,
    waitingForPhotos,
    unknownVariables,
    changedCount,
    excel: excelSummary,
    ready:
      !templateError &&
      !folderCompiled?.error &&
      !waitingForPhotos &&
      placement.conflicts.length === 0 &&
      unknownVariables.length === 0 &&
      items.length > 0 &&
      (!excelSummary || (excelSummary.duplicates.length === 0 && excelSummary.matchedCount > 0)),
  }
}

interface Rendered {
  index: number
  wanted: string
  /** Dossiers d'arrivée, déjà nettoyés. */
  folders: string[]
  empty: string[]
  /** Le fichier garde son nom (absent de l'Excel, nouveau nom vide, ou modèle invalide). */
  keep: boolean
  notInExcel?: boolean
  blank?: boolean
}

/** Ajoute les colonnes de la ligne Excel. Une colonne du même nom qu'une variable intégrée a la priorité. */
function withColumns(builtins: TemplateVars, row: Record<string, unknown>): TemplateVars {
  const columns = new Set(Object.keys(row).map(normalizeKey))
  const vars: TemplateVars = { ...(row as TemplateVars) }
  for (const [key, value] of Object.entries(builtins)) {
    if (!columns.has(normalizeKey(key))) vars[key] = value
  }
  return vars
}

/** Retire l'extension d'origine si le nouveau nom la contient déjà (« Awa.jpg » dans l'Excel). */
function stripExtension(output: string, ext: string): string {
  const trimmed = output.trim()
  return ext && trimmed.toLowerCase().endsWith(ext.toLowerCase()) ? trimmed.slice(0, -ext.length) : output
}
