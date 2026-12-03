import type { PageSpec } from '@/lib/pdf/assemble'
import { checkStampTemplate, type ImageStamp, type NumberingStamp, type StampOptions, type TextStamp } from '@/lib/pdf/stamp-layout'
import { sanitizeBaseName, splitExtension } from '@/lib/template'

export interface SourceFile {
  id: string
  name: string
  pageCount: number
}

/** Une page de la liste : la page `index` (à partir de 0) du fichier `fileId`. */
export interface PageItem {
  id: string
  fileId: string
  index: number
  /** Rotation ajoutée par l'utilisateur : 0, 90, 180 ou 270. */
  rotation: number
  /** Barrée : elle reste visible pour qu'on puisse la remettre, mais n'ira pas dans le PDF. */
  deleted: boolean
}

export function pagesOf(file: SourceFile): PageItem[] {
  return Array.from({ length: file.pageCount }, (_, index) => ({
    id: `${file.id}:${index}`,
    fileId: file.id,
    index,
    rotation: 0,
    deleted: false,
  }))
}

/** Déplace la page en position `from` à la position `to` (positions à partir de 0). */
export function movePage(pages: PageItem[], from: number, to: number): PageItem[] {
  if (from === to || from < 0 || from >= pages.length) return pages
  const next = [...pages]
  const [page] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, page)
  return next
}

/**
 * Déplace les pages `ids` d'un bloc, dans leur ordre actuel, à la place de la page en position `to` :
 * juste après elle si le bloc vient d'avant, juste avant sinon (comme `movePage` pour une seule page).
 * Déposer sur une page du bloc ne change rien.
 */
export function movePages(pages: PageItem[], ids: ReadonlySet<string>, to: number): PageItem[] {
  if (to < 0 || to >= pages.length || ids.has(pages[to].id)) return pages
  const first = pages.findIndex((p) => ids.has(p.id))
  if (first < 0) return pages
  const block = pages.filter((p) => ids.has(p.id))
  const rest = pages.filter((p) => !ids.has(p.id))
  const at = rest.indexOf(pages[to]) + (first < to ? 1 : 0)
  return [...rest.slice(0, at), ...block, ...rest.slice(at)]
}

/** Met les pages `ids` au début ou à la fin, d'un bloc, dans leur ordre actuel. */
export function movePagesToEdge(pages: PageItem[], ids: ReadonlySet<string>, edge: 'debut' | 'fin'): PageItem[] {
  const block = pages.filter((p) => ids.has(p.id))
  const rest = pages.filter((p) => !ids.has(p.id))
  return edge === 'debut' ? [...block, ...rest] : [...rest, ...block]
}

/** Ce qui est visé : une page (son id), plusieurs (un ensemble d'id), ou toutes (absent). */
type Target = string | ReadonlySet<string> | undefined

function targets(which: Target, id: string): boolean {
  return which === undefined || (typeof which === 'string' ? which === id : which.has(id))
}

/** Tourne des pages d'un quart de tour : +90 à droite, -90 à gauche. */
export function rotatePages(pages: PageItem[], delta: 90 | -90, which?: Target): PageItem[] {
  return pages.map((p) => (targets(which, p.id) ? { ...p, rotation: (p.rotation + delta + 360) % 360 } : p))
}

export function toggleDeleted(pages: PageItem[], id: string): PageItem[] {
  return pages.map((p) => (p.id === id ? { ...p, deleted: !p.deleted } : p))
}

/** Supprime (ou remet) toutes les pages visées. */
export function setDeleted(pages: PageItem[], which: Target, deleted: boolean): PageItem[] {
  return pages.map((p) => (targets(which, p.id) && p.deleted !== deleted ? { ...p, deleted } : p))
}

/**
 * Sélection au clic. Un clic simple ajoute ou retire la page. Avec Maj, toutes les pages entre la
 * dernière cliquée (`anchor`) et celle-ci prennent l'état de la dernière cliquée, comme dans un
 * gestionnaire de fichiers. Renvoie la nouvelle sélection.
 */
export function clickSelect(
  pages: PageItem[],
  selection: ReadonlySet<string>,
  id: string,
  { shift, anchor }: { shift: boolean; anchor?: string },
): Set<string> {
  const next = new Set(selection)
  const from = anchor === undefined ? -1 : pages.findIndex((p) => p.id === anchor)
  const to = pages.findIndex((p) => p.id === id)
  if (!shift || from < 0 || to < 0) {
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  }
  const select = selection.has(anchor!)
  const [lo, hi] = from < to ? [from, to] : [to, from]
  for (const p of pages.slice(lo, hi + 1)) {
    if (select) next.add(p.id)
    else next.delete(p.id)
  }
  return next
}

/** Remet les pages dans l'ordre des fichiers, sans rotation ni suppression. */
export function resetPages(files: SourceFile[]): PageItem[] {
  return files.flatMap(pagesOf)
}

export interface MergePlan {
  /** Pages à assembler, `source` étant la position du fichier dans `files`. */
  specs: PageSpec[]
  fileName: string
  deletedCount: number
  error?: string
  ready: boolean
}

export function buildMergePlan(files: SourceFile[], pages: PageItem[], name: string): MergePlan {
  const position = new Map(files.map((f, i) => [f.id, i]))
  const kept = pages.filter((p) => !p.deleted && position.has(p.fileId))
  const specs = kept.map((p) => ({ source: position.get(p.fileId)!, index: p.index, rotation: p.rotation }))
  const error =
    files.length === 0 ? undefined : kept.length === 0 ? 'Toutes les pages sont supprimées : il n’y a rien à enregistrer.' : undefined
  return {
    specs,
    fileName: `${sanitizeBaseName(name)}.pdf`,
    deletedCount: pages.length - kept.length,
    error,
    ready: specs.length > 0,
  }
}

