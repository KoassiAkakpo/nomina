import { degrees, rgb, StandardFonts, type PDFDocument, type PDFFont, type PDFPage } from 'pdf-lib'
import { placeText, placeWatermark, stampTexts, type PageBox, type StampOptions } from './stamp-layout'

export type { StampOptions } from './stamp-layout'

/**
 * Les polices standard du PDF ne couvrent que l'alphabet latin (accents compris).
 * Les autres caractères (emoji, autres alphabets) sont remplacés par « ? » plutôt que de tout faire échouer.
 */
function encodable(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet())
  return [...text].map((c) => (supported.has(c.codePointAt(0)!) ? c : '?')).join('')
}

function boxOf(page: PDFPage): PageBox {
  return { ...page.getCropBox(), rotation: page.getRotation().angle }
}

/** Écrit les numéros, le texte et le filigrane demandés sur toutes les pages du document. */
export async function stampDocument(doc: PDFDocument, options: StampOptions): Promise<void> {
  const { numbering, text, watermark } = options
  if (!numbering && !text && !watermark?.text.trim()) return
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const pages = doc.getPages()
  const texts = stampTexts(pages.length, options)

  pages.forEach((page, i) => {
    const box = boxOf(page)

    if (watermark?.text.trim()) {
      const label = encodable(bold, watermark.text.trim())
      const place = placeWatermark(box, bold.widthOfTextAtSize(label, 1))
      page.drawText(label, {
        x: place.x,
        y: place.y,
        size: place.size,
        font: bold,
        color: rgb(0.55, 0.55, 0.55),
        opacity: watermark.opacity,
        rotate: degrees(place.angle),
      })
    }

    for (const [stamp, value] of [
      [numbering, texts[i].numbering],
      [text, texts[i].text],
    ] as const) {
      if (!stamp || !value) continue
      const label = encodable(regular, value)
      const place = placeText(box, stamp.position, regular.widthOfTextAtSize(label, stamp.size), stamp.size)
      page.drawText(label, { x: place.x, y: place.y, size: stamp.size, font: regular, color: rgb(0, 0, 0), rotate: degrees(place.angle) })
    }
  })
}
