import { describe, expect, it } from 'vitest'
import { readWorkbook } from './read'
import { writeWorkbook } from './write'

describe('écriture d’un classeur', () => {
  it('écrit une feuille que la lecture retrouve telle quelle', () => {
    const date = new Date(2026, 11, 3)
    const book = writeWorkbook('Récapitulatif', [
      ['Ligne', 'Fichier', 'Date', 'Remarques'],
      [1, 'Awa Diop.pdf', date, ''],
      [2, 'Gorée Institute.pdf', null, 'Vide : Prénom'],
    ])
    const [sheet] = readWorkbook(book)
    expect(sheet.name).toBe('Récapitulatif')
    expect(sheet.columns).toEqual(['Ligne', 'Fichier', 'Date', 'Remarques'])
    expect(sheet.rows[0]).toMatchObject({ Ligne: 1, Fichier: 'Awa Diop.pdf' })
    expect((sheet.rows[0].Date as Date).getDate()).toBe(3)
    expect(sheet.rows[1]).toMatchObject({ Fichier: 'Gorée Institute.pdf', Remarques: 'Vide : Prénom' })
  })
})
