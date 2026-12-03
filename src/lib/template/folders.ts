// Ranger les fichiers produits dans des dossiers, d'après un modèle comme « {date:AAAA}/{date:MM} ».

import { dedupeFileNames, sanitizeBaseName } from './filename'
import { parseTemplate, TemplateSyntaxError, type Token } from './parse'

/** Un modèle compilé, ou l'erreur à montrer (avec sa position dans le modèle). */
export type Compiled = { tokens: Token[]; error?: undefined } | { tokens?: undefined; error: { message: string; position?: number } }

export function compileTemplate(source: string, emptyMessage: string): Compiled {
  if (!source.trim()) return { error: { message: emptyMessage } }
  try {
    return { tokens: parseTemplate(source) }
  } catch (e) {
    if (!(e instanceof TemplateSyntaxError)) throw e
    return { error: { message: e.message, position: e.position } }
  }
}

/**
 * Découpe le texte d'un modèle de dossier en noms de dossiers propres. « / » et « \ » séparent les
 * niveaux. Un niveau vide (case Excel vide), « . » ou « .. » est ignoré : on ne sort jamais du dossier.
 */
export function folderSegments(output: string): string[] {
  return output
    .split(/[/\\]+/)
    .filter((segment) => /[^\s.\-–_,;]/.test(segment))
    .map((segment) => sanitizeBaseName(segment))
}

/** Ce qui existe déjà à l'arrivée, chemins relatifs séparés par « / ». */
export interface ExistingEntry {
  path: string
  kind: 'file' | 'directory'
}

export interface Placement {
  /** Dossiers voulus, du plus haut au plus profond. Vide : à la racine. */
  folders: string[]
  name: string
  /** Le fichier ne bouge pas (il garde son nom à la racine) : son nom est pris, sans dédoublonnage. */
  keep?: boolean
}

export interface Placed {
  /** Chemin du dossier, « » pour la racine. L'orthographe est celle du premier qui l'a écrit, ou du dossier existant. */
  folder: string
  name: string
  /** Nom changé pour éviter un doublon dans son dossier. */
  deduped: boolean
}

export interface PlacementResult {
  placed: Placed[]
  /** Dossiers à créer, chacun avant ses sous-dossiers. */
  newFolders: string[]
  /** Dossiers impossibles à créer : un fichier porte déjà ce nom au même endroit. */
  conflicts: string[]
}

export function joinPath(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name
}

/**
 * Range chaque fichier dans ses dossiers et dédoublonne les noms dossier par dossier. Comme sur
 * macOS et Windows, « Dakar » et « dakar » sont le même dossier : la première orthographe gagne.
 */
export function placeFiles(entries: Placement[], existing: ExistingEntry[] = []): PlacementResult {
  // Tout ce qui occupe un chemin, en minuscules : fichiers existants, fichiers qui restent, dossiers.
  const taken = new Map<string, { kind: 'file' | 'directory'; path: string }>()
  for (const e of existing) taken.set(e.path.toLowerCase(), e)
  for (const e of entries) if (e.keep) taken.set(e.name.toLowerCase(), { kind: 'file', path: e.name })

  const newFolders: string[] = []
  const conflicts = new Set<string>()
  const folderOf = entries.map((entry) => {
    if (entry.keep) return ''
    let path = ''
    for (const segment of entry.folders) {
      const wanted = joinPath(path, segment)
      const found = taken.get(wanted.toLowerCase())
      if (found?.kind === 'file') {
        conflicts.add(found.path)
        return undefined
      }
      if (!found) {
        taken.set(wanted.toLowerCase(), { kind: 'directory', path: wanted })
        newFolders.push(wanted)
      }
      path = found?.path ?? wanted
    }
    return path
  })

  // Noms déjà pris dans chaque dossier : ce qui existe, et les dossiers (un fichier ne peut pas s'appeler « 2024 » à côté du dossier « 2024 »).
  const usedIn = new Map<string, string[]>()
  for (const { path } of taken.values()) {
    const slash = path.lastIndexOf('/')
    const parent = slash < 0 ? '' : path.slice(0, slash).toLowerCase()
    usedIn.set(parent, [...(usedIn.get(parent) ?? []), path.slice(slash + 1)])
  }

  // Dédoublonnage dossier par dossier, dans l'ordre des fichiers.
  const groups = new Map<string, number[]>()
  entries.forEach((entry, i) => {
    const folder = folderOf[i]
    if (entry.keep || folder === undefined) return
    const key = folder.toLowerCase()
    groups.set(key, [...(groups.get(key) ?? []), i])
  })
  const finalNames = entries.map((e) => e.name)
  for (const [key, indices] of groups) {
    const deduped = dedupeFileNames(
      indices.map((i) => entries[i].name),
      usedIn.get(key),
    )
    indices.forEach((i, k) => (finalNames[i] = deduped[k]))
  }

  return {
    placed: entries.map((entry, i) => ({ folder: folderOf[i] ?? '', name: finalNames[i], deduped: finalNames[i] !== entry.name })),
    newFolders,
    conflicts: [...conflicts],
  }
}
