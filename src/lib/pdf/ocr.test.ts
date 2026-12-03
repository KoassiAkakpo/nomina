import { describe, expect, it } from 'vitest'
import { pagesWithoutText, withRecognizedText } from './ocr'

describe('OCR des pages scannées', () => {
  it('repère les pages sans texte', () => {
    expect(pagesWithoutText(['Aminata', '', '  \n', 'Moussa'])).toEqual([2, 3])
    expect(pagesWithoutText(['a', 'b'])).toEqual([])
  })

  it('ne remplace que les pages vides', () => {
    const recognized = new Map([
      [1, 'ignoré'],
      [2, 'Aminata Diallo'],
    ])
    expect(withRecognizedText(['Moussa', '', ''], recognized)).toEqual(['Moussa', 'Aminata Diallo', ''])
  })
})
