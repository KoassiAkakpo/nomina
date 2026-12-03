import { describe, expect, it } from 'vitest'
import { parseRenameLog, renameLogCsv } from './log'

describe('renameLogCsv', () => {
  it('produit un CSV pour Excel en français', () => {
    expect(renameLogCsv([{ from: 'a;b.jpg', to: 'Le "best".jpg' }])).toBe('﻿Ancien nom;Nouveau nom\r\n"a;b.jpg";"Le ""best"".jpg"\r\n')
  })
})

describe('parseRenameLog', () => {
  it('relit le journal qu’il a écrit, guillemets et dossiers compris', () => {
    const ops = [
      { from: 'a;b.jpg', to: 'Le "best".jpg' },
      { from: 'IMG_1.jpg', to: '2026/12/Photo 001.jpg' },
    ]
    expect(parseRenameLog(renameLogCsv(ops))).toEqual({
      ops: [
        { ...ops[0], line: 2 },
        { ...ops[1], line: 3 },
      ],
      invalidLines: [],
    })
  })

  it('accepte un fichier réenregistré par Excel : virgules, sans BOM, lignes vides', () => {
    const p = parseRenameLog('Ancien nom,Nouveau nom\n IMG_1.jpg , Awa.jpg\n\n,seul.jpg\nIMG_2.jpg,Moussa.jpg\n')
    expect(p.ops.map((o) => [o.from, o.to, o.line])).toEqual([
      ['IMG_1.jpg', 'Awa.jpg', 2],
      ['IMG_2.jpg', 'Moussa.jpg', 5],
    ])
    expect(p.invalidLines).toEqual([4])
  })

  it('accepte un journal sans en-tête, et refuse un fichier sans aucune ligne utile', () => {
    expect(parseRenameLog('a.jpg;b.jpg').ops).toHaveLength(1)
    expect(() => parseRenameLog('Ancien nom;Nouveau nom\r\n')).toThrow(/aucune ligne/)
    expect(() => parseRenameLog('bonjour')).toThrow(/aucune ligne/)
  })
})
