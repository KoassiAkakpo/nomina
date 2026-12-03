import { describe, expect, it } from 'vitest'
import { countTemplates, exportTemplates, mergeTemplates, parseSavedTemplates, parseTemplateExport, withoutTemplate, withTemplate } from './saved-templates'

describe('modèles enregistrés', () => {
  it('ajoute en tête, sans doublon, et oublie les plus anciens', () => {
    expect(withTemplate(['b', 'a'], ' a ')).toEqual(['a', 'b'])
    expect(withTemplate(['b', 'a'], 'c', 2)).toEqual(['c', 'b'])
    expect(withTemplate(['a'], '   ')).toEqual(['a'])
  })

  it('supprime un modèle', () => {
    expect(withoutTemplate(['a', 'b'], 'a')).toEqual(['b'])
  })

  it('relit le stockage sans jamais échouer', () => {
    expect(parseSavedTemplates('["{nom}", 3, "", "Photo {n:001}"]')).toEqual(['{nom}', 'Photo {n:001}'])
    expect(parseSavedTemplates(null)).toEqual([])
    expect(parseSavedTemplates('pas du json')).toEqual([])
    expect(parseSavedTemplates('{"a": 1}')).toEqual([])
  })
})

describe('export et import des modèles', () => {
  it('exporte puis relit les mêmes listes, sans les listes vides', () => {
    const lists = { renommage: ['Photo {n:001}', '{nom|min}'], 'dossiers-decoupe': ['{date:AAAA}'], 'decoupe-texte': [] }
    const text = exportTemplates(lists)
    expect(JSON.parse(text)).toMatchObject({ type: 'nomina-modeles', version: 1 })
    expect(parseTemplateExport(text)).toEqual({ renommage: ['Photo {n:001}', '{nom|min}'], 'dossiers-decoupe': ['{date:AAAA}'] })
    expect(countTemplates(lists)).toBe(3)
  })

  it('refuse un fichier qui n’est pas un export', () => {
    expect(() => parseTemplateExport('pas du json')).toThrow('n’est pas un export de modèles Nomina')
    expect(() => parseTemplateExport('{"modeles": {}}')).toThrow('n’est pas un export de modèles Nomina')
    expect(() => parseTemplateExport('[1, 2]')).toThrow('n’est pas un export de modèles Nomina')
    expect(() => parseTemplateExport('{"type": "nomina-modeles", "version": 2, "modeles": {}}')).toThrow('version plus récente')
  })

  it('ignore ce qui est abîmé dans un export', () => {
    const text = JSON.stringify({ type: 'nomina-modeles', version: 1, modeles: { renommage: ['{nom}', 4, ''], 'Clé bizarre!': ['x'], vide: 'abc' } })
    expect(parseTemplateExport('\uFEFF' + text)).toEqual({ renommage: ['{nom}'] })
  })

  it('ajoute les modèles importés après les siens, sans doublon ni dépasser la limite', () => {
    const { lists, added, skipped } = mergeTemplates({ renommage: ['a', 'b'], autre: ['z'] }, { renommage: ['b', 'c', 'd'], dossiers: ['e'] }, 3)
    expect(lists).toEqual({ renommage: ['a', 'b', 'c'], dossiers: ['e'] })
    expect(added).toBe(2)
    expect(skipped).toBe(1)
  })
})
