import { invoke } from './tauri-files'

// Encodage d'images par Rust (src-tauri/src/images.rs), pour les formats que le moteur de
// l'application ne sait pas écrire : le WebP dans WebKit (macOS, Linux). image-support.ts ne le
// prend que dans la construction Tauri.

/** Pixels RGBA (ceux de `getImageData`) vers un WebP avec perte. `quality` entre 0 et 1. */
export async function encodeWebp(pixels: Uint8ClampedArray, width: number, height: number, quality: number): Promise<Uint8Array> {
  const body = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength)
  const out = await invoke<ArrayBuffer>('encode_webp', body, {
    headers: { 'x-largeur': String(width), 'x-hauteur': String(height), 'x-qualite': String(quality) },
  })
  return new Uint8Array(out)
}
