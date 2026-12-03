import { unzlibSync } from 'fflate'
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFDocument, type PDFObject } from 'pdf-lib'
import { COMPRESSION_LEVELS, type CompressionLevel } from './compress-levels'
import type { ProgressCallback } from './split'

// Compression d'un PDF : on réduit et réencode en JPEG les images qui pèsent, et seulement celles
// qu'on sait relire sans risque pour leurs couleurs. Tout le reste du PDF est gardé tel quel.
// Le décodage et l'encodage se font hors d'ici (canvas du worker), à travers `ImageCodec`.

export { COMPRESSION_LEVELS, type CompressionLevel } from './compress-levels'

/** Une image à réencoder : un JPEG tel quel, ou des pixels RVBA déjà décodés. */
export type ImageSource = { kind: 'jpeg'; data: Uint8Array; width: number; height: number } | { kind: 'pixels'; rgba: Uint8ClampedArray; width: number; height: number }

export interface ImageCodec {
  /** Réduit l'image (plus grand côté : `maxSide`) et l'encode en JPEG. null : illisible. */
  toJpeg(source: ImageSource, maxSide: number, quality: number): Promise<{ data: Uint8Array; width: number; height: number } | null>
}

export interface CompressionReport {
  /** Images trouvées dans le PDF. */
  images: number
  /** Images remplacées par une version plus légère. */
  compressed: number
}

/** En dessous, une image ne vaut pas la peine (une icône, un logo). */
const MIN_STREAM_BYTES = 20_000
/** Le remplaçant doit faire gagner au moins 10 %, sinon on garde l'original. */
const MIN_GAIN = 0.9

const name = (dict: PDFDict, key: string) => {
  const value = dict.lookup(PDFName.of(key))
  return value instanceof PDFName ? value.decodeText() : undefined
}
const number = (dict: PDFDict, key: string) => {
  const value = dict.lookup(PDFName.of(key))
  return value instanceof PDFNumber ? value.asNumber() : undefined
}

/** Le filtre unique d'un flux (« DCTDecode », « FlateDecode »), ou undefined s'il y en a plusieurs ou aucun. */
function singleFilter(dict: PDFDict): string | undefined {
  const filter = dict.lookup(PDFName.of('Filter'))
  if (filter instanceof PDFName) return filter.decodeText()
  if (filter instanceof PDFArray && filter.size() === 1) {
    const only = filter.lookup(0)
    return only instanceof PDFName ? only.decodeText() : undefined
  }
  return undefined
}

/** Nombre de composantes d'un espace de couleur qu'on sait relire : gris (1) ou RVB (3). undefined sinon. */
function components(dict: PDFDict): 1 | 3 | undefined {
  const space = dict.lookup(PDFName.of('ColorSpace'))
  if (space instanceof PDFName) {
    const n = space.decodeText()
    return n === 'DeviceRGB' ? 3 : n === 'DeviceGray' ? 1 : undefined
  }
  // [/ICCBased <profil>] : le profil dit combien de composantes. CMJN (4), Lab, Indexed… : on n'y touche pas.
  if (space instanceof PDFArray && space.size() === 2 && space.lookup(0) instanceof PDFName && (space.lookup(0) as PDFName).decodeText() === 'ICCBased') {
    const profile = space.lookup(1)
    const n = profile instanceof PDFRawStream ? number(profile.dict, 'N') : undefined
    return n === 3 ? 3 : n === 1 ? 1 : undefined
  }
  return undefined
}

/**
 * Retire les filtres PNG (prédicteurs 10 à 15) d'une image : chaque ligne commence par un octet
 * qui dit comment elle a été codée par rapport à la précédente. Renvoie null si les données ne collent pas.
 */
export function unfilterPng(data: Uint8Array, width: number, height: number, bytesPerPixel: number): Uint8Array | null {
  const stride = width * bytesPerPixel
  if (data.length < (stride + 1) * height) return null
  const out = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const type = data[y * (stride + 1)]
    const row = data.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const at = y * stride
    for (let x = 0; x < stride; x++) {
      const left = x >= bytesPerPixel ? out[at + x - bytesPerPixel] : 0
      const up = y > 0 ? out[at - stride + x] : 0
      const upLeft = y > 0 && x >= bytesPerPixel ? out[at - stride + x - bytesPerPixel] : 0
      let predicted: number
      if (type === 0) predicted = 0
      else if (type === 1) predicted = left
      else if (type === 2) predicted = up
      else if (type === 3) predicted = (left + up) >> 1
      else if (type === 4) {
        const p = left + up - upLeft
        const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)]
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
      } else return null
      out[at + x] = (row[x] + predicted) & 0xff
    }
  }
  return out
}

