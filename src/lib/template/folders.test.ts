import { describe, expect, it } from 'vitest'
import { compileTemplate, folderSegments, placeFiles } from './folders'

describe('folderSegments', () => {
  it('découpe sur / et \\ et nettoie chaque niveau', () => {
    expect(folderSegments('2026/12')).toEqual(['2026', '12'])
    expect(folderSegments(' Dakar \\ Plateau: Sud ')).toEqual(['Dakar', 'Plateau_ Sud'])
  })

  it('ignore les niveaux vides, « . » et « .. »', () => {
    expect(folderSegments('/../Dakar//./ /')).toEqual(['Dakar'])
    expect(folderSegments('')).toEqual([])
  })
})

describe('compileTemplate', () => {
  it('renvoie les jetons ou l’erreur', () => {
    expect(compileTemplate('{a}', 'vide').tokens).toHaveLength(1)
    expect(compileTemplate('  ', 'vide').error).toEqual({ message: 'vide' })
    expect(compileTemplate('{a', 'vide').error?.position).toBeTypeOf('number')
  })
})

describe('placeFiles', () => {
  it('dédoublonne dossier par dossier', () => {
    const r = placeFiles([
      { folders: ['2025'], name: 'a.jpg' },
      { folders: ['2026'], name: 'a.jpg' },
      { folders: ['2026'], name: 'A.jpg' },
    ])
    expect(r.placed).toEqual([
      { folder: '2025', name: 'a.jpg', deduped: false },
      { folder: '2026', name: 'a.jpg', deduped: false },
      { folder: '2026', name: 'A (2).jpg', deduped: true },
    ])
    expect(r.newFolders).toEqual(['2025', '2026'])
  })

  it('garde la première orthographe d’un dossier, ou celle du dossier existant', () => {
    const r = placeFiles(
      [
        { folders: ['dakar', 'Plateau'], name: 'a.pdf' },
        { folders: ['DAKAR', 'plateau'], name: 'b.pdf' },
      ],
      [{ path: 'Dakar', kind: 'directory' }],
    )
    expect(r.placed.map((p) => p.folder)).toEqual(['Dakar/Plateau', 'Dakar/Plateau'])
    expect(r.newFolders).toEqual(['Dakar/Plateau'])
  })

  it('évite les fichiers déjà présents dans un dossier existant', () => {
    const r = placeFiles([{ folders: ['2026'], name: 'a.jpg' }], [
      { path: '2026', kind: 'directory' },
      { path: '2026/A.JPG', kind: 'file' },
    ])
    expect(r.placed[0]).toEqual({ folder: '2026', name: 'a (2).jpg', deduped: true })
  })

  it('un fichier ne prend pas le nom d’un dossier, et un dossier ne peut pas remplacer un fichier', () => {
    const r = placeFiles([
      { folders: ['photos'], name: 'a.jpg' },
      { folders: [], name: 'Photos' },
      { folders: [], name: 'notes', keep: true },
      { folders: ['Notes'], name: 'b.jpg' },
    ])
    expect(r.placed[1]).toEqual({ folder: '', name: 'Photos (2)', deduped: true })
    expect(r.placed[2]).toEqual({ folder: '', name: 'notes', deduped: false })
    expect(r.conflicts).toEqual(['notes'])
  })
})
