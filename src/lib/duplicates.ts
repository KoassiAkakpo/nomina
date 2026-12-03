// Trouver les fichiers au contenu identique, quel que soit leur nom.

export interface FileInfo {
  name: string
  size: number
  /** Date de modification, en millisecondes. */
  lastModified: number
}

export interface DuplicateSearch {
  /** Groupes de fichiers identiques (indices), le plus ancien d'abord : c'est celui qu'on propose de garder. */
  groups: number[][]
  /** Fichiers lus pour comparer leur contenu (ceux qui ont la même taille qu'un autre). */
  read: number
}

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })

/**
 * Compare les fichiers par taille, puis par empreinte du contenu, mais seulement ceux qui ont la
 * même taille qu'un autre : un fichier de taille unique n'a pas de doublon, inutile de le lire.
 * `digest` lit un fichier et renvoie son empreinte. Les fichiers vides ne comptent pas.
 */
export async function findDuplicates(
  files: FileInfo[],
  digest: (index: number) => Promise<string>,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<DuplicateSearch> {
  const bySize = new Map<number, number[]>()
  files.forEach((f, i) => {
    if (f.size > 0) bySize.set(f.size, [...(bySize.get(f.size) ?? []), i])
  })
  const candidates = [...bySize.values()].filter((g) => g.length > 1).flat()

  const byHash = new Map<string, number[]>()
  for (const [k, i] of candidates.entries()) {
    signal?.throwIfAborted()
    const key = `${files[i].size}:${await digest(i)}`
    byHash.set(key, [...(byHash.get(key) ?? []), i])
    onProgress?.(k + 1, candidates.length)
  }

  const oldestFirst = (a: number, b: number) => files[a].lastModified - files[b].lastModified || collator.compare(files[a].name, files[b].name)
  const groups = [...byHash.values()]
    .filter((g) => g.length > 1)
    .map((g) => g.sort(oldestFirst))
    .sort((a, b) => collator.compare(files[a[0]].name, files[b[0]].name))
  return { groups, read: candidates.length }
}

/** Empreinte SHA-256 en hexadécimal. */
export async function sha256(data: BufferSource): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')
}
