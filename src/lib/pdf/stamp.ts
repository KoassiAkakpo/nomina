import type { Font, GlyphRun } from '@pdf-lib/fontkit'
import {
  beginText,
  concatTransformationMatrix,
  degrees,
  endText,
  PDFHexString,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingRgbColor,
  setFontAndSize,
  setGraphicsState,
  setTextMatrix,
  showText,
  StandardFonts,
  type PDFDocument,
  type PDFFont,
  type PDFName,
  type PDFOperator,
  type PDFPage,
} from 'pdf-lib'
import { fixTrueTypeSubset } from './fontkit-fix'
import { imagePageIndices, placeImage, placeText, placeWatermark, stampTexts, type PageBox, type StampOptions } from './stamp-layout'
import { isWinAnsi, mirrored, visualRuns, type FontFile, type Weight } from './text-runs'

export type { StampOptions } from './stamp-layout'

/** Polices Noto fournies par l'appelant (voir `fontsFor()`), pour les textes qu'Helvetica ne sait pas écrire. */
export type StampFonts = Partial<Record<FontFile, Uint8Array>>

interface UnicodeFont {
  pdf: PDFFont
  kit: Font
}

/** Un glyphe placé : `x`, `y` depuis l'origine du texte, en points. */
interface PlacedGlyph {
  font: UnicodeFont
  code: string
  x: number
  y: number
  /** Avance que le lecteur PDF appliquera seul après ce glyphe (sa largeur). */
  advance: number
}

type Line = { width: number; helvetica: PDFFont; text: string } | { width: number; glyphs: PlacedGlyph[] }

/**
 * Les polices standard du PDF ne couvrent que l'alphabet latin (accents compris).
 * Sans police Noto, les autres caractères sont remplacés par « ? » plutôt que de tout faire échouer.
 */
function encodable(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet())
  return [...text].map((c) => (supported.has(c.codePointAt(0)!) ? c : '?')).join('')
}

function boxOf(page: PDFPage): PageBox {
  return { ...page.getCropBox(), rotation: page.getRotation().angle }
}

/** Vrai si fontkit a rendu les glyphes de droite à gauche (il le fait seul pour l'arabe et l'hébreu). */
function laidOutBackwards(run: GlyphRun, input: string): boolean {
  const logical = [...input].map((c) => c.codePointAt(0)!).join(',')
  return run.glyphs.flatMap((g) => g.codePoints).join(',') !== logical
}

class StampWriter {
  private readonly unicode = new Map<FontFile, UnicodeFont>()
  private readonly fontKeys = new Map<PDFPage, Map<PDFFont, PDFName>>()

  private readonly doc: PDFDocument
  private readonly helvetica: Record<Weight, PDFFont>

  private constructor(doc: PDFDocument, helvetica: Record<Weight, PDFFont>) {
    this.doc = doc
    this.helvetica = helvetica
  }

  static async create(doc: PDFDocument, fonts: StampFonts): Promise<StampWriter> {
    const writer = new StampWriter(doc, {
      regular: await doc.embedFont(StandardFonts.Helvetica),
      bold: await doc.embedFont(StandardFonts.HelveticaBold),
    })
    const files = Object.entries(fonts) as [FontFile, Uint8Array][]
    if (files.length === 0) return writer
    // fontkit (~700 ko) n'est chargé que si un tampon sort de l'alphabet latin.
    const { default: fontkit } = await import('@pdf-lib/fontkit')
    doc.registerFontkit(fontkit)
    for (const [file, bytes] of files) {
      const kit = fontkit.create(bytes)
      fixTrueTypeSubset(kit)
      // Seuls les glyphes utilisés sont embarqués : quelques ko au lieu de la police entière.
      writer.unicode.set(file, { pdf: await doc.embedFont(bytes, { subset: true }), kit })
    }
    return writer
  }

  /** Met le texte en forme à la taille voulue : glyphes, positions et largeur. */
  layout(text: string, weight: Weight, size: number): Line {
    const helvetica = this.helvetica[weight]
    const fontOf = (script: string) => this.unicode.get(`${script}-${weight}` as FontFile)
    // Helvetica quand elle suffit, ou quand aucune police n'a été fournie (le texte aura des « ? »).
    if (isWinAnsi(text) || ![...this.unicode.keys()].some((f) => f.endsWith(weight))) {
      const label = encodable(helvetica, text)
      return { width: helvetica.widthOfTextAtSize(label, size), helvetica, text: label }
    }

    const glyphs: PlacedGlyph[] = []
    let pen = 0
    const runs = visualRuns(text, (script, cp) => fontOf(script)?.kit.hasGlyphForCodePoint(cp) ?? false)
    for (const run of runs) {
      // Une police manquante (téléchargement raté) : la police latine écrit les « ? ».
      const font = fontOf(run.script) ?? fontOf('latin') ?? [...this.unicode.values()][0]
      // De droite à gauche, « ( » s'écrit « ) » : fontkit ne le fait pas, on s'en charge.
      let input = run.rtl ? [...run.text].map(mirrored).join('') : run.text
      let shaped = font.kit.layout(input)
      // fontkit choisit le sens d'après l'écriture ; s'il ne correspond pas au sens voulu
      // (chiffres arabes dans un texte de gauche à droite, ponctuation dans de l'arabe), on retourne le texte.
      if (laidOutBackwards(shaped, input) !== run.rtl) {
        input = [...input].reverse().join('')
        shaped = font.kit.layout(input)
      }
      const codes = font.pdf.encodeText(input).asString().match(/.{4}/g) ?? []
      const scale = size / font.kit.unitsPerEm
      shaped.glyphs.forEach((glyph, i) => {
        const position = shaped.positions[i]
        glyphs.push({
          font,
          code: codes[i],
          x: pen + position.xOffset * scale,
          y: position.yOffset * scale,
          advance: glyph.advanceWidth * scale,
        })
        pen += position.xAdvance * scale
      })
    }
    return { width: pen, glyphs }
  }

