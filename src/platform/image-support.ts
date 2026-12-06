const cache = new Map<string, boolean>()

/**
 * Le navigateur sait-il enregistrer une image dans ce format ? Safari (WebKit, et donc l'application
 * Tauri sur macOS et Linux) ne sait pas écrire le WebP : il rend du PNG à la place, sans erreur.
 */
export function canEncodeImage(mime: string): boolean {
  let known = cache.get(mime)
  if (known === undefined) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    known = canvas.toDataURL(mime).startsWith(`data:${mime}`)
    cache.set(mime, known)
  }
  return known
}
