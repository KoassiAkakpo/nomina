import { invoke as tauriInvoke, type InvokeArgs, type InvokeOptions } from '@tauri-apps/api/core'
import { isIgnoredFile, type ExistingEntry } from '@/lib/template'
import type { FileHost, Folder, ReadableFile } from './files'

// Version « application installée » de FileHost : les commandes Rust de src-tauri/src/files.rs.
// Rust ne connaît que les dossiers choisis par l'utilisateur (un numéro) et des chemins relatifs à
// ces dossiers. files.ts ne la prend que dans la construction Tauri : la web app ne l'embarque pas.

/** Rust renvoie ses erreurs en texte : on en fait des Error, comme partout ailleurs dans Nomina. */
export async function invoke<T = void>(cmd: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  try {
    return await tauriInvoke<T>(cmd, args, options)
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e))
  }
}

interface Entry {
  name: string
  kind: 'file' | 'directory'
  size: number
  lastModified: number
}

/** Un fichier d'un dossier ouvert : son contenu n'est lu sur le disque qu'à la demande. */
export class DiskFile implements ReadableFile {
  readonly type = ''
  private readonly root: number
  readonly path: string
  readonly name: string
  readonly size: number
  readonly lastModified: number

  constructor(root: number, path: string, name: string, size: number, lastModified: number) {
    this.root = root
    this.path = path
    this.name = name
    this.size = size
    this.lastModified = lastModified
  }

  arrayBuffer(): Promise<ArrayBuffer> {
    return invoke<ArrayBuffer>('read_file', { root: this.root, path: this.path, length: null })
  }

  /** Empreinte du contenu, calculée par Rust sur le disque : le fichier ne traverse pas l'interface. */
  sha256(): Promise<string> {
    return invoke<string>('hash_file', { root: this.root, path: this.path })
  }

  /** Les `length` premiers octets seulement. */
  readStart(length: number): Promise<ArrayBuffer> {
    return invoke<ArrayBuffer>('read_file', { root: this.root, path: this.path, length })
  }
}

const listDir = (root: number, path: string) => invoke<Entry[]>('list_dir', { root, path })

async function openFolder(root: number, name: string): Promise<Folder> {
  const files: ReadableFile[] = []
  const existing: ExistingEntry[] = []
  for (const entry of await listDir(root, '')) {
    if (entry.kind === 'file' && !isIgnoredFile(entry.name)) files.push(new DiskFile(root, entry.name, entry.name, entry.size, entry.lastModified))
    else existing.push({ path: entry.name, kind: entry.kind })
    // Comme dans le navigateur : les noms des sous-dossiers comptent pour éviter les doublons.
    if (entry.kind === 'directory' && !isIgnoredFile(entry.name)) await listNames(root, entry.name, existing)
  }
  return {
    name,
    files,
    existing,
    target: { rename: (from, to) => invoke('rename_file', { root, from, to }) },
    removeEmptyFolders: (paths) => invoke('remove_empty_folders', { root, paths }),
    reload: () => openFolder(root, name),
  }
}

async function listNames(root: number, prefix: string, out: ExistingEntry[]) {
  for (const entry of await listDir(root, prefix)) {
    const path = `${prefix}/${entry.name}`
    out.push({ path, kind: entry.kind })
    if (entry.kind === 'directory' && !isIgnoredFile(entry.name)) await listNames(root, path, out)
  }
}

export function tauriHost(): FileHost {
  return {
    async saveFile(data, fileName) {
      const bytes = new Uint8Array(await new Blob([data]).arrayBuffer())
      await invoke<boolean>('save_file', bytes, { headers: { 'x-nom': encodeURIComponent(fileName) } })
    },
    folders: {
      async pick() {
        const picked = await invoke<{ id: number; name: string } | null>('pick_folder')
        return picked ? openFolder(picked.id, picked.name) : undefined
      },
    },
  }
}
