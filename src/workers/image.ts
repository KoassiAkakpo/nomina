import { wrap, type Remote } from 'comlink'
import type { ImageWorkerApi } from './image.worker'

let instance: Remote<ImageWorkerApi> | undefined
let thumbnails: Remote<ImageWorkerApi> | undefined

const create = () => wrap<ImageWorkerApi>(new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module' }))

/** Conversion d'images hors du fil principal : décodage, redimensionnement et encodage. */
export function imageWorker(): Remote<ImageWorkerApi> {
  instance ??= create()
  return instance
}

/** Un second worker pour les miniatures : la conversion n'attend pas qu'elles soient toutes faites. */
export function thumbnailWorker(): Remote<ImageWorkerApi> {
  thumbnails ??= create()
  return thumbnails
}
