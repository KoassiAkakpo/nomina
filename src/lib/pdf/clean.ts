import { PDFDocument, PDFName, type PDFPage } from 'pdf-lib'

// Les PDF produits par Nomina ne disent rien de leur origine : ni auteur, ni titre, ni logiciel,
// ni dates, ni les métadonnées que certains logiciels accrochent à chaque page.

/** Un document vide, sans dictionnaire d'informations (pdf-lib y mettrait son nom et des dates). */
export function createCleanDocument(): Promise<PDFDocument> {
  return PDFDocument.create({ updateMetadata: false })
}

/** Métadonnées d'une page : XMP, données privées (Illustrator, Photoshop) et date de modification. */
const PAGE_METADATA = ['Metadata', 'PieceInfo', 'LastModified'].map((key) => PDFName.of(key))

export function cleanPage(page: PDFPage): PDFPage {
  for (const key of PAGE_METADATA) page.node.delete(key)
  return page
}
