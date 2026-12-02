/**
 * Application d'un lot de renommages sur un dossier, indépendante de l'API du navigateur.
 *
 * Deux passes : chaque fichier prend d'abord un nom temporaire, puis son nom final. Ça gère les
 * échanges (a → b et b → a), les chaînes (a → b, b → c) et les changements de casse seule sur
 * les systèmes de fichiers insensibles à la casse. Si une étape échoue, on remet tout en place.
 */

export interface RenameOp {
  from: string
  to: string
}

/** Ce qu'il faut savoir faire sur le dossier cible. */
export interface RenameTarget {
  rename(from: string, to: string): Promise<void>
}

export class RenameError extends Error {
  /** true si tous les fichiers ont retrouvé leur nom d'origine. */
  readonly rolledBack: boolean
  /** Fichiers restés sous un nom temporaire ou intermédiaire, si le retour en arrière a échoué. */
  readonly stranded: { original: string; current: string }[]

  constructor(cause: unknown, rolledBack: boolean, stranded: { original: string; current: string }[]) {
    const reason = cause instanceof Error ? cause.message : String(cause)
    super(
      rolledBack
        ? `Le renommage a échoué (${reason}). Rien n’a été modifié : tous les fichiers ont gardé leur nom d’origine.`
        : `Le renommage a échoué (${reason}) et ${stranded.length} fichier(s) n’ont pas pu reprendre leur nom d’origine.`,
      { cause },
    )
    this.name = 'RenameError'
    this.rolledBack = rolledBack
    this.stranded = stranded
  }
}

export interface ApplyOptions {
  onProgress?: (done: number, total: number) => void
  /** Préfixe des noms temporaires. Doit être unique pour ce lot. */
  tempPrefix?: string
}

/** Retire les opérations sans effet et vérifie qu'il n'y a ni source ni destination en double. */
export function normalizeOps(ops: RenameOp[]): RenameOp[] {
  const effective = ops.filter((op) => op.from !== op.to)
  const froms = new Set<string>()
  const tos = new Set<string>()
  for (const { from, to } of effective) {
    if (froms.has(from)) throw new Error(`« ${from} » apparaît deux fois dans le lot.`)
    if (tos.has(to.toLowerCase())) throw new Error(`Deux fichiers recevraient le nom « ${to} ».`)
    froms.add(from)
    tos.add(to.toLowerCase())
  }
  return effective
}

export async function applyRenames(target: RenameTarget, ops: RenameOp[], options: ApplyOptions = {}): Promise<RenameOp[]> {
  const effective = normalizeOps(ops)
  const prefix = options.tempPrefix ?? `.renommage-${crypto.randomUUID().slice(0, 8)}-`
  const total = effective.length * 2
  let done = 0
  const step = () => options.onProgress?.(++done, total)

  // Position actuelle de chaque fichier.
  const temps = effective.map((_, i) => `${prefix}${i}`)
  const current = effective.map((op) => op.from)

  try {
    for (let i = 0; i < effective.length; i++) {
      await target.rename(current[i], temps[i])
      current[i] = temps[i]
      step()
    }
    for (let i = 0; i < effective.length; i++) {
      await target.rename(current[i], effective[i].to)
      current[i] = effective[i].to
      step()
    }
  } catch (error) {
    const stranded = await rollback(target, effective, temps, current)
    throw new RenameError(error, stranded.length === 0, stranded)
  }

  return effective
}

/** Remet chaque fichier à son nom d'origine. Renvoie ceux qui n'ont pas pu y revenir. */
async function rollback(target: RenameTarget, ops: RenameOp[], temps: string[], current: string[]) {
  // D'abord libérer les noms finaux déjà pris, puis ramener les temporaires à leur nom d'origine.
  for (let i = ops.length - 1; i >= 0; i--) {
    if (current[i] === ops[i].to) {
      try {
        await target.rename(current[i], temps[i])
        current[i] = temps[i]
      } catch {
        // On essaiera quand même de remettre les autres.
      }
    }
  }
  for (let i = 0; i < ops.length; i++) {
    if (current[i] === temps[i]) {
      try {
        await target.rename(temps[i], ops[i].from)
        current[i] = ops[i].from
      } catch {
        // Signalé ci-dessous.
      }
    }
  }
  return ops.flatMap((op, i) => (current[i] === op.from ? [] : [{ original: op.from, current: current[i] }]))
}

/** Journal CSV « ancien nom ; nouveau nom », lisible par Excel en français (séparateur ; et BOM). */
export function renameLogCsv(ops: RenameOp[]): string {
  const cell = (s: string) => (/[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s)
  const lines = ['Ancien nom;Nouveau nom', ...ops.map((op) => `${cell(op.from)};${cell(op.to)}`)]
  return '﻿' + lines.join('\r\n') + '\r\n'
}
