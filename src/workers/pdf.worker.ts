import { withoutMetadata } from '@/lib/image/metadata'
import { expose, transfer } from 'comlink'
import { getPageCount, splitPdf, type PageRange, type ProgressCallback } from '@/lib/pdf/split'
import { assemblePdf, type PageSpec } from '@/lib/pdf/assemble'
import type { CompressionLevel, ImageCodec } from '@/lib/pdf/compress'
import { imageToPdf } from '@/lib/pdf/from-image'
import { fitWithin } from '@/lib/image/size'
import type { StampFonts, StampOptions } from '@/lib/pdf/stamp'
import { zipFiles } from '@/lib/zip'

/** Décode et réencode les images du PDF avec le canvas du worker. */
const canvasCodec: ImageCodec = {
  async toJpeg(source, maxSide, quality) {
    let bitmap: ImageBitmap
    try {
      bitmap =
        source.kind === 'jpeg'
          ? await createImageBitmap(new Blob([source.data as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
          : await createImageBitmap(new ImageData(source.rgba as Uint8ClampedArray<ArrayBuffer>, source.width, source.height))
    } catch {
      return null // JPEG que le navigateur ne sait pas lire (CMJN exotique, abîmé) : l'image reste telle quelle.
    }
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide)
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    return { data: withoutMetadata(new Uint8Array(await blob.arrayBuffer()), 'image/jpeg'), width, height }
  },
}

const api = {
  getPageCount,

  async splitPdf(pdf: Uint8Array, ranges: PageRange[], onProgress?: ProgressCallback) {
    const outputs = await splitPdf(pdf, ranges, onProgress)
    return transfer(outputs, outputs.map((o) => o.buffer as ArrayBuffer))
  },

  /** Découpe et zippe dans le worker : un seul buffer revient au fil principal. */
  async splitToZip(pdf: Uint8Array, ranges: PageRange[], names: string[], onProgress?: ProgressCallback) {
    if (names.length !== ranges.length) throw new Error('Il faut autant de noms que de plages de pages.')
    const outputs = await splitPdf(pdf, ranges, onProgress)
    const zip = zipFiles(outputs.map((data, i) => ({ name: names[i], data })))
    return transfer(zip, [zip.buffer as ArrayBuffer])
  },

  /** Une page A4 avec l'image centrée : une photo de reçu ajoutée à la fusion. */
  async imageToPdf(data: Uint8Array, format: 'jpeg' | 'png') {
    const pdf = await imageToPdf(data, format)
    return transfer(pdf, [pdf.buffer as ArrayBuffer])
  },

  /** Fusionne des pages de plusieurs PDF en un seul, avec d'éventuels numéros et tampons. */
  async assemble(
    sources: Uint8Array[],
    pages: PageSpec[],
    { stamps, fonts, compression }: { stamps?: StampOptions; fonts?: StampFonts; compression?: CompressionLevel },
    onProgress?: ProgressCallback,
  ) {
    const result = await assemblePdf(sources, pages, {
      stamps,
      fonts,
      compression: compression && { level: compression, codec: canvasCodec },
      onProgress,
    })
    return transfer(result, [result.pdf.buffer as ArrayBuffer])
  },
}

export type PdfWorkerApi = typeof api

expose(api)