/** Nom proposé : « Rapport - fusionné » avec plusieurs fichiers, « Rapport - modifié » avec un seul. */
export function defaultOutputName(files: SourceFile[]): string {
  if (files.length === 0) return ''
  return `${splitExtension(files[0].name).base} - ${files.length > 1 ? 'fusionné' : 'modifié'}`
}

// ---------------------------------------------------------------------------
// Numéros et tampons

export interface StampSettings {
  numbering: NumberingStamp & { enabled: boolean }
  text: TextStamp & { enabled: boolean }
  watermark: { enabled: boolean; text: string; opacity: number }
  image: Pick<ImageStamp, 'position' | 'widthCm' | 'pages'> & {
    enabled: boolean
    /** L'image choisie, déjà préparée (voir src/platform/stamp-image.ts). */
    source?: Pick<ImageStamp, 'data' | 'format' | 'pixelWidth' | 'pixelHeight'> & { file?: File; url?: string }
  }
}

export const DEFAULT_STAMPS: StampSettings = {
  numbering: { enabled: false, template: 'Page {n} sur {total}', position: 'bas-centre', size: 10, start: 1, skipFirst: false },
  text: { enabled: false, template: 'Copie du {date:JJ/MM/AAAA}', position: 'haut-droite', size: 9 },
  watermark: { enabled: false, text: 'COPIE', opacity: 0.2 },
  image: { enabled: false, position: 'bas-droite', widthCm: 4, pages: 'toutes' },
}

export interface StampCheck {
  /** Absent si aucun tampon n'est activé. */
  options?: StampOptions
  errors: { numbering?: string; text?: string; watermark?: string; image?: string }
  ok: boolean
}

function checkSize(size: number): string | undefined {
  return Number.isFinite(size) && size >= 6 && size <= 72 ? undefined : 'La taille doit être comprise entre 6 et 72.'
}

/** Vérifie les réglages et les traduit en options pour `assemblePdf()`. */
export function checkStamps(settings: StampSettings, date: Date): StampCheck {
  const { numbering, text, watermark, image } = settings
  const errors: StampCheck['errors'] = {}
  if (numbering.enabled) {
    errors.numbering =
      checkStampTemplate(numbering.template) ??
      checkSize(numbering.size) ??
      (Number.isInteger(numbering.start) && numbering.start >= 0 ? undefined : 'Le premier numéro doit être un entier positif.')
  }
  if (text.enabled) errors.text = checkStampTemplate(text.template) ?? checkSize(text.size)
  if (watermark.enabled && !watermark.text.trim()) errors.watermark = 'Le texte du filigrane est vide.'
  if (image.enabled) {
    errors.image = !image.source
      ? 'Choisis une image : un logo, une signature scannée…'
      : Number.isFinite(image.widthCm) && image.widthCm >= 0.5 && image.widthCm <= 25
        ? undefined
        : 'La largeur doit être comprise entre 0,5 et 25 cm.'
  }

  const ok = !errors.numbering && !errors.text && !errors.watermark && !errors.image
  const any = numbering.enabled || text.enabled || watermark.enabled || image.enabled
  const options: StampOptions | undefined =
    ok && any
      ? {
          date,
          numbering: numbering.enabled ? numbering : undefined,
          text: text.enabled ? text : undefined,
          watermark: watermark.enabled ? { text: watermark.text, opacity: watermark.opacity } : undefined,
          image:
            image.enabled && image.source
              ? {
                  // Seulement ce qu'il faut au worker (pas le fichier ni l'aperçu que la page y garde).
                  data: image.source.data,
                  format: image.source.format,
                  pixelWidth: image.source.pixelWidth,
                  pixelHeight: image.source.pixelHeight,
                  position: image.position,
                  widthCm: image.widthCm,
                  pages: image.pages,
                }
              : undefined,
        }
      : undefined
  return { options, errors, ok }
}

// ---------------------------------------------------------------------------
// Pages en images

export type ImageExportFormat = 'jpeg' | 'png'

export const IMAGE_EXPORT_FORMATS: { value: ImageExportFormat; label: string; ext: string; mime: string }[] = [
  { value: 'jpeg', label: 'JPG', ext: '.jpg', mime: 'image/jpeg' },
  { value: 'png', label: 'PNG (sans perte)', ext: '.png', mime: 'image/png' },
]

export const IMAGE_EXPORT_RESOLUTIONS = [
  { dpi: 150, label: '150 dpi (écran, e-mail)' },
  { dpi: 300, label: '300 dpi (impression)' },
] as const

/** Au-delà, certains navigateurs refusent de dessiner (une affiche A0 à 300 dpi, par exemple). */
export const MAX_RENDER_SIDE = 8000

/** Échelle de rendu d'une page (en points) pour la résolution voulue, sans dépasser `MAX_RENDER_SIDE` pixels. */
export function renderScale(width: number, height: number, dpi: number): number {
  return Math.min(dpi / 72, MAX_RENDER_SIDE / Math.max(width, height))
}

/** « Contrat - page 01.jpg », « Contrat - page 02.jpg »… avec assez de chiffres pour garder l'ordre. */
export function pageImageNames(base: string, count: number, ext: string): string[] {
  const digits = Math.max(2, String(count).length)
  return Array.from({ length: count }, (_, i) => `${base} - page ${String(i + 1).padStart(digits, '0')}${ext}`)
}
