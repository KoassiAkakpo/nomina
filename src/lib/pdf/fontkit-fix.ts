// Correctif du sous-ensemble de polices TrueType de @pdf-lib/fontkit (1.1.1).
//
// Quand le sous-ensemble est petit, fontkit écrit la table `loca` au format court, qui stocke chaque
// position divisée par deux. Mais il ne complète pas les glyphes de longueur impaire (le « i » de
// Noto Sans fait 57 octets) : tous les glyphes suivants sont lus un octet trop tôt, et n'apparaissent
// pas dans le PDF, jusqu'au prochain glyphe impair. On ajoute un octet nul aux glyphes impairs,
// comme le veut la spécification TrueType.

import type { Font } from '@pdf-lib/fontkit'

interface GlyfBuffer extends Uint8Array {
  copy(target: Uint8Array): number
}

interface TTFSubsetInternals {
  _addGlyph(gid: number): number
  glyf: GlyfBuffer[]
  offset: number
}

const patched = new WeakSet<object>()

/** À appeler avec une police TrueType chargée par fontkit, avant d'enregistrer le PDF. */
export function fixTrueTypeSubset(font: Font): void {
  const subset = (font as unknown as { createSubset(): object }).createSubset()
  const proto = Object.getPrototypeOf(subset) as TTFSubsetInternals
  if (patched.has(proto) || typeof proto._addGlyph !== 'function' || !('glyphEncoder' in subset)) return
  patched.add(proto)
  const addGlyph = proto._addGlyph
  proto._addGlyph = function (this: TTFSubsetInternals, gid: number) {
    const index = addGlyph.call(this, gid)
    const buffer = this.glyf[index]
    if (buffer.length % 2 === 1) {
      const Buffer = buffer.constructor as unknown as { alloc(size: number): GlyfBuffer }
      const padded = Buffer.alloc(buffer.length + 1)
      buffer.copy(padded)
      this.glyf[index] = padded
      this.offset += 1
    }
    return index
  }
}
