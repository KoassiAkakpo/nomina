// Annuler un renommage plus tard, à partir de son journal CSV : chaque fichier reprend son ancien nom.

import type { RenameOp } from '@/lib/rename/apply'
import type { ParsedLog } from '@/lib/rename/log'
import type { ExistingEntry } from '@/lib/template'

/**
 * - `ok` : le fichier est là sous son nouveau nom, il reprendra l'ancien ;
 * - `deja` : il porte déjà son ancien nom (renommage déjà annulé) ;
 * - `introuvable` : ni l'un ni l'autre n'est dans le dossier (déplacé, supprimé, ou autre dossier) ;
 * - `pris` : l'ancien nom est occupé par un autre fichier, qui ne bouge pas ;
 * - `doublon` : le journal cite ce nom sur plusieurs lignes, impossible de savoir laquelle suivre.
 */
export type UndoStatus = 'ok' | 'deja' | 'introuvable' | 'pris' | 'doublon'

export interface UndoItem {
  /** Ligne du journal. */
  line: number
  /** Nom actuel (le « nouveau nom » du journal). */
  current: string
  /** Nom à retrouver (l'« ancien nom »). */
  original: string
  status: UndoStatus
}

export interface UndoPlan {
  items: UndoItem[]
  /** Renommages à faire, du nom actuel vers l'ancien. */
  ops: RenameOp[]
  /** Dossiers d'où partent des fichiers : supprimés ensuite s'ils sont vides. */
  folders: string[]
  ready: boolean
}

export interface UndoPlanInput {
  log: ParsedLog
  /** Ce que contient le dossier : fichiers du premier niveau, et tout le reste (sous-dossiers compris). */
  files: string[]
  existing: ExistingEntry[]
}

export function buildUndoPlan({ log, files, existing }: UndoPlanInput): UndoPlan {
  const present = new Map<string, 'file' | 'directory'>()
  for (const name of files) present.set(name.toLowerCase(), 'file')
  for (const e of existing) present.set(e.path.toLowerCase(), e.kind)

  const count = (key: (op: RenameOp) => string) => {
    const seen = new Map<string, number>()
    for (const op of log.ops) seen.set(key(op), (seen.get(key(op)) ?? 0) + 1)
    return seen
  }
  const currents = count((op) => op.to.toLowerCase())
  const originals = count((op) => op.from.toLowerCase())

  const items: UndoItem[] = log.ops.map((op) => {
    const item = { line: op.line, current: op.to, original: op.from }
    if (currents.get(op.to.toLowerCase())! > 1 || originals.get(op.from.toLowerCase())! > 1) return { ...item, status: 'doublon' }
    if (present.get(op.to.toLowerCase()) === 'file') return { ...item, status: 'ok' }
    if (present.get(op.from.toLowerCase()) === 'file') return { ...item, status: 'deja' }
    return { ...item, status: 'introuvable' }
  })

  // Un ancien nom occupé n'est libre que si son occupant reprend lui aussi son ancien nom (échange, chaîne).
  // Un fichier bloqué ne libère pas sa place : on recommence jusqu'à ce que plus rien ne change.
  for (let changed = true; changed; ) {
    changed = false
    const freed = new Set(items.filter((i) => i.status === 'ok').map((i) => i.current.toLowerCase()))
    for (const item of items) {
      const key = item.original.toLowerCase()
      if (item.status === 'ok' && present.has(key) && !freed.has(key)) {
        item.status = 'pris'
        changed = true
      }
    }
  }

  const ops = items.filter((i) => i.status === 'ok').map((i) => ({ from: i.current, to: i.original }))
  const folders = new Set<string>()
  for (const { from } of ops) {
    const parts = from.split('/').slice(0, -1)
    parts.forEach((_, k) => folders.add(parts.slice(0, k + 1).join('/')))
  }
  return { items, ops, folders: [...folders], ready: ops.length > 0 }
}
