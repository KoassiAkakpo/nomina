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
