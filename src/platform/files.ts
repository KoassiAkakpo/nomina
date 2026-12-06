import type { Cell } from '@/lib/excel/read'
import type { RenameTarget } from '@/lib/rename/apply'
import type { ExistingEntry } from '@/lib/template'
import { downloadBlob } from './download'
import { webFolderAccess } from './fs-access'

// Ce que Nomina demande à son environnement pour écrire des fichiers et travailler dans un dossier.
// Les outils passent toujours par ici, jamais par une API du navigateur directement : l'application
// installée (Tauri, v2) fournira sa propre version de `FileHost` (fenêtre « Enregistrer sous »,
// renommage par Rust), choisie au moment de la construction pour que la web app ne l'embarque pas.

/** Un dossier ouvert pour y renommer des fichiers sur place. */
export interface Folder {
  /** Nom du dossier, pour l'afficher. */
  name: string
  /** Fichiers à renommer : le premier niveau, sans fichiers cachés ni système. */
  files: File[]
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
  /** Enregistre un fichier produit par Nomina : un téléchargement dans le navigateur. */
  saveFile(data: BlobPart, fileName: string, type: string): Promise<void>
  /** Renommer sur place dans un dossier, ou null quand l'environnement ne le permet pas. */
  folders: FolderAccess | null
}

const webHost: FileHost = {
  saveFile: async (data, fileName, type) => downloadBlob(data, fileName, type),
  folders: webFolderAccess(),
}

export const fileHost: FileHost = webHost

export const saveFile = (data: BlobPart, fileName: string, type: string) => fileHost.saveFile(data, fileName, type)

/** Renommer sur place dans un dossier, ou null si impossible (navigateur autre que Chrome et Edge sur ordinateur). */
export const folderAccess = fileHost.folders

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Enregistre un tableau en classeur Excel. SheetJS n'est chargé qu'à ce moment-là. */
export async function saveWorkbook(grid: Cell[][], fileName: string, sheetName = 'Récapitulatif') {
  const { writeWorkbook } = await import('@/lib/excel/write')
  await saveFile(writeWorkbook(sheetName, grid) as Uint8Array<ArrayBuffer>, fileName, XLSX_TYPE)
}
