import { describe, expect, it } from 'vitest'
import { utils, write } from 'xlsx'
import { readWorkbook } from './read'

function makeXlsx(rows: unknown[][]): Uint8Array {
  const wb = utils.book_new()
  utils.book_append_sheet(wb, utils.aoa_to_sheet(rows, { cellDates: true }), 'Participants')
  return write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array
}

describe('readWorkbook', () => {
  it('lit les en-têtes et les lignes', () => {
    const [sheet] = readWorkbook(makeXlsx([[' Nom ', 'Prénom', 'Âge'], ['Ba', 'Awa', 31], [], ['Diop', null, 40]]))
    expect(sheet.name).toBe('Participants')
    expect(sheet.columns).toEqual(['Nom', 'Prénom', 'Âge'])
    expect(sheet.rows).toEqual([
      { Nom: 'Ba', Prénom: 'Awa', Âge: 31 },
      { Nom: 'Diop', Prénom: null, Âge: 40 },
    ])
  })

  it('nomme les en-têtes vides et dédoublonne', () => {
    const [sheet] = readWorkbook(makeXlsx([['Nom', null, 'nom'], ['a', 'b', 'c']]))
    expect(sheet.columns).toEqual(['Nom', 'Colonne 2', 'nom (2)'])
  })

  it('retire les caractères réservés aux modèles', () => {
    const [sheet] = readWorkbook(makeXlsx([['Note : finale', '{Code}|x'], [1, 2]]))
    expect(sheet.columns).toEqual(['Note finale', 'Code x'])
  })

  it('renvoie les dates en objets Date', () => {
    const [sheet] = readWorkbook(makeXlsx([['Date'], [new Date(2026, 11, 2)]]))
    expect(sheet.rows[0].Date).toBeInstanceOf(Date)
  })
})
