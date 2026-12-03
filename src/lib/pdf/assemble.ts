import { degrees, PDFDocument, type PDFPage } from 'pdf-lib'
import { cleanPage, createCleanDocument } from './clean'
import { compressImages, type CompressionLevel, type CompressionReport, type ImageCodec } from './compress'
import type { ProgressCallback } from './split'
import { stampDocument, type StampFonts, type StampOptions } from './stamp'

/** Une page du PDF final : la page `index` (à partir de 0) du fichier `source`, tournée en plus de `rotation` degrés. */
export interface PageSpec {
  source: number
  index: number
  /** Rotation ajoutée à celle de la page, dans le sens des aiguilles d'une montre : 0, 90, 180 ou 270. */
  rotation: number
}

/**
 * Assemble un PDF à partir de pages prises dans plusieurs PDF, dans l'ordre de `pages`.
 * Chaque source n'est chargée qu'une fois, et seules les pages utilisées sont copiées.
 * `stamps` ajoute ensuite numéros, texte et filigrane, d'après la rotation finale des pages, avec les
 * polices `fonts` pour les textes hors de l'alphabet latin. `compression` allège les images (voir compress.ts).
 * Le résultat n'a aucune métadonnée (voir clean.ts).
 */
export async function assemblePdf(
  sources: Uint8Array[],
  pages: PageSpec[],
  {
    stamps,
    fonts,
    compression,
    onProgress,
  }: { stamps?: StampOptions; fonts?: StampFonts; compression?: { level: CompressionLevel; codec: ImageCodec }; onProgress?: ProgressCallback } = {},
): Promise<{ pdf: Uint8Array; compression?: CompressionReport }> {
  if (pages.length === 0) throw new Error('Aucune page à assembler.')
  const out = await createCleanDocument()
  const loaded = new Map<number, PDFDocument>()

  // Les pages de chaque source sont copiées en une fois (les ressources partagées ne sont copiées qu'une fois).
  const copies = new Map<number, Map<number, PDFPage>>()
  for (const s of new Set(pages.map((p) => p.source))) {
    const data = sources[s]
    if (!data) throw new Error(`Fichier source introuvable : ${s}.`)
    const doc = await PDFDocument.load(data, { updateMetadata: false })
    loaded.set(s, doc)
    const indices = [...new Set(pages.filter((p) => p.source === s).map((p) => p.index))]
    for (const i of indices) {
      if (!Number.isInteger(i) || i < 0 || i >= doc.getPageCount()) {
        throw new Error(`Page ${i + 1} introuvable dans le fichier ${s + 1} (il a ${doc.getPageCount()} pages).`)
      }
    }
    const copied = await out.copyPages(doc, indices)
    copies.set(s, new Map(indices.map((i, k) => [i, copied[k]])))
  }

  const used = new Set<PDFPage>()
  for (const [n, spec] of pages.entries()) {
    let page = copies.get(spec.source)!.get(spec.index)!
    // Une même page peut apparaître deux fois : il faut alors une seconde copie.
    if (used.has(page)) [page] = await out.copyPages(loaded.get(spec.source)!, [spec.index])
    used.add(page)
    const rotation = (((page.getRotation().angle + spec.rotation) % 360) + 360) % 360
    page.setRotation(degrees(rotation))
    out.addPage(cleanPage(page))
    onProgress?.(n + 1, pages.length)
  }
  // Avant les tampons : une signature ajoutée ensuite reste nette.
  const report = compression && (await compressImages(out, compression.level, compression.codec))
  if (stamps) await stampDocument(out, stamps, fonts)
  return { pdf: await out.save(), compression: report }
}
