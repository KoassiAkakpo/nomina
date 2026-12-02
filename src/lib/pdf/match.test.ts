import { describe, expect, it } from 'vitest'
import { formatPageList, matchPages, normalizeText } from './match'

describe('normalizeText', () => {
  it('ignore la casse, les accents et la ponctuation', () => {
    expect(normalizeText('  DUPONT-Martin, Élise ')).toBe('dupont martin elise')
    expect(normalizeText('N° 00123')).toBe('n 00123')
  })
})

describe('matchPages', () => {
  const keys = [['Ba', 'Awa'], ['Diop', 'Moussa'], ['Ndiaye', 'Fatou']]

  it('associe chaque page à sa ligne, dans n’importe quel ordre', () => {
    const m = matchPages(['Attestation : NDIAYE Fatou', 'Attestation : Awa BA', 'Attestation : Moussa Diop'], keys)
    expect(m.ranges).toEqual([{ start: 2, end: 2 }, { start: 3, end: 3 }, { start: 1, end: 1 }])
    expect(m.ambiguousPages).toEqual([])
    expect(m.leadingPages).toBeUndefined()
  })

  it('rattache les pages sans nom au fichier précédent', () => {
    const m = matchPages(['Awa Ba', 'suite', 'annexe', 'Moussa Diop', 'suite'], keys)
    expect(m.ranges).toEqual([{ start: 1, end: 3 }, { start: 4, end: 5 }, undefined])
  })

  it('met de côté les pages avant la première page reconnue', () => {
    const m = matchPages(['Page de garde', 'Sommaire', 'Awa Ba'], keys)
    expect(m.leadingPages).toEqual({ start: 1, end: 2 })
    expect(m.ranges[0]).toEqual({ start: 3, end: 3 })
  })

  it('cherche des mots entiers', () => {
    // « Ba » ne doit pas être trouvé dans « Bamako », ni 12 dans 123.
    const m = matchPages(['Awa, née à Bamako', 'Matricule 123'], [['Ba', 'Awa'], ['12']])
    expect(m.ranges).toEqual([undefined, undefined])
    expect(m.leadingPages).toEqual({ start: 1, end: 2 })
  })

  it('préfère la correspondance la plus longue', () => {
    const m = matchPages(['Awa Diop', 'Diop'], [['Diop'], ['Awa Diop']])
    expect(m.ranges).toEqual([{ start: 2, end: 2 }, { start: 1, end: 1 }])
  })

  it('signale une page où deux lignes sont possibles', () => {
    const m = matchPages(['Awa Ba et Moussa Ly'], [['Ba'], ['Ly']])
    expect(m.ambiguousPages).toEqual([{ page: 1, rows: [1, 2] }])
  })

  it('signale une ligne trouvée à deux endroits', () => {
    const m = matchPages(['Awa Ba', 'Moussa Diop', 'Awa Ba'], keys)
    expect(m.scatteredRows).toEqual([{ row: 1, pages: [1, 3] }])
    expect(m.ranges[0]).toBeUndefined()
    expect(m.ranges[1]).toEqual({ start: 2, end: 2 })
  })

  it('repère les lignes vides et les PDF sans texte', () => {
    const m = matchPages(['', '  '], [['Ba'], ['', ' ']])
    expect(m.blankRows).toEqual([2])
    expect(m.noText).toBe(true)
  })
})

describe('formatPageList', () => {
  it('regroupe les pages qui se suivent', () => {
    expect(formatPageList([1, 2, 3, 7, 9, 10])).toBe('1-3, 7, 9-10')
    expect(formatPageList([4])).toBe('4')
  })
})
