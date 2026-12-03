// Préparer un texte de tampon pour l'écrire dans un PDF : quelle police pour chaque caractère,
// et dans quel ordre poser les morceaux quand le texte mêle droite-à-gauche (arabe, hébreu) et
// gauche-à-droite (chiffres, latin). Pur : utilisable dans l'interface comme dans le worker.

import bidiFactory from 'bidi-js'

/** Les polices Noto qu'on sait embarquer : latin étendu (avec grec et cyrillique), arabe, hébreu. */
export type Script = 'latin' | 'arabic' | 'hebrew'
export type Weight = 'regular' | 'bold'
export type FontFile = `${Script}-${Weight}`

// Les polices standard du PDF (Helvetica) suivent l'encodage WinAnsi : Latin-1, plus ces caractères.
const WIN_ANSI_EXTRA = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019,
  0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
])

function isWinAnsiChar(cp: number): boolean {
  return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WIN_ANSI_EXTRA.has(cp)
}

/** Vrai si Helvetica suffit : pas besoin de télécharger ni d'embarquer de police. */
export function isWinAnsi(text: string): boolean {
  return [...text].every((c) => isWinAnsiChar(c.codePointAt(0)!))
}

function strongScript(cp: number): Script | undefined {
  if ((cp >= 0x0600 && cp <= 0x06ff) || (cp >= 0x0750 && cp <= 0x077f) || (cp >= 0x0870 && cp <= 0x08ff) || (cp >= 0xfb50 && cp <= 0xfdff) || (cp >= 0xfe70 && cp <= 0xfeff)) {
    return 'arabic'
  }
  if ((cp >= 0x0590 && cp <= 0x05ff) || (cp >= 0xfb1d && cp <= 0xfb4f)) return 'hebrew'
  // Chiffres, espaces et ponctuation ASCII : présents dans les trois polices, ils suivent leurs voisins.
  if ((cp < 0x80 && !/[A-Za-z]/.test(String.fromCodePoint(cp))) || cp === 0xa0) return undefined
  return 'latin'
}

/**
 * La police de chaque caractère (par point de code). Un chiffre, une espace ou une ponctuation ASCII
 * prend la police arabe ou hébraïque d'un voisin (le précédent d'abord), pour ne pas couper un mot
 * arabe en deux polices ; sinon la police latine.
 */
export function scriptsOf(text: string): Script[] {
  const strong = [...text].map((c) => strongScript(c.codePointAt(0)!))
  return strong.map((s, i) => {
    if (s) return s
    const before = strong.slice(0, i).findLast(Boolean)
    const after = strong.slice(i + 1).find(Boolean)
    const near = before ?? after
    return near === 'arabic' || near === 'hebrew' ? near : 'latin'
  })
}

/** Polices à charger pour écrire ces textes (aucune si Helvetica suffit à tous). */
export function fontsFor(texts: { text: string; weight: Weight }[]): FontFile[] {
  const files = new Set<FontFile>()
  for (const { text, weight } of texts) {
    if (isWinAnsi(text)) continue
    for (const script of scriptsOf(text)) files.add(`${script}-${weight}`)
  }
  return [...files].sort()
}

export interface TextRun {
  /** Le texte du morceau, dans l'ordre logique (celui de la saisie). */
  text: string
  script: Script
  /** Le morceau se lit de droite à gauche : ses glyphes vont de droite à gauche. */
  rtl: boolean
}

let bidi: ReturnType<typeof bidiFactory> | undefined

/**
 * Découpe le texte en morceaux d'une même police et d'un même sens, rangés de gauche à droite comme
 * ils apparaîtront (algorithme bidirectionnel Unicode). « نسخة 2026 » donne « 2026 » puis « نسخة » :
 * lu de droite à gauche, le mot vient d'abord, et les chiffres gardent leur ordre.
 * `has` dit si une police a un caractère : sinon il est remplacé par « ? ».
 */
export function visualRuns(text: string, has: (script: Script, cp: number) => boolean = () => true): TextRun[] {
  bidi ??= bidiFactory()
  const { levels } = bidi.getEmbeddingLevels(text)
  const scripts = scriptsOf(text)

  // Morceaux dans l'ordre logique : même niveau d'imbrication et même police.
  const runs: (TextRun & { level: number })[] = []
  let unit = 0
  ;[...text].forEach((char, i) => {
    const level = levels[unit]
    unit += char.length
    const script = scripts[i]
    const shown = has(script, char.codePointAt(0)!) ? char : '?'
    const last = runs.at(-1)
    if (last && last.level === level && last.script === script) last.text += shown
    else runs.push({ text: shown, script, level, rtl: level % 2 === 1 })
  })
  if (runs.length === 0) return []

  // Règle L2 : du niveau le plus haut au plus bas niveau impair, on retourne chaque suite de morceaux de ce niveau ou plus.
  const max = Math.max(...runs.map((r) => r.level))
  const minOdd = Math.min(...runs.map((r) => (r.level % 2 ? r.level : r.level + 1)))
  for (let level = max; level >= minOdd; level--) {
    for (let i = 0; i < runs.length; ) {
      if (runs[i].level < level) {
        i++
        continue
      }
      let j = i
      while (j < runs.length && runs[j].level >= level) j++
      runs.splice(i, j - i, ...runs.slice(i, j).reverse())
      i = j
    }
  }
  return runs.map(({ text, script, rtl }) => ({ text, script, rtl }))
}

/** Le caractère miroir pour la lecture de droite à gauche : « ( » devient « ) ». */
export function mirrored(char: string): string {
  bidi ??= bidiFactory()
  return bidi.getMirroredCharacter(char) ?? char
}
