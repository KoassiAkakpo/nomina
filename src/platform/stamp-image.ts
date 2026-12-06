import { withoutMetadata } from '@/lib/image/metadata'
import type { ImageStamp } from '@/lib/pdf/stamp-layout'

export const STAMP_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp']

/** Une image prête à tamponner, avec un aperçu (URL blob, à libérer avec `URL.revokeObjectURL`). */
export type LoadedStampImage = Pick<ImageStamp, 'data' | 'format' | 'pixelWidth' | 'pixelHeight'> & { file: File; url: string }

/** Assez pour un logo ou une signature imprimés en grand, sans alourdir le PDF. */
const MAX_SIDE = 1600

/**
 * Prépare une image pour le tampon. Elle est décodée par le navigateur (ce qui applique la rotation
 * d'une photo prise au téléphone, que pdf-lib ignorerait), réduite si besoin et réenregistrée :
 * en PNG si elle peut avoir de la transparence (une signature détourée), en JPEG sinon.
 * Ses métadonnées ne suivent pas.
 */
export async function loadStampImage(file: File): Promise<LoadedStampImage> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error(`« ${file.name} » n’est pas une image lisible.`)
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  const jpeg = /\.jpe?g$/i.test(file.name)
  if (jpeg) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await canvas.convertToBlob(jpeg ? { type: 'image/jpeg', quality: 0.9 } : { type: 'image/png' })
  return {
    file,
    data: withoutMetadata(new Uint8Array(await blob.arrayBuffer()), blob.type),
    format: jpeg ? 'jpeg' : 'png',
    pixelWidth: width,
    pixelHeight: height,
    url: URL.createObjectURL(blob),
  }
}
