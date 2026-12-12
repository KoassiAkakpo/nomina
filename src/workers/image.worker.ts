import { expose, transfer } from 'comlink'
import type { PixelEncoder } from '@/platform/image-support'
import { stripImageMetadata, withoutMetadata } from '@/lib/image/metadata'
import { fitWithin } from '@/lib/image/size'

export interface EncodeOptions {
  mime: string
  quality: number
  /** Plus grand côté, en pixels. 0 : taille d'origine. */
  maxSize: number
}

export interface Encoded {
  data: Uint8Array
  width: number
  height: number
  /** L'original était déjà plus léger, dans le même format et à la même taille : on l'a gardé, sans ses métadonnées. */
  keptOriginal: boolean
}

/**
 * HEIC et HEIF : Safari (et donc l'application sur macOS) les lit tout seul. Ailleurs, libheif
 * (~3 Mo), chargé au premier fichier de ce type seulement. Sa version « csp » n'exécute pas de code
 * généré à la volée (pas d'`eval`), ce que la politique de sécurité de l'application interdit.
 */
async function decode(blob: Blob, heic: boolean): Promise<ImageBitmap> {
  if (heic) {
    try {
      return await createImageBitmap(blob)
    } catch {
      const { heicTo } = await import('heic-to/csp')
      return heicTo({ blob, type: 'bitmap' })
    }
  }
  // La rotation indiquée par l'appareil (EXIF) est appliquée par défaut.
  return createImageBitmap(blob)
}

async function encodeCanvas(canvas: OffscreenCanvas, options: EncodeOptions): Promise<Uint8Array> {
  const out = await canvas.convertToBlob({ type: options.mime, quality: options.quality })
  // Un navigateur qui ne sait pas écrire ce format renvoie du PNG sans prévenir.
  if (out.type !== options.mime) throw new Error(`ce navigateur ne sait pas enregistrer au format ${options.mime.replace('image/', '').toUpperCase()}`)
  return new Uint8Array(await out.arrayBuffer())
}

async function encodePixels(ctx: OffscreenCanvasRenderingContext2D, width: number, height: number, quality: number, encode: PixelEncoder) {
  const pixels = ctx.getImageData(0, 0, width, height).data
  return new Uint8Array(await encode(transfer(pixels, [pixels.buffer]), width, height, quality))
}

const api = {
  /**
   * `encode` : un encodeur du fil principal (Rust, dans l'application) pour un format que le moteur
   * ne sait pas écrire. Il reçoit les pixels déjà redimensionnés.
   */
  async convert(blob: Blob, heic: boolean, options: EncodeOptions, encode?: PixelEncoder): Promise<Encoded> {
    let bitmap: ImageBitmap
    try {
      bitmap = await decode(blob, heic)
    } catch {
      throw new Error('image illisible ou abîmée')
    }
    const { width, height, resized } = fitWithin(bitmap.width, bitmap.height, options.maxSize)
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')!
    if (options.mime === 'image/jpeg') {
      // Le JPG n'a pas de transparence : fond blanc plutôt que noir.
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const out = encode ? await encodePixels(ctx, width, height, options.quality, encode) : await encodeCanvas(canvas, options)

    // L'image réencodée n'a plus aucune métadonnée. L'original, s'il est plus léger, est gardé mais
    // nettoyé (GPS, appareil, date…), sans perte. S'il ne peut pas l'être, c'est la version réencodée qui part.
    if (!resized && blob.type === options.mime && blob.size <= out.byteLength) {
      const stripped = stripImageMetadata(new Uint8Array(await blob.arrayBuffer()), options.mime)
      if (stripped && stripped.byteLength <= out.byteLength) {
        const data = new Uint8Array(stripped)
        return transfer({ data, width, height, keptOriginal: true }, [data.buffer])
      }
    }
    const data = new Uint8Array(withoutMetadata(out, options.mime))
    return transfer({ data, width, height, keptOriginal: false }, [data.buffer])
  },

  /** Petite image d'aperçu (plus grand côté : `size` pixels), en WebP, ou en PNG si le navigateur ne sait pas. */
  async thumbnail(blob: Blob, heic: boolean, size: number): Promise<Blob> {
    const bitmap = await decode(blob, heic)
    const { width, height } = fitWithin(bitmap.width, bitmap.height, size)
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    return canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })
  },
}

export type ImageWorkerApi = typeof api

expose(api)
