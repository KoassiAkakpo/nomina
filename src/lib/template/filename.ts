// oxlint-disable-next-line no-control-regex -- les caractères de contrôle sont justement ceux à retirer
const FORBIDDEN = /[/\\:*?"<>|\u0000-\u001f]/g
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

export const DEFAULT_MAX_LENGTH = 200
export const FALLBACK_NAME = 'sans-nom'

/** Sépare « rapport.final.pdf » en { base: 'rapport.final', ext: '.pdf' }. Un fichier caché comme « .env » n'a pas d'extension. */
export function splitExtension(fileName: string): { base: string; ext: string } {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0) return { base: fileName, ext: '' }
  return { base: fileName.slice(0, dot), ext: fileName.slice(dot) }
}

export interface SanitizeOptions {
  replacement?: string
  /** Longueur maximale du nom de base, en caractères. */
  maxLength?: number
}

/** Rend un nom de base (sans extension) valide sur Windows, macOS et Linux. */
export function sanitizeBaseName(base: string, { replacement = '_', maxLength = DEFAULT_MAX_LENGTH }: SanitizeOptions = {}): string {
  let s = base.normalize('NFC').replace(FORBIDDEN, replacement).replace(/\s+/g, ' ').trim()
  // Séparateurs orphelins laissés par une variable vide (« Diop - .pdf »), et point final interdit sous Windows.
  // Un point en tête rendrait le fichier invisible sur macOS et Linux.
  s = trimSeparators(s)
  s = trimSeparators(Array.from(s).slice(0, maxLength).join(''))
  if (WINDOWS_RESERVED.test(s)) s = `_${s}`
  return s || FALLBACK_NAME
}

function trimSeparators(s: string): string {
  return s.replace(/^[\s.\-–_,;]+/, '').replace(/[\s.\-–_,;]+$/, '')
}

/**
 * Évite les doublons en ajoutant « (2) », « (3) »… avant l'extension.
 * La comparaison ignore la casse, comme les systèmes de fichiers de macOS et Windows.
 * `reserved` : noms déjà pris par ailleurs (autres fichiers du dossier), à ne jamais produire.
 */
export function dedupeFileNames(names: string[], reserved: Iterable<string> = []): string[] {
  const used = new Set(Array.from(reserved, (r) => r.toLowerCase()))
  return names.map((name) => {
    let candidate = name
    const { base, ext } = splitExtension(name)
    for (let n = 2; used.has(candidate.toLowerCase()); n++) {
      candidate = `${base} (${n})${ext}`
    }
    used.add(candidate.toLowerCase())
    return candidate
  })
}

const IGNORED_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini'])

/** Fichiers système ou cachés qu'on ne propose jamais de renommer. */
export function isIgnoredFile(name: string): boolean {
  return name.startsWith('.') || IGNORED_FILES.has(name.toLowerCase())
}
