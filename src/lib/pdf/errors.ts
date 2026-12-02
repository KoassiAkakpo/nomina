// Fichier séparé de split.ts pour ne pas embarquer pdf-lib dans le bundle principal.

/**
 * Message lisible pour une erreur de chargement pdf-lib (PDF chiffré, fichier corrompu…).
 * On se base sur le message : la classe d'erreur ne survit pas au passage par le worker.
 */
export function describePdfError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/is encrypted/i.test(message)) return 'Ce PDF est protégé par un mot de passe. Retire la protection puis réessaie.'
  if (/No PDF header|Failed to parse|Expected instance of PDFDict/i.test(message)) return 'Ce fichier ne semble pas être un PDF valide.'
  return message
}
