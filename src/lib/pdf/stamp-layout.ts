import { parseTemplate, renderTemplate, TemplateSyntaxError } from '@/lib/template'
import { fontsFor, type FontFile, type Weight } from './text-runs'

// Géométrie des tampons, sans pdf-lib. On raisonne dans le repère de la page telle qu'on la voit
// (après sa rotation /Rotate), puis on convertit vers le repère du PDF, où il faut écrire.

export type Position = 'haut-gauche' | 'haut-centre' | 'haut-droite' | 'bas-gauche' | 'bas-centre' | 'bas-droite'

export const POSITIONS: { value: Position; label: string }[] = [
  { value: 'haut-gauche', label: 'En haut à gauche' },
  { value: 'haut-centre', label: 'En haut au centre' },
  { value: 'haut-droite', label: 'En haut à droite' },
  { value: 'bas-gauche', label: 'En bas à gauche' },
  { value: 'bas-centre', label: 'En bas au centre' },
  { value: 'bas-droite', label: 'En bas à droite' },
]

/** Zone visible de la page dans le repère du PDF (la CropBox), et sa rotation (0, 90, 180 ou 270). */
export interface PageBox {
  x: number
  y: number
  width: number
  height: number
  rotation: number
}

/** Où et dans quel angle appeler drawText pour que le texte apparaisse au bon endroit, à l'endroit. */
export interface Placement {
  x: number
  y: number
  /** Angle en degrés dans le repère du PDF. */
  angle: number
}

/** Marge autour des textes : 1 cm environ. */
export const MARGIN = 28

const norm = (deg: number) => ((Math.round(deg) % 360) + 360) % 360

/** Taille de la page telle qu'on la voit : largeur et hauteur échangées à 90° et 270°. */
export function visualSize(box: PageBox): { width: number; height: number } {
  const r = norm(box.rotation)
  return r === 90 || r === 270 ? { width: box.height, height: box.width } : { width: box.width, height: box.height }
}

/**
 * Convertit un point vu (origine en bas à gauche de la page affichée) et un angle vu
 * en coordonnées du PDF. Une page /Rotate 90 est affichée tournée d'un quart de tour
 * dans le sens des aiguilles d'une montre.
 */
export function toPdf(box: PageBox, vx: number, vy: number, visualAngle = 0): Placement {
  const r = norm(box.rotation)
  const { x, y, width: w, height: h } = box
  const angle = (((visualAngle + r) % 360) + 360) % 360
  switch (r) {
    case 90:
      return { x: x + w - vy, y: y + vx, angle }
    case 180:
      return { x: x + w - vx, y: y + h - vy, angle }
    case 270:
      return { x: x + vy, y: y + h - vx, angle }
    default:
      return { x: x + vx, y: y + vy, angle }
  }
}

/** Texte d'une ligne à placer dans un coin ou au centre d'un bord, à `MARGIN` du bord. */
export function placeText(box: PageBox, position: Position, textWidth: number, size: number): Placement {
  const { width, height } = visualSize(box)
  const [vertical, horizontal] = position.split('-') as ['haut' | 'bas', 'gauche' | 'centre' | 'droite']
  const vx = horizontal === 'gauche' ? MARGIN : horizontal === 'droite' ? width - MARGIN - textWidth : (width - textWidth) / 2
  // La ligne de base est sous le texte : en haut, on descend de la hauteur des capitales (~0,7 × taille).
  const vy = vertical === 'bas' ? MARGIN : height - MARGIN - size * 0.7
  return toPdf(box, vx, vy)
}

/**
 * Filigrane en diagonale, du coin bas gauche vers le coin haut droit, centré.
 * `widthAtSize1` est la largeur du texte en taille 1. Renvoie aussi la taille choisie :
 * le texte occupe environ 70 % de la diagonale, sans dépasser un tiers de la hauteur.
 */
export function placeWatermark(box: PageBox, widthAtSize1: number): Placement & { size: number } {
  const { width, height } = visualSize(box)
  const diagonal = Math.hypot(width, height)
  const size = Math.max(8, Math.min((diagonal * 0.7) / Math.max(widthAtSize1, 0.01), height / 3))
  const theta = Math.atan2(height, width)
  // On part du centre, et on recule de la moitié du texte le long de la diagonale
  // (et d'un tiers de la taille perpendiculairement, pour centrer verticalement les capitales).
  const half = (widthAtSize1 * size) / 2
  const drop = size * 0.35
  const vx = width / 2 - half * Math.cos(theta) + drop * Math.sin(theta)
  const vy = height / 2 - half * Math.sin(theta) - drop * Math.cos(theta)
  return { ...toPdf(box, vx, vy, (theta * 180) / Math.PI), size }
}

// ---------------------------------------------------------------------------
// Tampon image : un logo, une signature scannée.

export type ImagePages = 'toutes' | 'premiere' | 'derniere'

export const IMAGE_PAGES: { value: ImagePages; label: string }[] = [
  { value: 'toutes', label: 'Toutes les pages' },
  { value: 'premiere', label: 'La première page' },
  { value: 'derniere', label: 'La dernière page' },
]

