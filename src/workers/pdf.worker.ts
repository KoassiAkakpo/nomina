import { expose, transfer } from 'comlink'
import { getPageCount, splitPdf, type PageRange, type ProgressCallback } from '@/lib/pdf/split'
import { assemblePdf, type PageSpec } from '@/lib/pdf/assemble'
import { imageToPdf } from '@/lib/pdf/from-image'
import type { StampFonts, StampOptions } from '@/lib/pdf/stamp'
import { zipFiles } from '@/lib/zip'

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
  async assemble(sources: Uint8Array[], pages: PageSpec[], stamps?: StampOptions, fonts?: StampFonts, onProgress?: ProgressCallback) {
    const pdf = await assemblePdf(sources, pages, { stamps, fonts, onProgress })
    return transfer(pdf, [pdf.buffer as ArrayBuffer])
  },
}

export type PdfWorkerApi = typeof api

expose(api)
