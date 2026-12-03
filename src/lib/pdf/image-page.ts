// Mise en page d'une image (photo de reçu, scan) sur une page A4, sans pdf-lib.

/** A4 en points. */
export const A4 = { width: 595.28, height: 841.89 }

/** Petite marge blanche autour de l'image : 5 mm environ. */
export const IMAGE_PAGE_MARGIN = 14

/**
 * Page A4 dans le sens de l'image (portrait ou paysage), et l'image centrée dessus,
 * aussi grande que possible dans les marges, sans déformation.
 */
export function imagePageLayout(pixelWidth: number, pixelHeight: number) {
  const landscape = pixelWidth > pixelHeight
  const page = landscape ? { width: A4.height, height: A4.width } : A4
  const scale = Math.min((page.width - 2 * IMAGE_PAGE_MARGIN) / pixelWidth, (page.height - 2 * IMAGE_PAGE_MARGIN) / pixelHeight)
  const width = pixelWidth * scale
  const height = pixelHeight * scale
  return { page, image: { x: (page.width - width) / 2, y: (page.height - height) / 2, width, height } }
}

/** Les images que la fusion accepte, en plus des PDF. HEIC et HEIF passent par libheif. */
export const PAGE_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']

export function isPageImageName(name: string): boolean {
  const lower = name.toLowerCase()
  return PAGE_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext))
}
