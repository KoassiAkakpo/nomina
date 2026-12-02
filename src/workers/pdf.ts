import { wrap, type Remote } from 'comlink'
import type { PdfWorkerApi } from './pdf.worker'

let instance: Remote<PdfWorkerApi> | undefined

/** Traitements PDF hors du fil principal, pour ne pas figer l'interface sur les gros fichiers. */
export function pdfWorker(): Remote<PdfWorkerApi> {
  instance ??= wrap<PdfWorkerApi>(new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' }))
  return instance
}
