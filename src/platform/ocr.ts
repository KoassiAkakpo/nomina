// Reconnaissance du texte des pages scannées, avec tesseract.js, entièrement dans le navigateur.
// Le moteur (~3,9 Mo) et le modèle français (~0,7 Mo) sont servis par Nomina sous `ocr/`
// (voir vite.config.ts) : aucune requête ne part ailleurs. Chargés seulement au premier scan.

import { renderPages, type Progress } from './pdfjs'

/** Plus long côté de l'image passée à l'OCR : environ 200 dpi pour une page A4, assez pour du texte imprimé. */
const LONG_SIDE = 2400

/**
 * Reconnaît le texte des pages demandées (numéros à partir de 1). `onProgress(0, 0)` pendant le
 * chargement du moteur, puis le nombre de pages lues. Une annulation par `signal` rend ce qui a été lu.
 */
export async function recognizePages(
  data: Uint8Array,
  pages: number[],
  onProgress?: Progress,
  signal?: AbortSignal,
): Promise<Map<number, string>> {
  const { createWorker, OEM } = await import('tesseract.js')
  const base = new URL(`${import.meta.env.BASE_URL}ocr/`, location.href).href
  const worker = await createWorker('fra', OEM.LSTM_ONLY, {
    workerPath: `${base}worker.min.js`,
    corePath: base,
    langPath: base,
    workerBlobURL: false,
    // Le service worker garde déjà ces fichiers : pas de seconde copie dans IndexedDB.
    cacheMethod: 'none',
  })
  const texts = new Map<number, string>()
  try {
    onProgress?.(0, pages.length)
    await renderPages(
      data,
      pages,
      LONG_SIDE,
      async (page, canvas) => {
        const { data: result } = await worker.recognize(canvas)
        texts.set(page, result.text)
        onProgress?.(texts.size, pages.length)
      },
      signal,
    )
  } finally {
    await worker.terminate()
  }
  return texts
}
