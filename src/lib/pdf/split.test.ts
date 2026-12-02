import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { describePdfError } from './errors'
import { getPageCount, rangesForRows, splitPdf } from './split'

async function makePdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([100 + i, 100])
  return doc.save()
}

describe('rangesForRows', () => {
  it('répartit les pages à parts égales', () => {
    expect(rangesForRows(6, 3)).toEqual([{ start: 1, end: 2 }, { start: 3, end: 4 }, { start: 5, end: 6 }])
  })

  it('refuse une répartition qui ne tombe pas juste', () => {
    expect(() => rangesForRows(7, 3)).toThrow(/parts égales/)
    expect(() => rangesForRows(3, 0)).toThrow(/aucune ligne/)
  })
})

describe('splitPdf', () => {
  it('produit un PDF par plage avec les bonnes pages', async () => {
    const [a, b] = await splitPdf(await makePdf(5), [{ start: 1, end: 2 }, { start: 5, end: 5 }])
    expect(await getPageCount(a)).toBe(2)
    const docB = await PDFDocument.load(b)
    expect(docB.getPage(0).getWidth()).toBe(104)
  })

  it('refuse une plage hors du document', async () => {
    await expect(splitPdf(await makePdf(2), [{ start: 2, end: 3 }])).rejects.toThrow(/invalide/)
  })
})

describe('describePdfError', () => {
  it('explique un fichier qui n’est pas un PDF', async () => {
    const error = await getPageCount(new TextEncoder().encode('bonjour')).catch((e: unknown) => e)
    expect(describePdfError(error)).toMatch(/pas être un PDF valide/)
  })

  it('explique un PDF protégé', () => {
    expect(describePdfError(new Error('Input document to `PDFDocument.load` is encrypted.'))).toMatch(/mot de passe/)
  })
})

describe('splitPdf : progression', () => {
  it('signale chaque fichier produit', async () => {
    const calls: [number, number][] = []
    await splitPdf(await makePdf(4), rangesForRows(4, 2), (done, total) => calls.push([done, total]))
    expect(calls).toEqual([[1, 2], [2, 2]])
  })
})
