import { PDFDocument, degrees } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { assemblePdf } from './assemble'

/** PDF dont les pages ont pour largeur `base`, `base + 1`… pour les reconnaître. */
async function makePdf(pages: number, base: number, rotate = 0) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([base + i, 100]).setRotation(degrees(rotate))
  return doc.save()
}

async function describe_(data: Uint8Array) {
  const doc = await PDFDocument.load(data)
  return doc.getPages().map((p) => `${p.getWidth()}@${p.getRotation().angle}`)
}

describe('assemblePdf', () => {
  it('fusionne, réordonne et fait pivoter les pages', async () => {
    const a = await makePdf(3, 200)
    const b = await makePdf(2, 300, 90)
    const { pdf: out } = await assemblePdf(
      [a, b],
      [
        { source: 1, index: 1, rotation: 0 },
        { source: 0, index: 2, rotation: 90 },
        { source: 0, index: 0, rotation: 270 },
        { source: 1, index: 0, rotation: 270 },
      ],
    )
    // La rotation s'ajoute à celle de la page : 90 + 270 = 0.
    expect(await describe_(out)).toEqual(['301@90', '202@90', '200@270', '300@0'])
  })

  it('accepte deux fois la même page', async () => {
    const a = await makePdf(1, 200)
    const { pdf: out } = await assemblePdf([a], [{ source: 0, index: 0, rotation: 0 }, { source: 0, index: 0, rotation: 180 }])
    expect(await describe_(out)).toEqual(['200@0', '200@180'])
  })

  it('signale une page qui n’existe pas', async () => {
    const a = await makePdf(2, 200)
    await expect(assemblePdf([a], [{ source: 0, index: 5, rotation: 0 }])).rejects.toThrow(/Page 6 introuvable/)
    await expect(assemblePdf([a], [])).rejects.toThrow(/Aucune page/)
  })

  it('suit la progression', async () => {
    const a = await makePdf(2, 200)
    const seen: string[] = []
    await assemblePdf([a], [{ source: 0, index: 0, rotation: 0 }, { source: 0, index: 1, rotation: 0 }], {
      onProgress: (d, t) => seen.push(`${d}/${t}`),
    })
    expect(seen).toEqual(['1/2', '2/2'])
  })
})
