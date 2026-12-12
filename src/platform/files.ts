import { sha256 } from '@/lib/duplicates'
import type { Cell } from '@/lib/excel/read'
import type { RenameTarget } from '@/lib/rename/apply'
import type { ExistingEntry } from '@/lib/template'
import { isTauri } from '@tauri-apps/api/core'
import { downloadBlob } from './download'
import { webFolderAccess } from './fs-access'
import { tauriHost } from './tauri-files'

// Ce que Nomina demande à son environnement pour écrire des fichiers et travailler dans un dossier.
// Les outils passent toujours par ici, jamais par une API du navigateur directement : l'application
// installée (Tauri, v2) fournira sa propre version de `FileHost` (fenêtre « Enregistrer sous »,
// renommage par Rust), choisie au moment de la construction pour que la web app ne l'embarque pas.

/**
 * Un fichier qu'on peut lire : un `File` du navigateur, ou, dans l'application installée, un
 * fichier d'un dossier ouvert, lu sur le disque à la demande (`readStart()` pour le début seulement).
 */
export interface ReadableFile {
  readonly name: string
  readonly size: number
  /** Date de modification, en millisecondes. */
  readonly lastModified: number
  readonly type: string
  arrayBuffer(): Promise<ArrayBuffer>
  readStart?(length: number): Promise<ArrayBuffer>
  /** Empreinte SHA-256 calculée sans passer le contenu à l'interface (Rust, dans l'application). */
  sha256?(): Promise<string>
}

/** Empreinte SHA-256 du contenu, en hexadécimal, pour comparer des fichiers. */
export async function fileDigest(file: ReadableFile): Promise<string> {
  return file.sha256 ? file.sha256() : sha256(await file.arrayBuffer())
}

/** Les `length` premiers octets d'un fichier (tout le fichier s'il est plus court). */
export function readStart(file: ReadableFile, length: number): Promise<ArrayBuffer> {
  if (file instanceof Blob) return file.slice(0, length).arrayBuffer()
  return file.readStart ? file.readStart(length) : file.arrayBuffer()
}

/** Un dossier ouvert pour y renommer des fichiers sur place. */
export interface Folder {
  /** Nom du dossier, pour l'afficher. */
  name: string
  /** Fichiers à renommer : le premier niveau, sans fichiers cachés ni système. */
  files: ReadableFile[]
  /** Tout le reste (sous-dossiers et leur contenu, fichiers cachés et système), pour éviter les doublons. */
  existing: ExistingEntry[]
  /** Renomme ou déplace un fichier, chemins relatifs au dossier (« 2026/12/photo.jpg »). */
  target: RenameTarget
  /** Supprime ces dossiers s'ils sont vides, les plus profonds d'abord. */
  removeEmptyFolders(paths: string[]): Promise<void>
  /** Relit le dossier tel qu'il est maintenant. */
  reload(): Promise<Folder>
}

export interface FolderAccess {
  /** Demande un dossier à l'utilisateur. undefined s'il annule. */
  pick(): Promise<Folder | undefined>
}

export interface FileHost {
  /** Enregistre un fichier produit par Nomina : un téléchargement dans le navigateur, « Enregistrer sous » dans l'application. */
  saveFile(data: BlobPart, fileName: string, type: string): Promise<void>
  /** Renommer sur place dans un dossier, ou null quand l'environnement ne le permet pas. */
  folders: FolderAccess | null
}

const webHost: FileHost = {
  saveFile: async (data, fileName, type) => downloadBlob(data, fileName, type),
  folders: webFolderAccess(),
}

// Dans la construction Tauri seulement (la condition est fausse à la construction de la web app, qui
// n'embarque donc pas tauri-files.ts). isTauri() : la même construction sert aussi aux tests e2e
// dans un navigateur ordinaire, qui gardent alors la version web.
export const fileHost: FileHost = import.meta.env.TAURI_ENV_PLATFORM && isTauri() ? tauriHost() : webHost

/**
 * true dans l'application installée : on enregistre par une fenêtre « Enregistrer sous » au lieu de
 * télécharger. (Faux dans les tests e2e de la construction Tauri, qui gardent la version web.)
 */
export const savesWithDialog = fileHost !== webHost

/** Le verbe « télécharger » d'un libellé, ou « enregistrer » dans l'application (même accord, même majuscule). */
export function saveWord(word: 'Télécharger' | 'télécharger' | 'téléchargé' | 'télécharges' | 'télécharge'): string {
  if (!savesWithDialog) return word
  return word.replace('Télécharg', 'Enregistr').replace('télécharg', 'enregistr')
}

/**
 * Libellé d'un bouton qui enregistre : écrit avec « Télécharger » (« Télécharger le ZIP »), il
 * devient « Enregistrer le ZIP… » dans l'application, les points de suspension annonçant la fenêtre.
 */
export function saveLabel(label: string): string {
  if (!savesWithDialog) return label
  return `${label.replace(/^Télécharger/, 'Enregistrer').replace(/ et télécharger /, ' et enregistrer ')}…`
}

export const saveFile = (data: BlobPart, fileName: string, type: string) => fileHost.saveFile(data, fileName, type)

/** Renommer sur place dans un dossier, ou null si impossible (navigateur autre que Chrome et Edge sur ordinateur). Toujours possible dans l'application. */
export const folderAccess = fileHost.folders

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Enregistre un tableau en classeur Excel. SheetJS n'est chargé qu'à ce moment-là. */
export async function saveWorkbook(grid: Cell[][], fileName: string, sheetName = 'Récapitulatif') {
  const { writeWorkbook } = await import('@/lib/excel/write')
  await saveFile(writeWorkbook(sheetName, grid) as Uint8Array<ArrayBuffer>, fileName, XLSX_TYPE)
}
