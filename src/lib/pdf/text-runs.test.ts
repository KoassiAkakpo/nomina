import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { fontsFor, isWinAnsi, mirrored, scriptsOf, visualRuns } from './text-runs'

describe('polices des tampons', () => {
  it('sait quand Helvetica suffit', async () => {
    const doc = await PDFDocument.create()
    const helvetica = new Set((await doc.embedFont(StandardFonts.Helvetica)).getCharacterSet())
    // Même liste que celle de pdf-lib, sans la charger dans l'interface.
    for (let cp = 0x20; cp < 0x2200; cp++) expect(isWinAnsi(String.fromCodePoint(cp)), cp.toString(16)).toBe(helvetica.has(cp))
    expect(isWinAnsi('Copie conforme – Gorée Institute, 2 € « ok »')).toBe(true)
    expect(isWinAnsi('Ndiaye ŋ')).toBe(false)
  })

  it('choisit la police de chaque caractère', () => {
    expect(scriptsOf('Ab 1')).toEqual(['latin', 'latin', 'latin', 'latin'])
    // Espace et chiffres suivent l'arabe qui les précède ; « ŋ » (wolof) reste latin.
    expect(scriptsOf('سلام 2 ŋ')).toEqual(['arabic', 'arabic', 'arabic', 'arabic', 'arabic', 'arabic', 'arabic', 'latin'])
    expect(scriptsOf('1 שלום')[0]).toBe('hebrew')
  })

  it('liste les polices à charger', () => {
    expect(fontsFor([{ text: 'Page 1 sur 3', weight: 'regular' }])).toEqual([])
    expect(
      fontsFor([
        { text: 'Копия', weight: 'regular' },
        { text: 'نسخة', weight: 'bold' },
      ]),
    ).toEqual(['arabic-bold', 'latin-regular'])
  })
})

describe('ordre visuel', () => {
  it('garde un texte de gauche à droite tel quel', () => {
    expect(visualRuns('Mbaye Ŋom')).toEqual([{ text: 'Mbaye Ŋom', script: 'latin', rtl: false }])
  })

  it('met les chiffres dans le bon ordre au milieu de l’arabe', () => {
    // Paragraphe de droite à gauche : de gauche à droite on voit 2026, puis le mot.
    expect(visualRuns('نسخة 2026')).toEqual([
      { text: '2026', script: 'arabic', rtl: false },
      { text: 'نسخة ', script: 'arabic', rtl: true },
    ])
  })

  it('pose un mot arabe dans une phrase française', () => {
    const runs = visualRuns('Copie : نسخة طبق الأصل, page 2')
    expect(runs.map((r) => [r.text, r.script, r.rtl])).toEqual([
      ['Copie : ', 'latin', false],
      ['نسخة طبق الأصل', 'arabic', true],
      // La virgule suit l'arabe qui la précède (police arabe), mais garde le sens de la phrase.
      [', ', 'arabic', false],
      ['page 2', 'latin', false],
    ])
  })

  it('remplace ce qu’aucune police n’a', () => {
    expect(visualRuns('A🙂B', (_, cp) => cp < 0x10000)).toEqual([{ text: 'A?B', script: 'latin', rtl: false }])
  })

  it('retourne les parenthèses', () => {
    expect(mirrored('(')).toBe(')')
    expect(mirrored('a')).toBe('a')
  })
})
