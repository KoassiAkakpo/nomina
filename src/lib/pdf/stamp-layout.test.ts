import { describe, expect, it } from 'vitest'
import { imagePageIndices, MARGIN, placeImage, placeText, placeWatermark, toPdf, visualSize, type PageBox } from './stamp-layout'

const A4 = { x: 0, y: 0, width: 600, height: 800 }
const box = (rotation: number): PageBox => ({ ...A4, rotation })

describe('toPdf', () => {
  it('ne change rien sans rotation', () => {
    expect(toPdf(box(0), 10, 20)).toEqual({ x: 10, y: 20, angle: 0 })
  })

  it('tient compte de la rotation de la page', () => {
    // Coin bas gauche de la page vue → coin du PDF qui s'affiche en bas à gauche.
    expect(toPdf(box(90), 0, 0)).toEqual({ x: 600, y: 0, angle: 90 })
    expect(toPdf(box(180), 0, 0)).toEqual({ x: 600, y: 800, angle: 180 })
    expect(toPdf(box(270), 0, 0)).toEqual({ x: 0, y: 800, angle: 270 })
  })

  it('décale selon l’origine de la zone visible', () => {
    expect(toPdf({ x: 50, y: 30, width: 600, height: 800, rotation: 0 }, 10, 20)).toEqual({ x: 60, y: 50, angle: 0 })
  })
})

describe('placeText', () => {
  it('place un numéro en bas au centre', () => {
    expect(placeText(box(0), 'bas-centre', 100, 10)).toEqual({ x: 250, y: MARGIN, angle: 0 })
  })

  it('place un texte en haut à droite', () => {
    expect(placeText(box(0), 'haut-droite', 100, 10)).toEqual({ x: 600 - MARGIN - 100, y: 800 - MARGIN - 7, angle: 0 })
  })

  it('suit l’orientation vue d’une page pivotée', () => {
    // Vue en paysage : 800 de large, 600 de haut.
    expect(visualSize(box(90))).toEqual({ width: 800, height: 600 })
    expect(placeText(box(90), 'bas-centre', 100, 10)).toEqual({ x: 600 - MARGIN, y: 350, angle: 90 })
  })
})

describe('placeWatermark', () => {
  it('suit la diagonale et reste dans la page', () => {
    const w = placeWatermark(box(0), 3)
    expect(w.angle).toBeCloseTo((Math.atan2(800, 600) * 180) / Math.PI)
    expect(w.size).toBeLessThanOrEqual(800 / 3)
    expect(w.x).toBeGreaterThan(0)
    expect(w.y).toBeGreaterThan(0)
  })
})

describe('placeImage', () => {
  const stamp = { position: 'bas-droite' as const, widthCm: 5, pixelWidth: 400, pixelHeight: 200 }

  it('place l’image dans le coin, à la marge, en gardant ses proportions', () => {
    const p = placeImage({ x: 0, y: 0, width: 595, height: 842, rotation: 0 }, stamp)
    expect(p.width).toBeCloseTo(141.73, 1) // 5 cm
    expect(p.height).toBeCloseTo(70.87, 1)
    expect(p.x).toBeCloseTo(595 - MARGIN - 141.73, 1)
    expect(p.y).toBe(MARGIN)
    expect(p.angle).toBe(0)
  })

  it('rétrécit une image trop grande pour la page', () => {
    const p = placeImage({ x: 0, y: 0, width: 300, height: 400, rotation: 0 }, { ...stamp, position: 'haut-gauche', widthCm: 30 })
    expect(p.width).toBe(300 - 2 * MARGIN)
    expect(p.height).toBe((300 - 2 * MARGIN) / 2)
    expect(p.y).toBe(400 - MARGIN - p.height)
  })

  it('reste à l’endroit sur une page pivotée', () => {
    // Page de 600 × 800 tournée de 90° : on la voit en 800 × 600.
    const p = placeImage({ x: 0, y: 0, width: 600, height: 800, rotation: 90 }, { ...stamp, position: 'bas-gauche' })
    expect(p.angle).toBe(90)
    expect(p.x).toBe(600 - MARGIN)
    expect(p.y).toBe(MARGIN)
  })
})

describe('imagePageIndices', () => {
  it('choisit toutes les pages, la première ou la dernière', () => {
    expect(imagePageIndices(3, 'toutes')).toEqual([0, 1, 2])
    expect(imagePageIndices(3, 'premiere')).toEqual([0])
    expect(imagePageIndices(3, 'derniere')).toEqual([2])
    expect(imagePageIndices(0, 'derniere')).toEqual([])
  })
})
