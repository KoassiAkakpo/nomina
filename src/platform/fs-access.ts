import { isIgnoredFile, type ExistingEntry } from '@/lib/template'
import type { RenameTarget } from '@/lib/rename/apply'
import type { Folder, FolderAccess } from './files'

// Version navigateur de l'accès à un dossier (File System Access API). Les outils ne l'importent
// pas : ils passent par `folderAccess` de files.ts.

// Parties de la File System Access API absentes des types DOM de TypeScript (non standard, Chromium seulement).
declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>
  }
  interface FileSystemFileHandle {
    move?: ((newName: string) => Promise<void>) & ((parent: FileSystemDirectoryHandle, newName: string) => Promise<void>)
  }
}

/** Renommage sur place possible ? (Chrome et Edge sur ordinateur) */
function supportsDirectoryAccess(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
}

export function webFolderAccess(): FolderAccess | null {
  if (!supportsDirectoryAccess()) return null
  return {
    async pick() {
      try {
        return await openFolder(await window.showDirectoryPicker!({ mode: 'readwrite', id: 'renommage' }))
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return undefined
        throw e
      }
    },
  }
}

async function openFolder(handle: FileSystemDirectoryHandle): Promise<Folder> {
  const { files, existing } = await listDirectory(handle)
  return {
    name: handle.name,
    files,
    existing,
    target: directoryTarget(handle),
    removeEmptyFolders: (paths) => removeEmptyFolders(handle, paths),
    reload: () => openFolder(handle),
  }
}

async function listDirectory(handle: FileSystemDirectoryHandle): Promise<{ files: File[]; existing: ExistingEntry[] }> {
  const files: File[] = []
  const existing: ExistingEntry[] = []
  for await (const [name, entry] of handle.entries()) {
    if (entry.kind === 'file' && !isIgnoredFile(name)) files.push(await entry.getFile())
    else existing.push({ path: name, kind: entry.kind })
    // Le contenu des sous-dossiers compte pour éviter les doublons quand on y range des fichiers.
    if (entry.kind === 'directory' && !isIgnoredFile(name)) await listNames(entry, name, existing)
  }
  return { files, existing }
}

/** Noms seulement (sans ouvrir les fichiers), sous-dossiers compris, sauf les dossiers cachés. */
async function listNames(dir: FileSystemDirectoryHandle, prefix: string, out: ExistingEntry[]) {
  for await (const [name, entry] of dir.entries()) {
    const path = `${prefix}/${name}`
    out.push({ path, kind: entry.kind })
    if (entry.kind === 'directory' && !isIgnoredFile(name)) await listNames(entry, path, out)
  }
}

/** Sépare « 2026/12/photo.jpg » en dossiers et nom. */
function splitPath(path: string): { folders: string[]; name: string } {
  const parts = path.split('/')
  return { folders: parts.slice(0, -1), name: parts[parts.length - 1] }
}

async function resolveFolder(root: FileSystemDirectoryHandle, folders: string[], create: boolean): Promise<FileSystemDirectoryHandle> {
  let dir = root
  for (const folder of folders) dir = await dir.getDirectoryHandle(folder, { create })
  return dir
}

/**
 * Supprime les dossiers s'ils sont vides, les plus profonds d'abord (après une annulation, par exemple).
 * Un dossier qui contient encore quelque chose est laissé en place.
 */
async function removeEmptyFolders(root: FileSystemDirectoryHandle, folders: string[]) {
  for (const path of [...folders].sort((a, b) => b.split('/').length - a.split('/').length)) {
    const { folders: parents, name } = splitPath(path)
    try {
      await (await resolveFolder(root, parents, false)).removeEntry(name)
    } catch {
      // Pas vide, ou déjà supprimé.
    }
  }
}

/**
 * Cible de renommage pour un dossier. Les noms sont des chemins relatifs (« 2026/12/photo.jpg ») :
 * les sous-dossiers d'arrivée sont créés au besoin. Utilise move() quand le navigateur le permet,
 * sinon copie le fichier sous le nouveau nom puis supprime l'ancien (plus lent, et la date de
 * modification devient celle du renommage).
 */
function directoryTarget(root: FileSystemDirectoryHandle): RenameTarget {
  return {
    async rename(from, to) {
      const source = splitPath(from)
      const target = splitPath(to)
      const fromDir = await resolveFolder(root, source.folders, false)
      const toDir = await resolveFolder(root, target.folders, true)
      const handle = await fromDir.getFileHandle(source.name)
      const sameFolder = from.toLowerCase().slice(0, -source.name.length) === to.toLowerCase().slice(0, -target.name.length)
      if (await exists(toDir, target.name)) {
        // move() écraserait le fichier existant sans prévenir.
        if (!sameFolder || source.name.toLowerCase() !== target.name.toLowerCase()) throw new Error(`« ${to} » existe déjà dans le dossier.`)
      }
      if (handle.move) {
        try {
          await (sameFolder ? handle.move(target.name) : handle.move(toDir, target.name))
          return
        } catch (e) {
          if (!(e instanceof DOMException && ['NotSupportedError', 'InvalidModificationError'].includes(e.name))) throw e
        }
      }
      await copyThenDelete(fromDir, handle, source.name, toDir, target.name)
    },
  }
}

async function exists(dir: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name)
    return true
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') return false
    if (e instanceof DOMException && e.name === 'TypeMismatchError') return true // un sous-dossier porte ce nom
    throw e
  }
}

async function copyThenDelete(
  fromDir: FileSystemDirectoryHandle,
  source: FileSystemFileHandle,
  from: string,
  toDir: FileSystemDirectoryHandle,
  to: string,
) {
  const target = await toDir.getFileHandle(to, { create: true })
  const writable = await target.createWritable()
  try {
    await (await source.getFile()).stream().pipeTo(writable)
  } catch (e) {
    await toDir.removeEntry(to).catch(() => {})
    throw e
  }
  await fromDir.removeEntry(from)
}
