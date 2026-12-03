// Lecture du PDF avec pdf.js : texte des pages et signets. pdf.js (~470 ko, plus son worker
// de 1,3 Mo) n'est chargé qu'au premier appel, quand on choisit un mode qui en a besoin.
// Il fait lui-même l'analyse dans son propre worker : l'interface ne se fige pas.

import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Bookmark } from '@/lib/pdf/bookmarks'

export type Progress = (done: number, total: number) => void

async function withDocument<T>(data: Uint8Array, read: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  // pdf.js transfère le buffer à son worker : on lui passe une copie pour garder l'original.
  const task = pdfjs.getDocument({ data: data.slice() })
  try {
    return await read(await task.promise)
  } finally {
    await task.destroy()
  }
}

/** Renvoie le texte de chaque page, dans l'ordre. Une page sans texte (scan) donne une chaîne vide. */
export function extractPageTexts(data: Uint8Array, onProgress?: Progress): Promise<string[]> {
  return withDocument(data, async (doc) => {
    const texts: string[] = []
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      texts.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '))
      page.cleanup()
      onProgress?.(p, doc.numPages)
    }
    return texts
  })
}

interface OutlineNode {
  title: string
  dest: string | unknown[] | null
  items: OutlineNode[]
}

/**
 * Renvoie les signets dans l'ordre du sommaire, avec leur page et leur niveau.
 * Les signets qui ne visent pas une page du document (lien web, cible cassée) sont ignorés.
 */
export function extractBookmarks(data: Uint8Array): Promise<Bookmark[]> {
  return withDocument(data, async (doc) => {
    const bookmarks: Bookmark[] = []
    const pageOf = async (dest: OutlineNode['dest']): Promise<number | undefined> => {
      const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      const target = explicit?.[0]
      if (typeof target === 'number') return target + 1
      if (target && typeof target === 'object') return (await doc.getPageIndex(target as Parameters<typeof doc.getPageIndex>[0])) + 1
      return undefined
    }
    const walk = async (nodes: OutlineNode[], level: number) => {
      for (const node of nodes) {
        const page = await pageOf(node.dest).catch(() => undefined)
        if (page) bookmarks.push({ title: node.title.trim(), page, level })
        await walk(node.items ?? [], level + 1)
      }
    }
    await walk(((await doc.getOutline()) ?? []) as OutlineNode[], 1)
    return bookmarks
  })
}

/**
 * Rend les pages demandées (numéros à partir de 1) sur un canvas de la taille voulue (`size`),
 * et les passe une par une à `onPage`. S'arrête entre deux pages si `signal` est annulé.
 */
export function renderPages(
  data: Uint8Array,
  pages: number[],
  /** Côté le plus long en pixels, ou l'échelle d'après la taille de la page en points. */
  size: number | ((width: number, height: number) => number),
  onPage: (page: number, canvas: HTMLCanvasElement) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  return withDocument(data, async (doc) => {
    for (const p of pages) {
      if (signal?.aborted) return
      const page = await doc.getPage(p)
      const base = page.getViewport({ scale: 1 })
      const scale = typeof size === 'number' ? size / Math.max(base.width, base.height) : size(base.width, base.height)
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      page.cleanup()
      await onPage(p, canvas)
    }
  })
}

/**
 * Rend une miniature de chaque page (côté le plus long : `size` pixels CSS) et la passe à `onThumb`
 * sous forme d'URL blob, au fur et à mesure. L'appelant libère les URL avec `URL.revokeObjectURL`.
 * S'arrête entre deux pages si `signal` est annulé.
 */
export function renderThumbnails(
  data: Uint8Array,
  onThumb: (index: number, url: string) => void,
  { size = 140, signal }: { size?: number; signal?: AbortSignal } = {},
): Promise<void> {
  return withDocument(data, async (doc) => {
    const density = Math.min(2, globalThis.devicePixelRatio || 1)
    for (let p = 1; p <= doc.numPages; p++) {
      if (signal?.aborted) return
      const page = await doc.getPage(p)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: (size / Math.max(base.width, base.height)) * density })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      page.cleanup()
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (blob && !signal?.aborted) onThumb(p - 1, URL.createObjectURL(blob))
    }
  })
}
