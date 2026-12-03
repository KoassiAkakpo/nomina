// Mettre de côté les doublons trouvés : on en garde un par groupe, les autres vont dans un dossier à part.

import type { RenameOp } from '@/lib/rename/apply'
import { joinPath, placeFiles, type ExistingEntry } from '@/lib/template'

export const DUPLICATES_FOLDER = 'Doublons'

/** Indices des fichiers à écarter : tous ceux de chaque groupe, sauf celui qu'on garde (le premier par défaut). */
export function filesToSetAside(groups: number[][], keep: Record<number, number> = {}): number[] {
  return groups.flatMap((group, g) => {
    const kept = keep[g] !== undefined && group.includes(keep[g]) ? keep[g] : group[0]
    return group.filter((i) => i !== kept)
  })
}

export interface SetAsidePlan {
  /** Déplacements vers le dossier des doublons, noms dédoublonnés au besoin. */
  ops: RenameOp[]
  /** Dossier d'arrivée, avec l'orthographe d'un dossier existant s'il y en a un. */
  folder: string
  /** Le dossier est à créer (il sera supprimé à l'annulation s'il est vide). */
  newFolder: boolean
  /** Un fichier qui reste à la racine porte déjà le nom du dossier. */
  conflict?: string
}

/** `names` : fichiers du premier niveau. `existing` : tout le reste du dossier. */
export function setAsidePlan(names: string[], aside: number[], existing: ExistingEntry[]): SetAsidePlan {
  const moving = new Set(aside)
  const staying = names.filter((_, i) => !moving.has(i))
  const { placed, conflicts, newFolders } = placeFiles(
    [...staying.map((name) => ({ folders: [], name, keep: true })), ...aside.map((i) => ({ folders: [DUPLICATES_FOLDER], name: names[i] }))],
    existing,
  )
  const moved = placed.slice(staying.length)
  return {
    ops: aside.map((i, k) => ({ from: names[i], to: joinPath(moved[k].folder, moved[k].name) })),
    folder: moved[0]?.folder || DUPLICATES_FOLDER,
    newFolder: newFolders.length > 0,
    conflict: conflicts[0],
  }
}
