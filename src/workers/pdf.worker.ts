import { expose, transfer } from 'comlink'
import { getPageCount, splitPdf, type PageRange, type ProgressCallback } from '@/lib/pdf/split'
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
}

export type PdfWorkerApi = typeof api

expose(api)
