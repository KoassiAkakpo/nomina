/** Dimensions pour tenir dans `max` pixels sur le plus grand côté, sans jamais agrandir. 0 : taille d'origine. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number; resized: boolean } {
  const longest = Math.max(width, height)
  if (!max || longest <= max) return { width, height, resized: false }
  const scale = max / longest
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), resized: true }
}
