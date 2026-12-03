import { Zip, ZipPassThrough, zipSync, type Zippable } from 'fflate'

export interface OutputFile {
  name: string
  data: Uint8Array
}

/** Regroupe les fichiers dans un ZIP. Sans compression : PDF et images le sont déjà, et c'est bien plus rapide. */
export function zipFiles(files: OutputFile[]): Uint8Array {
  const entries: Zippable = {}
  for (const f of files) entries[f.name] = [f.data, { level: 0 }]
  return zipSync(entries)
}

export interface LazyEntry {
  name: string
  /** Lu au dernier moment, un fichier à la fois. null : le fichier est laissé de côté (illisible, par exemple). */
  read: () => Promise<Uint8Array | null>
}

/**
 * ZIP construit fichier par fichier : un seul fichier source est en mémoire à la fois.
 * Renvoie les morceaux du ZIP, à assembler par exemple dans un Blob (que le navigateur peut garder sur disque).
 */
export async function zipLazy(entries: LazyEntry[], onProgress?: (done: number, total: number) => void): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = []
  let failure: Error | null = null
  const zip = new Zip((err, chunk) => {
    if (err) failure = err
    else chunks.push(chunk)
  })

  for (const [i, entry] of entries.entries()) {
    const data = await entry.read()
    if (data) {
      const file = new ZipPassThrough(entry.name)
      zip.add(file)
      file.push(data, true)
    }
    if (failure) throw failure
    onProgress?.(i + 1, entries.length)
  }
  zip.end()
  if (failure) throw failure
  return chunks
}
