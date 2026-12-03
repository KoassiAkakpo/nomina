import { describe, expect, it } from 'vitest'
import { formatSize, plural } from './format'

describe('format', () => {
  it('accorde au pluriel', () => {
    expect(plural(1, 'fichier')).toBe('1 fichier')
    expect(plural(3, 'fichier')).toBe('3 fichiers')
  })

  it('écrit une taille lisible, à la française', () => {
    expect(formatSize(1)).toBe('1 octet')
    expect(formatSize(820)).toBe('820 octets')
    expect(formatSize(1500)).toBe('1,5 ko')
    expect(formatSize(2_400_000)).toBe('2,4 Mo')
    expect(formatSize(345_000_000)).toBe('345 Mo')
    expect(formatSize(1_100_000_000)).toBe('1,1 Go')
  })
})
