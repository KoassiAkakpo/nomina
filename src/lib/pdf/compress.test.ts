import { zlibSync } from 'fflate'
import { PDFDocument, PDFName, PDFRawStream, PDFRef, type PDFDict } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { compressImages, toRgba, unfilterPng, type ImageCodec, type ImageSource } from './compress'

/** Des octets qui ne se compressent pas, pour faire des images lourdes. */
function noise(length: number, seed = 1) {
  const out = new Uint8Array(length)
  let x = seed
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    out[i] = x >> 16
  }
  return out
}

/** Applique un filtre PNG à chaque ligne (le type change d'une ligne à l'autre), comme un encodeur. */
function filterPng(pixels: Uint8Array, width: number, height: number, bpp: number) {
  const stride = width * bpp
  const out = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const type = y % 5
    out[y * (stride + 1)] = type
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x
      const left = x >= bpp ? pixels[at - bpp] : 0
      const up = y > 0 ? pixels[at - stride] : 0
      const upLeft = y > 0 && x >= bpp ? pixels[at - stride - bpp] : 0
      const p = left + up - upLeft
      const paeth = Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - upLeft) ? left : Math.abs(p - up) <= Math.abs(p - upLeft) ? up : upLeft
      const predicted = [0, left, up, (left + up) >> 1, paeth][type]
      out[y * (stride + 1) + 1 + x] = (pixels[at] - predicted) & 0xff
    }
  }
  return out
}

describe('filtres PNG', () => {
  it('retrouve les pixels d’origine, quel que soit le filtre de chaque ligne', () => {
    const pixels = noise(7 * 6 * 3)
    expect(unfilterPng(filterPng(pixels, 7, 6, 3), 7, 6, 3)).toEqual(pixels)
  })

  it('refuse des données trop courtes ou un filtre inconnu', () => {
    expect(unfilterPng(new Uint8Array(3), 2, 2, 1)).toBeNull()
    expect(unfilterPng(Uint8Array.from([9, 0, 0, 9, 0, 0]), 2, 2, 1)).toBeNull()
  })

  it('passe du gris au RVBA', () => {
    expect([...toRgba(Uint8Array.from([10, 200]), 2, 1, 1)]).toEqual([10, 10, 10, 255, 200, 200, 200, 255])
  })
})

/** Codec factice : rend un « JPEG » de 1 000 octets, réduit au plus grand côté demandé. */
function fakeCodec() {
  const seen: ImageSource[] = []
  const codec: ImageCodec = {
    async toJpeg(source, maxSide) {
      seen.push(source)
      const scale = Math.min(1, maxSide / Math.max(source.width, source.height))
      return { data: new Uint8Array(1000), width: Math.round(source.width * scale), height: Math.round(source.height * scale) }
    },
  }
  return { codec, seen }
}

async function pdfWithImages() {
  const doc = await PDFDocument.create()
  const ctx = doc.context
  const image = (dict: Record<string, unknown>, data: Uint8Array) => ctx.register(PDFRawStream.of(ctx.obj({ Type: 'XObject', Subtype: 'Image', ...dict }) as PDFDict, data))

  const mask = image({ Width: 3000, Height: 2000, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' }, zlibSync(noise(60_000, 2)))
  const photo = image({ Width: 3000, Height: 2000, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', SMask: mask, Interpolate: true }, noise(80_000, 3))
  const [w, h] = [150, 100]
  const pixels = noise(w * h * 3, 4)
  const screenshot = image(
    { Width: w, Height: h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: 3, Columns: w } },
    zlibSync(filterPng(pixels, w, h, 3)),
  )
  const cmyk = image({ Width: 2000, Height: 2000, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'DCTDecode' }, noise(50_000, 5))
  const icon = image({ Width: 32, Height: 32, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }, noise(2_000, 6))
  doc.addPage([600, 800])
  return { doc, refs: { mask, photo, screenshot, cmyk, icon }, pixels }
}

const streamOf = (doc: PDFDocument, ref: PDFRef) => doc.context.lookup(ref) as PDFRawStream
const filterOf = (doc: PDFDocument, ref: PDFRef) => String(streamOf(doc, ref).dict.get(PDFName.of('Filter')))

describe('compressImages', () => {
  it('réencode les photos et les images brutes, et laisse masques, CMJN et petites images', async () => {
    const { doc, refs, pixels } = await pdfWithImages()
    const { codec, seen } = fakeCodec()
    const report = await compressImages(doc, 'forte', codec)
    expect(report).toEqual({ images: 5, compressed: 2 })

    // La photo : JPEG réduit à 1200 px, son masque de transparence gardé tel quel.
    const photo = streamOf(doc, refs.photo)
    expect(photo.contents).toHaveLength(1000)
    expect(String(photo.dict.get(PDFName.of('Width')))).toBe('1200')
    expect(String(photo.dict.get(PDFName.of('Height')))).toBe('800')
    expect(photo.dict.get(PDFName.of('SMask'))).toBe(refs.mask)
    expect(String(photo.dict.get(PDFName.of('Interpolate')))).toBe('true')
    expect(filterOf(doc, refs.mask)).toBe('/FlateDecode')

    // L'image brute est relue pixel par pixel, filtres PNG défaits.
    const raw = seen.find((s) => s.kind === 'pixels')!
    expect(raw.kind === 'pixels' && [...raw.rgba.subarray(0, 4)]).toEqual([...pixels.subarray(0, 3), 255])
    const screenshot = streamOf(doc, refs.screenshot)
    expect(filterOf(doc, refs.screenshot)).toBe('/DCTDecode')
    expect(screenshot.dict.has(PDFName.of('DecodeParms'))).toBe(false)

    expect(filterOf(doc, refs.cmyk)).toBe('/DCTDecode')
    expect(streamOf(doc, refs.cmyk).contents).toHaveLength(50_000)
    expect(streamOf(doc, refs.icon).contents).toHaveLength(2_000)

    // Le PDF s'enregistre et se relit.
    const reloaded = await PDFDocument.load(await doc.save())
    expect(reloaded.getPageCount()).toBe(1)
  })

  it('garde l’original quand le réencodage ne fait pas gagner assez', async () => {
    const { doc, refs } = await pdfWithImages()
    const codec: ImageCodec = { toJpeg: async (s) => ({ data: new Uint8Array(79_000), width: s.width, height: s.height }) }
    const report = await compressImages(doc, 'legere', codec)
    expect(streamOf(doc, refs.photo).contents).toHaveLength(80_000)
    expect(report.compressed).toBe(0)
  })
})
