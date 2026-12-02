import { zipSync, type Zippable } from 'fflate'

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
