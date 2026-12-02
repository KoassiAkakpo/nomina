// Découpe d'après les signets (le sommaire cliquable du PDF). Sans dépendance à pdf.js :
// les signets sont lus ailleurs, ici on ne fait que calculer les plages de pages.

import type { PageRange } from './ranges'

export interface Bookmark {
  title: string
  /** Page visée, à partir de 1. */
  page: number
  /** Profondeur dans le sommaire : 1 pour un signet principal, 2 pour un sous-signet… */
  level: number
}

export interface BookmarkSection {
  title: string
  range: PageRange
}

export interface BookmarkSplit {
  sections: BookmarkSection[]
  /** Pages avant le premier signet. Elles ne vont dans aucun fichier. */
  leadingPages?: PageRange
  /** Signets qui visent la même page qu'un signet précédent : ils ne donnent pas de fichier. */
  skipped: Bookmark[]
}

/**
 * Un fichier par signet, jusqu'au niveau `maxLevel` : chaque fichier va de la page du signet
 * jusqu'à la page avant le signet suivant. Les signets sont pris dans l'ordre des pages.
 */
export function rangesFromBookmarks(pageCount: number, bookmarks: Bookmark[], maxLevel: number): BookmarkSplit {
  const kept = bookmarks
    .filter((b) => b.level <= maxLevel && b.page >= 1 && b.page <= pageCount)
    .map((b, i) => ({ b, i }))
    .sort((x, y) => x.b.page - y.b.page || x.i - y.i)
    .map(({ b }) => b)

  const starts: Bookmark[] = []
  const skipped: Bookmark[] = []
  for (const b of kept) {
    if (starts.length > 0 && starts[starts.length - 1].page === b.page) skipped.push(b)
    else starts.push(b)
  }

  const sections = starts.map((b, i) => ({
    title: b.title,
    range: { start: b.page, end: i + 1 < starts.length ? starts[i + 1].page - 1 : pageCount },
  }))
  const first = starts[0]?.page
  const leadingPages = first && first > 1 ? { start: 1, end: first - 1 } : undefined
  return { sections, leadingPages, skipped }
}

/**
 * Niveau proposé : le premier qui donne au moins deux fichiers. Un PDF dont le seul signet principal
 * est le titre du document sera donc découpé par chapitres.
 */
export function defaultBookmarkLevel(bookmarks: Bookmark[]): number {
  const deepest = Math.max(1, ...bookmarks.map((b) => b.level))
  for (let level = 1; level <= deepest; level++) {
    if (bookmarks.filter((b) => b.level <= level).length >= 2) return level
  }
  return 1
}
