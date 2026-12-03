// Pages à faire passer par la reconnaissance de texte (OCR), et fusion de son résultat.

/** Numéros (à partir de 1) des pages sans aucun texte : des scans, ou des pages blanches. */
export function pagesWithoutText(texts: string[]): number[] {
  return texts.flatMap((text, i) => (text.trim() === '' ? [i + 1] : []))
}

/** Le texte de chaque page, celui reconnu remplaçant les pages vides. Les autres pages ne changent pas. */
export function withRecognizedText(texts: string[], recognized: ReadonlyMap<number, string>): string[] {
  return texts.map((text, i) => (text.trim() === '' ? (recognized.get(i + 1) ?? text) : text))
}