/** Pixels gris ou RVB (8 bits) vers RVBA, comme les attend un canvas. */
export function toRgba(pixels: Uint8Array, width: number, height: number, channels: 1 | 3): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0, j = 0; i < width * height; i++, j += channels) {
    rgba[i * 4] = pixels[j]
    rgba[i * 4 + 1] = pixels[channels === 3 ? j + 1 : j]
    rgba[i * 4 + 2] = pixels[channels === 3 ? j + 2 : j]
    rgba[i * 4 + 3] = 255
  }
  return rgba
}

/** L'image d'un flux, prête pour le codec, ou null si on ne sait pas la relire sans risque. */
export function readImage(stream: PDFRawStream): ImageSource | null {
  const { dict } = stream
  const width = number(dict, 'Width')
  const height = number(dict, 'Height')
  if (!width || !height || stream.contents.length < MIN_STREAM_BYTES) return null
  // Masques, inversions et 16 bits : les relire demanderait de refaire ce que fait un lecteur PDF complet.
  if (dict.has(PDFName.of('ImageMask')) || dict.has(PDFName.of('Mask')) || dict.has(PDFName.of('Decode'))) return null
  if (number(dict, 'BitsPerComponent') !== 8) return null
  const channels = components(dict)
  if (!channels) return null

  const filter = singleFilter(dict)
  if (filter === 'DCTDecode') return { kind: 'jpeg', data: stream.contents, width, height }
  if (filter !== 'FlateDecode') return null

  let raw: Uint8Array
  try {
    raw = unzlibSync(stream.contents)
  } catch {
    return null
  }
  const parms = dict.lookup(PDFName.of('DecodeParms'))
  const predictor = parms instanceof PDFDict ? (number(parms, 'Predictor') ?? 1) : 1
  if (predictor >= 10) {
    const colors = parms instanceof PDFDict ? (number(parms, 'Colors') ?? 1) : 1
    const columns = parms instanceof PDFDict ? (number(parms, 'Columns') ?? 1) : 1
    if (colors !== channels || columns !== width) return null
    const unfiltered = unfilterPng(raw, width, height, channels)
    if (!unfiltered) return null
    raw = unfiltered
  } else if (predictor !== 1) return null
  if (raw.length < width * height * channels) return null
  return { kind: 'pixels', rgba: toRgba(raw, width, height, channels), width, height }
}

/** Flux d'images utilisés comme masques d'autres images : ils restent tels quels. */
function maskRefs(doc: PDFDocument): Set<PDFRef> {
  const masks = new Set<PDFRef>()
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || name(object.dict, 'Subtype') !== 'Image') continue
    for (const key of ['SMask', 'Mask']) {
      const ref = object.dict.get(PDFName.of(key))
      if (ref instanceof PDFRef) masks.add(ref)
    }
  }
  return masks
}

/** Clés du dictionnaire d'une image qui décrivent son codage, remplacées par celles du JPEG. */
const ENCODING_KEYS = ['Filter', 'DecodeParms', 'Width', 'Height', 'ColorSpace', 'BitsPerComponent', 'Length']

/**
 * Remplace, dans `doc`, les images qui y gagnent par une version réduite en JPEG. La mise en page ne
 * bouge pas : une image est dessinée à la taille prévue par la page, quel que soit son nombre de pixels.
 */
export async function compressImages(doc: PDFDocument, level: CompressionLevel, codec: ImageCodec, onProgress?: ProgressCallback): Promise<CompressionReport> {
  const { maxSide, quality } = COMPRESSION_LEVELS.find((l) => l.value === level)!
  const masks = maskRefs(doc)
  const images = doc.context
    .enumerateIndirectObjects()
    .filter((entry): entry is [PDFRef, PDFRawStream] => entry[1] instanceof PDFRawStream && name(entry[1].dict, 'Subtype') === 'Image')
  let compressed = 0
  for (const [i, [ref, stream]] of images.entries()) {
    onProgress?.(i, images.length)
    if (masks.has(ref)) continue
    const source = readImage(stream)
    if (!source) continue
    const jpeg = await codec.toJpeg(source, maxSide, quality)
    if (!jpeg || jpeg.data.length > stream.contents.length * MIN_GAIN) continue
    const dict = stream.dict.clone(doc.context)
    for (const key of ENCODING_KEYS) dict.delete(PDFName.of(key))
    const set = (key: string, value: PDFObject) => dict.set(PDFName.of(key), value)
    set('Filter', PDFName.of('DCTDecode'))
    set('Width', PDFNumber.of(jpeg.width))
    set('Height', PDFNumber.of(jpeg.height))
    set('ColorSpace', PDFName.of('DeviceRGB'))
    set('BitsPerComponent', PDFNumber.of(8))
    doc.context.assign(ref, PDFRawStream.of(dict, jpeg.data))
    compressed++
  }
  onProgress?.(images.length, images.length)
  return { images: images.length, compressed }
}
