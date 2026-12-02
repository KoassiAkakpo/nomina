import { degrees, PDFDocument } from 'pdf-lib'
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { checkStampTemplate, stampTexts, type StampOptions } from './stamp-layout'
import { stampDocument } from './stamp'

const date = new Date(2026, 11, 2)

describe('stampTexts', () => {
  it('numérote les pages', () => {
    const texts = stampTexts(3, { date, numbering: { template: 'Page {n} sur {total}', position: 'bas-centre', size: 10, start: 1, skipFirst: false } })
    expect(texts.map((t) => t.numbering)).toEqual(['Page 1 sur 3', 'Page 2 sur 3', 'Page 3 sur 3'])
  })

  it('saute la couverture et commence au numéro voulu', () => {
    const texts = stampTexts(3, { date, numbering: { template: '{n}/{total}', position: 'bas-centre', size: 10, start: 5, skipFirst: true } })
    expect(texts.map((t) => t.numbering)).toEqual([undefined, '5/6', '6/6'])
  })

  it('écrit un texte libre avec la date', () => {
    const texts = stampTexts(2, { date, text: { template: 'Reçu le {date:JJ/MM/AAAA}', position: 'haut-droite', size: 9 } })
    expect(texts.map((t) => t.text)).toEqual(['Reçu le 02/12/2026', 'Reçu le 02/12/2026'])
  })
})

describe('checkStampTemplate', () => {
  it('repère les erreurs', () => {
    expect(checkStampTemplate('Page {n}')).toBeUndefined()
    expect(checkStampTemplate('{page}')).toMatch(/Variable inconnue : \{page\}/)
    expect(checkStampTemplate('{n')).toBeDefined()
    expect(checkStampTemplate(' ')).toMatch(/vide/)
  })
})

/** Textes de chaque page, avec leur position à l'écran (origine en haut à gauche, comme on voit la page). */
async function readTexts(data: Uint8Array) {
  const doc = await getDocument({ data }).promise
  const pages = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const viewport = page.getViewport({ scale: 1 })
    const items = (await page.getTextContent()).items.flatMap((item) => {
      if (!('str' in item) || !item.str.trim()) return []
      const [, , , , x, y] = Util.transform(viewport.transform, item.transform)
      return [{ str: item.str, x: Math.round(x), y: Math.round(y) }]
    })
    pages.push({ width: viewport.width, height: viewport.height, items })
  }
  return pages
}

describe('stampDocument', () => {
  const options: StampOptions = {
    date,
    numbering: { template: 'Page {n} sur {total}', position: 'bas-centre', size: 10, start: 1, skipFirst: false },
    text: { template: 'Copie du {date:JJ/MM/AAAA} 🙂', position: 'haut-gauche', size: 9 },
    watermark: { text: 'COPIE', opacity: 0.2 },
  }

  it('place les textes là où on les voit, même sur une page pivotée', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([600, 800])
    doc.addPage([600, 800]).setRotation(degrees(90))
    await stampDocument(doc, options)
    const pages = await readTexts(await doc.save())

    for (const page of pages) {
      const find = (prefix: string) => page.items.find((i) => i.str.startsWith(prefix))!
      // Le numéro est en bas, à peu près au centre (l'origine du texte est à sa gauche).
      const number = find('Page ')
      expect(number.y).toBeGreaterThan(page.height - 40)
      expect(Math.abs(number.x + 25 - page.width / 2)).toBeLessThan(30)
      // Le texte libre est en haut à gauche, et l'emoji est remplacé.
      const text = find('Copie du')
      expect(text.str).toBe('Copie du 02/12/2026 ?')
      expect(text.x).toBeLessThan(40)
      expect(text.y).toBeLessThan(50)
      expect(page.items.some((i) => i.str === 'COPIE')).toBe(true)
    }
    expect(pages[1].width).toBe(800)
    expect(pages.map((p) => p.items.find((i) => i.str.startsWith('Page '))!.str)).toEqual(['Page 1 sur 2', 'Page 2 sur 2'])
  })
})
