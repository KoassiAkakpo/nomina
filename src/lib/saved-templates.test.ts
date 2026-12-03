import { describe, expect, it } from 'vitest'
import { parseSavedTemplates, withoutTemplate, withTemplate } from './saved-templates'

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
