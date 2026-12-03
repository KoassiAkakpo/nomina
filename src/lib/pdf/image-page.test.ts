import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { imageToPdf } from './from-image'
import { A4, IMAGE_PAGE_MARGIN, imagePageLayout, isPageImageName } from './image-page'

describe('imagePageLayout', () => {
  it('met une photo en hauteur sur un A4 portrait, centrée, sans la déformer', () => {
    const { page, image } = imagePageLayout(1000, 2000)
    expect(page).toEqual(A4)
    expect(image.height).toBeCloseTo(A4.height - 2 * IMAGE_PAGE_MARGIN)
    expect(image.width / image.height).toBeCloseTo(0.5)
    expect(image.x).toBeCloseTo((A4.width - image.width) / 2)
    expect(image.y).toBe(IMAGE_PAGE_MARGIN)
  })

  it('met une photo en largeur sur un A4 paysage', () => {
    const { page, image } = imagePageLayout(3000, 2000)
    expect(page).toEqual({ width: A4.height, height: A4.width })
    expect(image.width / image.height).toBeCloseTo(1.5)
    expect(image.x).toBeGreaterThanOrEqual(IMAGE_PAGE_MARGIN - 0.001)
  })

  it('reconnaît les images acceptées', () => {
    expect(isPageImageName('Reçu.JPG')).toBe(true)
    expect(isPageImageName('scan.heic')).toBe(true)
    expect(isPageImageName('contrat.pdf')).toBe(false)
  })
})

describe('imageToPdf', () => {
  it('fait une page A4 avec l’image', async () => {
    // Le plus petit JPEG valide : 1 × 1 pixel.
    const jpeg = Uint8Array.from(
      atob(
        '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
      ),
      (c) => c.charCodeAt(0),
    )
    const doc = await PDFDocument.load(await imageToPdf(jpeg, 'jpeg'), { updateMetadata: false })
    expect(doc.getPageCount()).toBe(1)
    expect(doc.getPage(0).getSize()).toEqual(A4)
    expect(doc.getProducer()).toBeUndefined()
  })
})
