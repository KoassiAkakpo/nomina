import { describe, expect, it } from 'vitest'
import { buildRenamePlan, DEFAULT_OPTIONS, sortFiles, type SourceFile } from './plan'

const day = (d: number) => new Date(2026, 10, d, 12).getTime()

const files: SourceFile[] = [
  { name: 'IMG_8961.JPG', lastModified: day(3) },
  { name: 'IMG_8921.jpg', lastModified: day(1) },
  { name: 'IMG_10.jpg', lastModified: day(2) },
]

const plan = (template: string, options = {}, reserved?: string[]) =>
  buildRenamePlan({ files, template, options: { ...DEFAULT_OPTIONS, ...options }, reserved, now: new Date(2026, 11, 2) })

describe('sortFiles', () => {
  it('trie par nom en tenant compte des nombres, par date ou dans l’ordre d’ajout', () => {
    expect(sortFiles(files, 'nom')).toEqual([2, 1, 0])
    expect(sortFiles(files, 'date')).toEqual([1, 2, 0])
    expect(sortFiles(files, 'ajout')).toEqual([0, 1, 2])
  })
})

describe('buildRenamePlan', () => {
  it('numérote dans l’ordre choisi en gardant l’extension', () => {
    const p = plan('Séminaire Gorée {n:001}', { sort: 'date', start: 5 })
    expect(p.items.map((i) => [i.oldName, i.newName])).toEqual([
      ['IMG_8921.jpg', 'Séminaire Gorée 005.jpg'],
      ['IMG_10.jpg', 'Séminaire Gorée 006.jpg'],
      ['IMG_8961.JPG', 'Séminaire Gorée 007.JPG'],
    ])
    expect(p.ready).toBe(true)
  })

  it('met l’extension en minuscules si demandé', () => {
    expect(plan('{nom}', { lowercaseExt: true, sort: 'ajout' }).items[0]).toMatchObject({ newName: 'IMG_8961.jpg', unchanged: false })
  })

  it('fournit la date du fichier, la date du jour et l’extension', () => {
    const p = plan('{datefichier:JJ-MM} {date:AAAA} {ext}', { sort: 'ajout' })
    expect(p.items[0].newName).toBe('03-11 2026 JPG.JPG')
  })

  it('remplace du texte dans {nom}', () => {
    expect(plan('{nom}', { search: 'IMG_', replace: 'Gorée-', sort: 'ajout' }).items[0].newName).toBe('Gorée-8961.JPG')
  })

  it('compte les fichiers inchangés', () => {
    const p = plan('{nom}')
    expect(p.changedCount).toBe(0)
    expect(p.items.every((i) => i.unchanged)).toBe(true)
  })

  it('dédoublonne en évitant les noms réservés du dossier', () => {
    const p = plan('Photo', { sort: 'ajout' }, ['photo.JPG'])
    // « Photo.jpg » est pris aussi : la comparaison ignore la casse, comme macOS et Windows.
    expect(p.items.map((i) => i.newName)).toEqual(['Photo (2).JPG', 'Photo (3).jpg', 'Photo (4).jpg'])
    expect(p.items.every((i) => i.deduped)).toBe(true)
  })

  it('bloque sur un modèle vide, invalide ou une variable inconnue', () => {
    expect(plan(' ').templateError?.message).toMatch(/vide/)
    expect(plan('{nom').ready).toBe(false)
    expect(plan('{auteur}')).toMatchObject({ ready: false, unknownVariables: ['auteur'] })
  })
})
