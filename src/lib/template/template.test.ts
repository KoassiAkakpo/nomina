import { describe, expect, it } from 'vitest'
import { dedupeFileNames, isIgnoredFile, parseTemplate, renderTemplate, sanitizeBaseName, splitExtension, TemplateSyntaxError } from '.'

describe('parseTemplate', () => {
  it('découpe texte, variables, formats et filtres', () => {
    expect(parseTemplate('Attestation {Nom|maj} {n:001}')).toEqual([
      { type: 'text', value: 'Attestation ' },
      { type: 'var', key: 'Nom', format: undefined, filters: [{ name: 'maj' }] },
      { type: 'text', value: ' ' },
      { type: 'var', key: 'n', format: '001', filters: [] },
    ])
  })

  it('accepte les noms de colonnes avec espaces et accents', () => {
    expect(parseTemplate('{ Date de naissance : JJ-MM }')).toEqual([
      { type: 'var', key: 'Date de naissance', format: 'JJ-MM', filters: [] },
    ])
  })

  it('lit les paramètres de filtre', () => {
    expect(parseTemplate('{Nom|sansespace:-|maj}')).toEqual([
      { type: 'var', key: 'Nom', format: undefined, filters: [{ name: 'sansespace', arg: '-' }, { name: 'maj' }] },
    ])
  })

  it('traite {{ et }} comme des accolades littérales', () => {
    expect(parseTemplate('{{x}}')).toEqual([{ type: 'text', value: '{x}' }])
  })

  it.each([
    ['{Nom', 0],
    ['abc }', 4],
    ['a {}', 2],
    ['{Nom|gras}', 0],
    ['{a{b}', 0],
    ['x {Nom|sansespace:.}', 2],
    ['{Nom|maj:-}', 0],
  ])('rejette « %s » avec la position %i', (src, pos) => {
    try {
      parseTemplate(src)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(TemplateSyntaxError)
      expect((e as TemplateSyntaxError).position).toBe(pos)
    }
  })
})

describe('renderTemplate', () => {
  it('remplace les variables et applique les filtres', () => {
    const r = renderTemplate('{Prénom|titre} {Nom|maj|sansaccents}', { Prénom: 'jean-éric', Nom: 'Diéné' })
    expect(r).toEqual({ output: 'Jean-Éric DIENE', missing: [], empty: [] })
  })

  it('remplace les espaces par _ ou -', () => {
    const vars = { Nom: ' Awa  Fall Ba ' }
    expect(renderTemplate('{Nom|sansespace}', vars).output).toBe('Awa_Fall_Ba')
    expect(renderTemplate('{Nom|sansespace:-}', vars).output).toBe('Awa-Fall-Ba')
    expect(renderTemplate('{Nom|sansespace:_|min}', vars).output).toBe('awa_fall_ba')
  })

  it('formate les compteurs et les dates', () => {
    const r = renderTemplate('{n:0000}_{date}_{date:JJ.MM.AA HHhmm}', { n: 7, date: new Date(2026, 0, 5, 9, 3) })
    expect(r.output).toBe('0007_2026-01-05_05.01.26 09h03')
    expect(renderTemplate('{n:001} {n:01} {n:1}', { n: 5 }).output).toBe('005 05 5')
  })

  it('retrouve une colonne malgré la casse, les accents et les espaces', () => {
    expect(renderTemplate('{prenom}', { ' Prénom ': 'Awa' }).output).toBe('Awa')
  })

  it('signale les variables absentes et vides', () => {
    const r = renderTemplate('{Nom}-{Ville}-{Pays}', { Nom: 'Ba', Ville: null })
    expect(r).toEqual({ output: 'Ba--', missing: ['Pays'], empty: ['Ville'] })
  })
})

describe('noms de fichiers', () => {
  it('sépare l’extension', () => {
    expect(splitExtension('rapport.final.pdf')).toEqual({ base: 'rapport.final', ext: '.pdf' })
    expect(splitExtension('.env')).toEqual({ base: '.env', ext: '' })
    expect(splitExtension('LISEZMOI')).toEqual({ base: 'LISEZMOI', ext: '' })
  })

  it('nettoie les caractères interdits et les noms réservés', () => {
    expect(sanitizeBaseName('  Rapport: 2026/12  ')).toBe('Rapport_ 2026_12')
    expect(sanitizeBaseName('fin...')).toBe('fin')
    expect(sanitizeBaseName('Attestation Diop - ')).toBe('Attestation Diop')
    expect(sanitizeBaseName(' - _Diop')).toBe('Diop')
    expect(sanitizeBaseName('.cache')).toBe('cache')
    expect(sanitizeBaseName('A - B')).toBe('A - B')
    expect(sanitizeBaseName('CON')).toBe('_CON')
    expect(sanitizeBaseName('???', { replacement: '' })).toBe('sans-nom')
    expect(sanitizeBaseName('é'.repeat(300))).toHaveLength(200)
  })

  it('dédoublonne sans tenir compte de la casse', () => {
    expect(dedupeFileNames(['a.pdf', 'A.pdf', 'a (2).pdf', 'b'])).toEqual(['a.pdf', 'A (2).pdf', 'a (2) (2).pdf', 'b'])
  })

  it('ne produit jamais un nom réservé', () => {
    expect(dedupeFileNames(['a.jpg', 'b.jpg'], ['A.JPG'])).toEqual(['a (2).jpg', 'b.jpg'])
  })

  it('ignore les fichiers système et cachés', () => {
    expect(['.DS_Store', 'Thumbs.db', '.cache', 'photo.jpg'].map(isIgnoredFile)).toEqual([true, true, true, false])
  })
})
