import { isIgnoredFile } from '@/lib/template'
import type { RenameTarget } from '@/lib/rename/apply'

// Parties de la File System Access API absentes des types DOM de TypeScript (non standard, Chromium seulement).
declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>
  }
  interface FileSystemFileHandle {
    move?: (newName: string) => Promise<void>
  }
}

/** Renommage sur place possible ? (Chrome et Edge sur ordinateur) */
export function supportsDirectoryAccess(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
}

export interface DirectoryListing {
  handle: FileSystemDirectoryHandle
  /** Fichiers à renommer (premier niveau, sans fichiers cachés ni système). */
  files: File[]
  /** Noms déjà pris dans le dossier par des sous-dossiers et fichiers ignorés. */
  reserved: string[]
}

/** Ouvre le sélecteur de dossier. Renvoie undefined si l'utilisateur annule. */
export async function pickDirectory(): Promise<DirectoryListing | undefined> {
  try {
    const handle = await window.showDirectoryPicker!({ mode: 'readwrite', id: 'renommage' })
    return await listDirectory(handle)
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return undefined
    throw e
  }
}

export async function listDirectory(handle: FileSystemDirectoryHandle): Promise<DirectoryListing> {
  const files: File[] = []
  const reserved: string[] = []
  for await (const [name, entry] of handle.entries()) {
    if (entry.kind === 'file' && !isIgnoredFile(name)) files.push(await entry.getFile())
    else reserved.push(name)
  }
  return { handle, files, reserved }
}

/**
 * Cible de renommage pour un dossier. Utilise move() quand le navigateur le permet, sinon
 * copie le fichier sous le nouveau nom puis supprime l'ancien (plus lent, et la date de
 * modification devient celle du renommage).
 */
export function directoryTarget(dir: FileSystemDirectoryHandle): RenameTarget {
  return {
    async rename(from, to) {
      const handle = await dir.getFileHandle(from)
      if (await exists(dir, to)) {
        // move() écraserait le fichier existant sans prévenir.
        if (from.toLowerCase() !== to.toLowerCase()) throw new Error(`« ${to} » existe déjà dans le dossier.`)
      }
      if (handle.move) {
        try {
          await handle.move(to)
          return
        } catch (e) {
          if (!(e instanceof DOMException && ['NotSupportedError', 'InvalidModificationError'].includes(e.name))) throw e
        }
      }
      await copyThenDelete(dir, handle, from, to)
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

async function copyThenDelete(dir: FileSystemDirectoryHandle, source: FileSystemFileHandle, from: string, to: string) {
  const target = await dir.getFileHandle(to, { create: true })
  const writable = await target.createWritable()
  try {
    await (await source.getFile()).stream().pipeTo(writable)
  } catch (e) {
    await dir.removeEntry(to).catch(() => {})
    throw e
  }
  await dir.removeEntry(from)
}
