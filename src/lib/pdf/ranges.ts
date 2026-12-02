// Sans dépendance à pdf-lib : importable dans le bundle principal sans l'alourdir.

/** Plage de pages, numérotées à partir de 1, bornes incluses. */
export interface PageRange {
  start: number
  end: number
}

/**
 * Répartit les pages à parts égales entre les lignes du fichier Excel.
 * 12 pages et 4 lignes donnent 3 pages par ligne. Lève une erreur si ça ne tombe pas juste.
 */
export function rangesForRows(pageCount: number, rowCount: number): PageRange[] {
  if (rowCount <= 0) throw new Error('Le fichier Excel ne contient aucune ligne.')
  if (pageCount % rowCount !== 0) {
    throw new Error(`Le PDF a ${pageCount} pages pour ${rowCount} lignes : impossible de les répartir à parts égales.`)
  }
  const size = pageCount / rowCount
  return Array.from({ length: rowCount }, (_, i) => ({ start: i * size + 1, end: (i + 1) * size }))
}

/** Coupe toutes les `size` pages. Le dernier fichier peut en avoir moins : 10 pages par 3 donnent 3, 3, 3 et 1. */
export function rangesEvery(pageCount: number, size: number): PageRange[] {
  if (!Number.isInteger(size) || size < 1) throw new Error('Le nombre de pages par fichier doit être un entier d’au moins 1.')
  return Array.from({ length: Math.ceil(pageCount / size) }, (_, i) => ({
    start: i * size + 1,
    end: Math.min((i + 1) * size, pageCount),
  }))
}