export interface ImageStamp {
  /** PNG ou JPEG, prêt à être embarqué (voir src/platform/stamp-image.ts). */
  data: Uint8Array
  format: 'png' | 'jpeg'
  /** Taille en pixels : seul le rapport largeur / hauteur compte. */
  pixelWidth: number
  pixelHeight: number
  position: Position
  /** Largeur voulue, en centimètres. */
  widthCm: number
  pages: ImagePages
}

const POINTS_PER_CM = 72 / 2.54

/** Pages (à partir de 0) qui reçoivent l'image. */
export function imagePageIndices(pageCount: number, pages: ImagePages): number[] {
  if (pageCount <= 0) return []
  if (pages === 'premiere') return [0]
  if (pages === 'derniere') return [pageCount - 1]
  return Array.from({ length: pageCount }, (_, i) => i)
}

/**
 * Où dessiner l'image : son coin bas gauche (tel qu'on voit la page), sa taille en points et l'angle.
 * Elle garde ses proportions et rétrécit si elle ne tient pas entre les marges.
 */
export function placeImage(box: PageBox, stamp: Pick<ImageStamp, 'position' | 'widthCm' | 'pixelWidth' | 'pixelHeight'>): Placement & { width: number; height: number } {
  const page = visualSize(box)
  const ratio = stamp.pixelHeight / stamp.pixelWidth
  let width = stamp.widthCm * POINTS_PER_CM
  const maxWidth = page.width - 2 * MARGIN
  const maxHeight = page.height - 2 * MARGIN
  width = Math.min(width, maxWidth, maxHeight / ratio)
  const height = width * ratio
  const [vertical, horizontal] = stamp.position.split('-') as ['haut' | 'bas', 'gauche' | 'centre' | 'droite']
  const vx = horizontal === 'gauche' ? MARGIN : horizontal === 'droite' ? page.width - MARGIN - width : (page.width - width) / 2
  const vy = vertical === 'bas' ? MARGIN : page.height - MARGIN - height
  return { ...toPdf(box, vx, vy), width, height }
}

// ---------------------------------------------------------------------------
// Textes des tampons. Les modèles utilisent le moteur de noms : {n}, {total}, {date:JJ/MM/AAAA}…


export interface TextStamp {
  template: string
  position: Position
  /** Taille du texte en points. */
  size: number
}

export interface NumberingStamp extends TextStamp {
  /** Numéro affiché sur la première page numérotée. */
  start: number
  /** Laisse la première page (une couverture) sans numéro. */
  skipFirst: boolean
}

export interface StampOptions {
  numbering?: NumberingStamp
  text?: TextStamp
  watermark?: { text: string; opacity: number }
  image?: ImageStamp
  date: Date
}

export const STAMP_VARIABLES = ['n', 'total', 'date']

/** Message d'erreur pour un modèle de tampon, ou undefined s'il est correct. */
export function checkStampTemplate(template: string): string | undefined {
  if (!template.trim()) return 'Le texte est vide.'
  try {
    const missing = renderTemplate(parseTemplate(template), { n: 1, total: 1, date: new Date() }).missing
    if (missing.length > 0) return `Variable inconnue : ${missing.map((m) => `{${m}}`).join(', ')}. Utilise {n}, {total} ou {date}.`
  } catch (e) {
    if (e instanceof TemplateSyntaxError) return e.message
    throw e
  }
  return undefined
}

/**
 * Textes à écrire sur chaque page. Pour la numérotation, {n} est le numéro affiché et {total}
 * le dernier numéro. Pour le texte libre, {n} est la position de la page et {total} le nombre de pages.
 */
export function stampTexts(pageCount: number, options: StampOptions): { numbering?: string; text?: string }[] {
  const { numbering, text, date } = options
  const numberingTokens = numbering && parseTemplate(numbering.template)
  const textTokens = text && parseTemplate(text.template)
  const first = numbering?.skipFirst ? 1 : 0
  const start = numbering?.start ?? 1
  const lastNumber = start + (pageCount - first) - 1
  return Array.from({ length: pageCount }, (_, i) => ({
    numbering:
      numberingTokens && i >= first
        ? renderTemplate(numberingTokens, { n: start + i - first, total: lastNumber, date }).output.trim()
        : undefined,
    text: textTokens ? renderTemplate(textTokens, { n: i + 1, total: pageCount, date }).output.trim() : undefined,
  }))
}

/** Polices Noto à fournir pour écrire ces tampons (aucune si tout tient dans Helvetica). */
export function stampFonts(pageCount: number, options: StampOptions): FontFile[] {
  const texts: { text: string; weight: Weight }[] = stampTexts(pageCount, options).flatMap((t) =>
    [t.numbering, t.text].flatMap((text) => (text ? [{ text, weight: 'regular' as const }] : [])),
  )
  const mark = options.watermark?.text.trim()
  if (mark) texts.push({ text: mark, weight: 'bold' })
  return fontsFor(texts)
}