  /** Écrit une ligne déjà mise en forme, son origine en (x, y), tournée de `angle` degrés. */
  draw(page: PDFPage, line: Line, at: { x: number; y: number; size: number; angle: number; gray: number; opacity?: number }) {
    if ('helvetica' in line) {
      page.drawText(line.text, {
        x: at.x,
        y: at.y,
        size: at.size,
        font: line.helvetica,
        color: rgb(at.gray, at.gray, at.gray),
        opacity: at.opacity,
        rotate: degrees(at.angle),
      })
      return
    }

    // Glyphe par glyphe, pour respecter les décalages calculés par fontkit (points et voyelles de l'arabe),
    // que `drawText` ignore. Les glyphes qui se suivent naturellement restent dans un même `Tj`.
    const radians = (at.angle * Math.PI) / 180
    const ops: PDFOperator[] = [pushGraphicsState()]
    if (at.opacity !== undefined) {
      const state = this.doc.context.obj({ Type: 'ExtGState', ca: at.opacity, CA: at.opacity })
      ops.push(setGraphicsState(page.node.newExtGState('GS', state)))
    }
    ops.push(
      concatTransformationMatrix(Math.cos(radians), Math.sin(radians), -Math.sin(radians), Math.cos(radians), at.x, at.y),
      beginText(),
      setFillingRgbColor(at.gray, at.gray, at.gray),
    )
    let font: UnicodeFont | undefined
    let next: { x: number; y: number } | undefined
    let pending = ''
    const flush = () => {
      if (pending) ops.push(showText(PDFHexString.of(pending)))
      pending = ''
    }
    for (const glyph of line.glyphs) {
      if (glyph.font !== font) {
        flush()
        font = glyph.font
        ops.push(setFontAndSize(this.fontKey(page, font.pdf), at.size))
      }
      if (!next || Math.abs(next.x - glyph.x) > 0.001 || Math.abs(next.y - glyph.y) > 0.001) {
        flush()
        ops.push(setTextMatrix(1, 0, 0, 1, glyph.x, glyph.y))
      }
      pending += glyph.code
      next = { x: glyph.x + glyph.advance, y: glyph.y }
    }
    flush()
    ops.push(endText(), popGraphicsState())
    page.pushOperators(...ops)
  }

  private fontKey(page: PDFPage, font: PDFFont): PDFName {
    let keys = this.fontKeys.get(page)
    if (!keys) this.fontKeys.set(page, (keys = new Map()))
    let key = keys.get(font)
    if (!key) keys.set(font, (key = page.node.newFontDictionary(font.name, font.ref)))
    return key
  }
}

/** Écrit les numéros, le texte, le filigrane et l'image demandés sur les pages du document. */
export async function stampDocument(doc: PDFDocument, options: StampOptions, fonts: StampFonts = {}): Promise<void> {
  const { numbering, text, watermark, image } = options
  if (!numbering && !text && !watermark?.text.trim() && !image) return
  const writer = await StampWriter.create(doc, fonts)
  const pages = doc.getPages()
  // L'image n'est embarquée qu'une fois, même si elle est sur toutes les pages.
  const embedded = image && (image.format === 'png' ? await doc.embedPng(image.data) : await doc.embedJpg(image.data))
  const imagePages = new Set(image ? imagePageIndices(pages.length, image.pages) : [])
  const texts = stampTexts(pages.length, options)
  const mark = watermark?.text.trim()
  // Le filigrane est le même partout : mis en forme une fois, à la taille 1, pour mesurer.
  const markWidth = mark ? writer.layout(mark, 'bold', 1).width : 0

  pages.forEach((page, i) => {
    const box = boxOf(page)

    if (mark) {
      const place = placeWatermark(box, markWidth)
      writer.draw(page, writer.layout(mark, 'bold', place.size), { ...place, gray: 0.55, opacity: watermark!.opacity })
    }

    // Sous les textes : un numéro de page posé au même endroit reste lisible.
    if (image && embedded && imagePages.has(i)) {
      const place = placeImage(box, image)
      page.drawImage(embedded, { x: place.x, y: place.y, width: place.width, height: place.height, rotate: degrees(place.angle) })
    }

    for (const [stamp, value] of [
      [numbering, texts[i].numbering],
      [text, texts[i].text],
    ] as const) {
      if (!stamp || !value) continue
      const line = writer.layout(value, 'regular', stamp.size)
      const place = placeText(box, stamp.position, line.width, stamp.size)
      writer.draw(page, line, { ...place, size: stamp.size, gray: 0 })
    }
  })
}
