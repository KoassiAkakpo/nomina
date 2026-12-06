import { describe, expect, it } from 'vitest'
import { exifOrientation, stripImageMetadata, withoutMetadata } from './metadata'

const bytes = (...parts: (number[] | string | Uint8Array)[]) => {
  const arrays = parts.map((p) => (typeof p === 'string' ? Uint8Array.from(p, (c) => c.charCodeAt(0)) : Uint8Array.from(p)))
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0))
  arrays.reduce((offset, a) => (out.set(a, offset), offset + a.length), 0)
  return out
}
const text = (b: Uint8Array) => String.fromCharCode(...b)

/** Bloc TIFF minimal : Make (dans l'IFD, 4 octets) et, si demandée, l'orientation. */
function tiff(orientation?: number, little = true) {
  const entries = orientation === undefined ? 1 : 2
  const out = new DataView(new ArrayBuffer(8 + 2 + entries * 12 + 4))
  out.setUint8(0, little ? 0x49 : 0x4d)
  out.setUint8(1, little ? 0x49 : 0x4d)
  out.setUint16(2, 42, little)
  out.setUint32(4, 8, little)
  out.setUint16(8, entries, little)
  out.setUint16(10, 0x010f, little) // Make, « Sony » tient dans la valeur
  out.setUint16(12, 2, little)
  out.setUint32(14, 4, little)
  ;[0x53, 0x6f, 0x6e, 0x79].forEach((c, i) => out.setUint8(18 + i, c))
  if (orientation !== undefined) {
    out.setUint16(22, 0x0112, little)
    out.setUint16(24, 3, little)
    out.setUint32(26, 1, little)
    out.setUint16(30, orientation, little)
  }
  return new Uint8Array(out.buffer)
}

const segment = (marker: number, payload: Uint8Array) => bytes([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff], payload)

function jpeg(orientation?: number) {
  return bytes(
    [0xff, 0xd8],
    segment(0xe0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0])),
    segment(0xe1, bytes('Exif\0\0', tiff(orientation))),
    segment(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPS</x:xmpmeta>')),
    segment(0xe2, bytes('ICC_PROFILE\0profil')),
    segment(0xed, bytes('Photoshop 3.0\0IPTC')),
    segment(0xfe, bytes('Pris par Awa')),
    segment(0xda, bytes([0, 1, 2])),
    [0x12, 0x34, 0xff, 0xd9],
  )
}

function pngChunk(type: string, data: Uint8Array | string) {
  const body = typeof data === 'string' ? bytes(data) : data
  const length = new DataView(new ArrayBuffer(4))
  length.setUint32(0, body.length)
  return bytes(new Uint8Array(length.buffer), type, body, [0, 0, 0, 0])
}

function png(exif?: Uint8Array) {
  return bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngChunk('IHDR', bytes([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
    pngChunk('iCCP', 'profil'),
    pngChunk('tEXt', 'Author\0Awa Diop'),
    pngChunk('iTXt', 'Software\0\0\0\0\0Photoshop'),
    ...(exif ? [pngChunk('eXIf', exif)] : []),
    pngChunk('tIME', bytes([7, 234, 12, 3, 10, 0, 0])),
    pngChunk('IDAT', bytes([1, 2, 3])),
    pngChunk('IEND', ''),
  )
}

function riffChunk(type: string, data: Uint8Array) {
  const size = new DataView(new ArrayBuffer(4))
  size.setUint32(0, data.length, true)
  return bytes(type, new Uint8Array(size.buffer), data, data.length % 2 ? [0] : [])
}

function webp(exif: Uint8Array) {
  const body = bytes(
    'WEBP',
    riffChunk('VP8X', bytes([0x0c | 0x20, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
    riffChunk('ICCP', bytes('profil')),
    riffChunk('VP8L', bytes([1, 2, 3])),
    riffChunk('EXIF', exif),
    riffChunk('XMP ', bytes('<x:xmpmeta/>')),
  )
  const size = new DataView(new ArrayBuffer(4))
  size.setUint32(0, body.length, true)
  return bytes('RIFF', new Uint8Array(size.buffer), body)
}

describe('orientation EXIF', () => {
  it('lit l’orientation, en petit ou grand boutiste, avec ou sans « Exif »', () => {
    expect(exifOrientation(tiff(6))).toBe(6)
    expect(exifOrientation(tiff(8, false))).toBe(8)
    expect(exifOrientation(bytes('Exif\0\0', tiff(3)))).toBe(3)
    expect(exifOrientation(tiff())).toBe(1)
    expect(exifOrientation(bytes('pas un tiff'))).toBe(1)
  })
})

describe('effacement des métadonnées', () => {
  it('JPEG : retire EXIF, XMP, IPTC et commentaires, garde JFIF, le profil de couleur et l’image', () => {
    const out = stripImageMetadata(jpeg(), 'image/jpeg')!
    const s = text(out)
    expect(s).not.toMatch(/Exif|xmpmeta|Photoshop|Awa|Sony/)
    expect(s).toContain('JFIF')
    expect(s).toContain('ICC_PROFILE')
    expect([...out.slice(-4)]).toEqual([0x12, 0x34, 0xff, 0xd9])
  })

  it('JPEG : laisse au réencodage une photo qui doit être tournée', () => {
    expect(stripImageMetadata(jpeg(6), 'image/jpeg')).toBeNull()
    expect(stripImageMetadata(jpeg(1), 'image/jpeg')).not.toBeNull()
  })

  it('PNG : retire les textes, l’EXIF et la date, garde le reste', () => {
    const out = stripImageMetadata(png(tiff()), 'image/png')!
    const s = text(out)
    expect(s).not.toMatch(/tEXt|iTXt|eXIf|tIME|Awa|Photoshop/)
    expect(s).toMatch(/IHDR.*iCCP.*IDAT.*IEND/s)
    expect(stripImageMetadata(png(tiff(6)), 'image/png')).toBeNull()
  })

  it('WebP : retire EXIF et XMP, met à jour les drapeaux et la taille', () => {
    const out = stripImageMetadata(webp(tiff()), 'image/webp')!
    const s = text(out)
    expect(s).not.toMatch(/EXIF|XMP|Sony/)
    expect(s).toContain('ICCP')
    expect(s).toContain('VP8L')
    const view = new DataView(out.buffer)
    expect(view.getUint32(4, true)).toBe(out.length - 8)
    expect(out[20]).toBe(0x20) // drapeau ICC gardé, EXIF et XMP retirés
    expect(stripImageMetadata(webp(tiff(6)), 'image/webp')).toBeNull()
  })

  it('refuse un fichier abîmé ou d’un autre format', () => {
    expect(stripImageMetadata(bytes('pas une image'), 'image/jpeg')).toBeNull()
    expect(stripImageMetadata(jpeg().slice(0, 30), 'image/jpeg')).toBeNull()
    expect(stripImageMetadata(png().slice(0, 40), 'image/png')).toBeNull()
    expect(stripImageMetadata(jpeg(), 'image/gif')).toBeNull()
  })

  it('nettoie une image qu’on vient d’encoder, ou la rend telle quelle si elle ne se lit pas', () => {
    expect(text(withoutMetadata(jpeg(), 'image/jpeg'))).not.toMatch(/Exif|Photoshop/)
    const odd = bytes('pas une image')
    expect(withoutMetadata(odd, 'image/jpeg')).toBe(odd)
  })
})
