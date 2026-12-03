/** « 1 fichier », « 3 fichiers ». Pour les mots au pluriel régulier en -s. */
export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

/** « 820 octets », « 1,5 ko », « 2,4 Mo », « 1,1 Go ». */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} octet${bytes > 1 ? 's' : ''}`
  const units = ['ko', 'Mo', 'Go', 'To']
  let value = bytes / 1000
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: value < 10 ? 1 : 0 })} ${units[unit]}`
}
