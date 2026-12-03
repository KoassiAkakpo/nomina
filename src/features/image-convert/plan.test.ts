import { describe, expect, it } from 'vitest'
import { fitWithin } from '@/lib/image/size'
import { buildConvertPlan, DEFAULT_CONVERT_OPTIONS } from './plan'

describe('fitWithin', () => {
  it('réduit le plus grand côté sans déformer', () => {
    expect(fitWithin(4032, 3024, 1920)).toEqual({ width: 1920, height: 1440, resized: true })
    expect(fitWithin(3024, 4032, 1920)).toEqual({ width: 1440, height: 1920, resized: true })
  })

  it('n’agrandit jamais, et 0 garde la taille d’origine', () => {
    expect(fitWithin(800, 600, 1920)).toEqual({ width: 800, height: 600, resized: false })
    expect(fitWithin(4032, 3024, 0)).toEqual({ width: 4032, height: 3024, resized: false })
    expect(fitWithin(10000, 1, 100)).toEqual({ width: 100, height: 1, resized: true })
  })
})

describe('buildConvertPlan', () => {
  it('change l’extension, dédoublonne et laisse de côté ce qui n’est pas une image', () => {
    const p = buildConvertPlan(
      [{ name: 'IMG_1.HEIC' }, { name: 'IMG_1.jpg' }, { name: 'notes.pdf' }, { name: 'logo.png' }],
      DEFAULT_CONVERT_OPTIONS,
    )
    expect(p.items.map((i) => [i.name, i.outputName, i.deduped])).toEqual([
      ['IMG_1.HEIC', 'IMG_1.jpg', false],
      ['IMG_1.jpg', 'IMG_1 (2).jpg', true],
      ['logo.png', 'logo.jpg', false],
    ])
    expect(p).toMatchObject({ skipped: ['notes.pdf'], heicCount: 1, ready: true })
  })

  it('n’est pas prêt sans image', () => {
    expect(buildConvertPlan([{ name: 'a.txt' }], { ...DEFAULT_CONVERT_OPTIONS, format: 'webp' }).ready).toBe(false)
    expect(buildConvertPlan([{ name: 'a.png' }], { ...DEFAULT_CONVERT_OPTIONS, format: 'webp' }).items[0].outputName).toBe('a.webp')
  })
})
