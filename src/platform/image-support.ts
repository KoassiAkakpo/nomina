import { isTauri } from '@tauri-apps/api/core'
import { encodeWebp } from './tauri-images'

/** Encode des pixels RGBA (ceux de `getImageData`) dans un format. `quality` entre 0 et 1. */
export type PixelEncoder = (pixels: Uint8ClampedArray, width: number, height: number, quality: number) => Promise<Uint8Array>

// Dans l'application seulement (la web app n'embarque pas tauri-images.ts) : ce que Rust sait
// encoder quand le moteur ne sait pas. isTauri() : les tests e2e de la construction Tauri tournent
// dans un navigateur ordinaire.
const nativeEncoders: Partial<Record<string, PixelEncoder>> =
  import.meta.env.TAURI_ENV_PLATFORM && isTauri() ? { 'image/webp': encodeWebp } : {}

const cache = new Map<string, boolean>()

/**
 * Le moteur sait-il enregistrer une image dans ce format ? Safari (WebKit, et donc l'application
 * Tauri sur macOS et Linux) ne sait pas écrire le WebP : il rend du PNG à la place, sans erreur.
 */
function browserCanEncode(mime: string): boolean {
  let known = cache.get(mime)
  if (known === undefined) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    known = canvas.toDataURL(mime).startsWith(`data:${mime}`)
    cache.set(mime, known)
  }
  return known
}

/** Nomina peut-il enregistrer dans ce format, par le moteur ou, dans l'application, par Rust ? */
export function canEncodeImage(mime: string): boolean {
  return browserCanEncode(mime) || mime in nativeEncoders
}

/** L'encodeur Rust à passer au worker d'images pour ce format, quand le moteur ne sait pas l'écrire. */
export function nativeEncoder(mime: string): PixelEncoder | undefined {
  return browserCanEncode(mime) ? undefined : nativeEncoders[mime]
}
