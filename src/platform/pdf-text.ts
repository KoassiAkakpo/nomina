// Extraction du texte des pages avec pdf.js. pdf.js (~470 ko, plus son worker de 1,3 Mo)
// n'est chargé qu'au premier appel, quand on choisit d'associer les pages d'après leur texte.
// Il fait lui-même l'analyse dans son propre worker : l'interface ne se fige pas.

export type TextProgress = (done: number, total: number) => void

/** Renvoie le texte de chaque page, dans l'ordre. Une page sans texte (scan) donne une chaîne vide. */
export async function extractPageTexts(data: Uint8Array, onProgress?: TextProgress): Promise<string[]> {
  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  // pdf.js transfère le buffer à son worker : on lui passe une copie pour garder l'original.
  const task = pdfjs.getDocument({ data: data.slice() })
  try {
    const doc = await task.promise
    const texts: string[] = []
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      texts.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '))
      page.cleanup()
      onProgress?.(p, doc.numPages)
    }
    return texts
  } finally {
    await task.destroy()
  }
}
