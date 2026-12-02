import { describe, expect, it } from 'vitest'
import { defaultBookmarkLevel, rangesFromBookmarks, type Bookmark } from './bookmarks'
import { rangesEvery } from './ranges'

describe('rangesEvery', () => {
  it('coupe toutes les N pages, le dernier fichier pouvant être plus court', () => {
    expect(rangesEvery(10, 3)).toEqual([
      { start: 1, end: 3 },
      { start: 4, end: 6 },
      { start: 7, end: 9 },
      { start: 10, end: 10 },
    ])
    expect(rangesEvery(2, 1)).toEqual([{ start: 1, end: 1 }, { start: 2, end: 2 }])
  })

  it('refuse un nombre de pages invalide', () => {
    expect(() => rangesEvery(10, 0)).toThrow(/au moins 1/)
    expect(() => rangesEvery(10, 1.5)).toThrow(/entier/)
  })
})

describe('rangesFromBookmarks', () => {
  const bookmarks: Bookmark[] = [
    { title: 'Rapport', page: 1, level: 1 },
    { title: 'Introduction', page: 2, level: 2 },
    { title: 'Budget', page: 5, level: 2 },
    { title: 'Annexes', page: 9, level: 1 },
  ]

  it('fait un fichier par signet, jusqu’au signet suivant', () => {
    expect(rangesFromBookmarks(12, bookmarks, 1).sections).toEqual([
      { title: 'Rapport', range: { start: 1, end: 8 } },
      { title: 'Annexes', range: { start: 9, end: 12 } },
    ])
    expect(rangesFromBookmarks(12, bookmarks, 2).sections.map((s) => [s.title, s.range.start, s.range.end])).toEqual([
      ['Rapport', 1, 1],
      ['Introduction', 2, 4],
      ['Budget', 5, 8],
      ['Annexes', 9, 12],
    ])
  })

  it('met de côté les pages avant le premier signet et trie par page', () => {
    const split = rangesFromBookmarks(6, [{ title: 'B', page: 5, level: 1 }, { title: 'A', page: 3, level: 1 }], 1)
    expect(split.leadingPages).toEqual({ start: 1, end: 2 })
    expect(split.sections.map((s) => s.title)).toEqual(['A', 'B'])
  })

  it('garde le premier de deux signets sur la même page', () => {
    const split = rangesFromBookmarks(4, [{ title: 'Chapitre 1', page: 1, level: 1 }, { title: 'Début', page: 1, level: 2 }], 2)
    expect(split.sections).toEqual([{ title: 'Chapitre 1', range: { start: 1, end: 4 } }])
    expect(split.skipped.map((b) => b.title)).toEqual(['Début'])
  })

  it('ignore les signets hors du document', () => {
    expect(rangesFromBookmarks(3, [{ title: 'X', page: 7, level: 1 }], 1).sections).toEqual([])
  })
})

describe('defaultBookmarkLevel', () => {
  it('choisit le premier niveau qui donne au moins deux fichiers', () => {
    expect(defaultBookmarkLevel([{ title: 'Doc', page: 1, level: 1 }, { title: 'A', page: 2, level: 2 }])).toBe(2)
    expect(defaultBookmarkLevel([{ title: 'A', page: 1, level: 1 }, { title: 'B', page: 2, level: 1 }])).toBe(1)
    expect(defaultBookmarkLevel([])).toBe(1)
  })
})
