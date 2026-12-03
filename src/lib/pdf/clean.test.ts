import { PDFDocument, PDFName } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { assemblePdf } from './assemble'
import { splitPdf } from './split'

/** Un PDF bavard : auteur, titre, logiciel, et des métadonnées accrochées à chaque page. */
async function talkativePdf() {
  const doc = await PDFDocument.create()
  doc.setAuthor('Awa Diop')
  doc.setTitle('Fiches de paie confidentielles')
  doc.setCreator('Logiciel RH')
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([200, 200])
    page.node.set(PDFName.of('Metadata'), doc.context.flateStream('<x:xmpmeta>Awa Diop</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' }))
    page.node.set(PDFName.of('PieceInfo'), doc.context.obj({ Illustrator: { Private: 'calques' } }))
    page.node.set(PDFName.of('LastModified'), doc.context.obj('D:20260101000000'))
  }
  return doc.save()
}

async function metadataOf(data: Uint8Array) {
  const task = getDocument({ data: data.slice() })
  const doc = await task.promise
  const { info, metadata } = await doc.getMetadata()
  const text = new TextDecoder('latin1').decode(data)
  await task.destroy()
  return { info, metadata, text }
}

describe('PDF produits sans métadonnées', () => {
  it('la découpe ne garde ni l’auteur, ni le titre, ni le logiciel, ni les métadonnées des pages', async () => {
    const [out] = await splitPdf(await talkativePdf(), [{ start: 1, end: 2 }])
    const { info, metadata, text } = await metadataOf(out)
    expect(info).not.toHaveProperty('Author')
    expect(info).not.toHaveProperty('Title')
    expect(info).not.toHaveProperty('Producer')
    expect(info).not.toHaveProperty('Creator')
    expect(metadata).toBeNull()
    expect(text).not.toMatch(/Awa|pdf-lib|Illustrator|PieceInfo|LastModified|\/Metadata/)
  })

  it('la fusion non plus', async () => {
    const source = await talkativePdf()
    const { pdf: out } = await assemblePdf([source], [{ source: 0, index: 1, rotation: 0 }, { source: 0, index: 0, rotation: 90 }])
    const { info, text } = await metadataOf(out)
    expect(info).not.toHaveProperty('Author')
    expect(info).not.toHaveProperty('Producer')
    expect(text).not.toMatch(/Awa|pdf-lib|Illustrator|PieceInfo|\/Metadata/)
  })
})
