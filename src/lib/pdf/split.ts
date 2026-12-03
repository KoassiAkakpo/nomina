import { PDFDocument } from 'pdf-lib'
import { cleanPage, createCleanDocument } from './clean'
import type { PageRange } from './ranges'

export { rangesForRows, type PageRange } from './ranges'

export async function getPageCount(pdf: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false })
  return doc.getPageCount()
}

export type ProgressCallback = (done: number, total: number) => void

/** Crée un PDF par plage, sans les métadonnées de la source. Le PDF source n'est chargé qu'une fois. */
export async function splitPdf(pdf: Uint8Array, ranges: PageRange[], onProgress?: ProgressCallback): Promise<Uint8Array[]> {
  const source = await PDFDocument.load(pdf, { updateMetadata: false })
  const pageCount = source.getPageCount()
  const outputs: Uint8Array[] = []

  for (const { start, end } of ranges) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > pageCount) {
      throw new Error(`Plage de pages invalide : ${start}-${end} (le PDF a ${pageCount} pages).`)
    }
    const doc = await createCleanDocument()
    const indices = Array.from({ length: end - start + 1 }, (_, i) => start - 1 + i)
    for (const page of await doc.copyPages(source, indices)) doc.addPage(cleanPage(page))
    outputs.push(await doc.save())
    onProgress?.(outputs.length, ranges.length)
  }
  return outputs
}
