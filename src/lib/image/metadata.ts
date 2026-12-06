// Retire les métadonnées d'une image sans la réencoder : position GPS, appareil, date de prise de vue,
// logiciel, commentaires. Le profil de couleur est gardé, sinon les couleurs changeraient.
//
// Une image dont l'EXIF demande une rotation n'est pas nettoyée (`null`) : sans l'EXIF, elle
// s'afficherait couchée. L'appelant la réencode alors, ce qui applique la rotation aux pixels.

const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length))

/** Orientation EXIF (1 à 8) d'un bloc TIFF, précédé ou non de « Exif\0\0 ». 1 si absente ou illisible. */
export function exifOrientation(block: Uint8Array): number {
  let tiff = block
  if (ascii(block, 0, 6) === 'Exif\0\0') tiff = block.subarray(6)
  if (tiff.length < 8) return 1
  const order = ascii(tiff, 0, 2)
  if (order !== 'II' && order !== 'MM') return 1
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const little = order === 'II'
  const ifd = view.getUint32(4, little)
  if (ifd + 2 > tiff.length) return 1
  const count = view.getUint16(ifd, little)
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > tiff.length) return 1
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little)
      return value >= 1 && value <= 8 ? value : 1
    }
  }
  return 1
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

/**
 * JPEG : retire les segments APP1 (EXIF, XMP), APP13 (IPTC, Photoshop) et les commentaires.
 * Garde APP0 (JFIF), APP2 (profil ICC), APP14 (Adobe, utile aux couleurs CMJN) et l'image.
 */
function stripJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  const parts: Uint8Array[] = [bytes.subarray(0, 2)]
  let pos = 2
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) return null
    const marker = bytes[pos + 1]
    // Début des données de l'image : tout le reste est gardé tel quel.
    if (marker === 0xda) {
      parts.push(bytes.subarray(pos))
      return concat(parts)
    }
    const length = (bytes[pos + 2] << 8) | bytes[pos + 3]
    const end = pos + 2 + length
    if (length < 2 || end > bytes.length) return null
    const segment = bytes.subarray(pos, end)
    if (marker === 0xe1 && ascii(segment, 4, 6) === 'Exif\0\0' && exifOrientation(segment.subarray(4)) !== 1) return null
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe
    if (!drop) parts.push(segment)
    pos = end
  }
  return null
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** Blocs de texte (auteur, logiciel, commentaires), EXIF et date de modification. */
const PNG_METADATA = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'])

function stripPng(bytes: Uint8Array): Uint8Array | null {
  if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const parts: Uint8Array[] = [bytes.subarray(0, 8)]
  let pos = 8
  while (pos + 12 <= bytes.length) {
    const length = view.getUint32(pos)
    const type = ascii(bytes, pos + 4, 4)
    const end = pos + 12 + length
    if (end > bytes.length) return null
    if (type === 'eXIf' && exifOrientation(bytes.subarray(pos + 8, pos + 8 + length)) !== 1) return null
    if (!PNG_METADATA.has(type)) parts.push(bytes.subarray(pos, end))
    pos = end
    if (type === 'IEND') return concat(parts)
  }
  return null
}

function stripWebp(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunks: Uint8Array[] = []
  let pos = 12
  while (pos + 8 <= bytes.length) {
    const type = ascii(bytes, pos, 4)
    const size = view.getUint32(pos + 4, true)
    const end = pos + 8 + size + (size % 2) // les blocs RIFF sont alignés sur 2 octets
    if (pos + 8 + size > bytes.length) return null
    if (type === 'EXIF' && exifOrientation(bytes.subarray(pos + 8, pos + 8 + size)) !== 1) return null
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = bytes.slice(pos, Math.min(end, bytes.length))
      // VP8X annonce les blocs présents : on retire les drapeaux EXIF (0x08) et XMP (0x04).
      if (type === 'VP8X') chunk[8] &= ~0x0c
      chunks.push(chunk)
    }
    pos = end
  }
  const body = concat(chunks)
  const header = new Uint8Array(12)
  header.set(bytes.subarray(0, 12))
  new DataView(header.buffer).setUint32(4, body.length + 4, true)
  return concat([header, body])
}

/**
 * L'image sans ses métadonnées, ou `null` si le format n'est pas pris en charge, si le fichier
 * est abîmé, ou si l'image doit être tournée (voir plus haut).
 */
export function stripImageMetadata(bytes: Uint8Array, mime: string): Uint8Array | null {
  if (mime === 'image/jpeg') return stripJpeg(bytes)
  if (mime === 'image/png') return stripPng(bytes)
  if (mime === 'image/webp') return stripWebp(bytes)
  return null
}

/**
 * Pour une image que Nomina vient d'encoder : Safari (WebKit) ajoute un bloc EXIF et un bloc
 * Photoshop à chaque JPEG qu'il produit. Rien de personnel dedans, mais Nomina promet des fichiers
 * sans métadonnées. Renvoie l'image telle quelle si elle ne peut pas être nettoyée.
 */
export function withoutMetadata(bytes: Uint8Array, mime: string): Uint8Array {
  return stripImageMetadata(bytes, mime) ?? bytes
}
