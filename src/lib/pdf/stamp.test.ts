import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { degrees, PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { checkStampTemplate, stampTexts, type StampOptions } from './stamp-layout'
import { stampDocument, type StampFonts } from './stamp'
import { stampFonts } from './stamp-layout'

const require = createRequire(import.meta.url)
const noto = (path: string) => new Uint8Array(readFileSync(require.resolve(`@expo-google-fonts/${path}`)))
const FONTS: StampFonts = {
  'latin-regular': noto('noto-sans/400Regular/NotoSans_400Regular.ttf'),
  'arabic-regular': noto('noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf'),
  'arabic-bold': noto('noto-sans-arabic/700Bold/NotoSansArabic_700Bold.ttf'),
}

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

describe('stampDocument hors de l’alphabet latin', () => {
  it('écrit le cyrillique, les lettres africaines et l’arabe avec les polices Noto', async () => {
    const options: StampOptions = {
      date,
      numbering: { template: 'صفحة {n}', position: 'bas-centre', size: 10, start: 1, skipFirst: false },
      text: { template: 'Копия · Ŋom Ɓaa · {date:AAAA}', position: 'haut-gauche', size: 9 },
      watermark: { text: 'نسخة', opacity: 0.2 },
    }
    expect(stampFonts(1, options)).toEqual(['arabic-bold', 'arabic-regular', 'latin-regular'])

    const doc = await PDFDocument.create()
    doc.addPage([600, 800])
    await stampDocument(doc, options, FONTS)
    const saved = await doc.save()
    const [page] = await readTexts(saved)
    const all = page.items.map((i) => i.str).join('')

    expect(all).toContain('Копия · Ŋom Ɓaa · 2026')
    expect(all).not.toContain('?')
    // L'arabe est mis en forme : pdf.js retrouve les lettres d'origine, et le numéro reste « 1 ».
    for (const letter of 'صفحةنسخ') expect(all).toContain(letter)
    expect(all).toContain('1')
    // Seuls les glyphes utilisés sont embarqués : le PDF reste petit.
    expect(saved.length).toBeLessThan(60_000)
  })

  it('remplace par « ? » ce qu’aucune police ne couvre', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([600, 800])
    await stampDocument(doc, { date, text: { template: 'Ŋ 中', position: 'haut-gauche', size: 9 } }, FONTS)
    const [page] = await readTexts(await doc.save())
    expect(page.items.map((i) => i.str).join('')).toBe('Ŋ ?')
  })
})

/** PNG de 4 × 2 pixels rouges, fait ici. */
function tinyPng(): Uint8Array {
  const { deflateSync, crc32 } = require('node:zlib') as typeof import('node:zlib')
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length)
    head.write(type, 4, 'latin1')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])))
    return Buffer.concat([head, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(4, 0)
  ihdr.writeUInt32BE(2, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.from([0, ...Array(4).fill([255, 0, 0]).flat()])
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(Buffer.concat([row, row]))),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

/** Images peintes sur chaque page, avec leur rectangle à l'écran (origine en haut à gauche). */
async function readImages(data: Uint8Array) {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await getDocument({ data }).promise
  const pages = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const viewport = page.getViewport({ scale: 1 })
    const list = await page.getOperatorList()
    let ctm = viewport.transform
    const stack: number[][] = []
    const images: { x: number; y: number; width: number; height: number }[] = []
    list.fnArray.forEach((fn, i) => {
      if (fn === OPS.save) stack.push(ctm)
      else if (fn === OPS.restore) ctm = stack.pop() ?? ctm
      else if (fn === OPS.transform) ctm = Util.transform(ctm, list.argsArray[i])
      else if (fn === OPS.paintImageXObject) {
        // L'image occupe le carré unité : on en transforme deux coins opposés.
        const apply = (x: number, y: number) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]
        const [x1, y1] = apply(0, 0)
        const [x2, y2] = apply(1, 1)
        images.push({ x: Math.round(Math.min(x1, x2)), y: Math.round(Math.min(y1, y2)), width: Math.round(Math.abs(x2 - x1)), height: Math.round(Math.abs(y2 - y1)) })
      }
    })
    pages.push(images)
  }
  return pages
}

describe('tampon image', () => {
  it('pose l’image sur la dernière page seulement, en bas à droite, à l’endroit même sur une page pivotée', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([600, 800])
    doc.addPage([600, 800]).setRotation(degrees(90))
    const image = { data: tinyPng(), format: 'png' as const, pixelWidth: 4, pixelHeight: 2, position: 'bas-droite' as const, widthCm: 5, pages: 'derniere' as const }
    await stampDocument(doc, { date, image })
    const [first, last] = await readImages(await doc.save())
    expect(first).toEqual([])
    // La dernière page est vue en 800 × 600 : l'image fait 5 cm (142 pt) sur 71, à 28 pt des bords bas et droit.
    expect(last).toEqual([{ x: 800 - 28 - 142, y: 600 - 28 - 71, width: 142, height: 71 }])
  })

  it('embarque l’image une seule fois pour toutes les pages', async () => {
    const doc = await PDFDocument.create()
    for (let i = 0; i < 3; i++) doc.addPage([600, 800])
    await stampDocument(doc, { date, image: { data: tinyPng(), format: 'png', pixelWidth: 4, pixelHeight: 2, position: 'haut-gauche', widthCm: 3, pages: 'toutes' } })
    const saved = await doc.save()
    expect((await readImages(saved.slice())).map((p) => p.length)).toEqual([1, 1, 1])
    // Les trois pages renvoient au même objet image.
    const reloaded = await PDFDocument.load(saved)
    const refs = reloaded.getPages().map((page) => {
      const xobjects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
      return xobjects.values().map(String)
    })
    expect(refs.flat()).toHaveLength(3)
    expect(new Set(refs.flat()).size).toBe(1)
  })
})
