import { wrap, type Remote } from 'comlink'
import type { ImageWorkerApi } from './image.worker'

let instance: Remote<ImageWorkerApi> | undefined

/** Conversion d'images hors du fil principal : décodage, redimensionnement et encodage. */
export function imageWorker(): Remote<ImageWorkerApi> {
  instance ??= wrap<ImageWorkerApi>(new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module' }))
  return instance
}
