/** « 1 fichier », « 3 fichiers ». Pour les mots au pluriel régulier en -s. */
export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`
