import { describe, expect, it } from 'vitest'
import { applyRenames, RenameError, renameLogCsv, type RenameTarget } from './apply'

/** Dossier en mémoire, insensible à la casse comme macOS et Windows. */
class FakeDir implements RenameTarget {
  files = new Map<string, string>()
  failOn?: (from: string, to: string) => boolean
  calls = 0

  constructor(names: string[]) {
    for (const n of names) this.files.set(n, `contenu de ${n}`)
  }

  private find(name: string) {
    return [...this.files.keys()].find((k) => k.toLowerCase() === name.toLowerCase())
  }

  async rename(from: string, to: string) {
    this.calls++
    if (this.failOn?.(from, to)) throw new Error('disque plein')
    if (!this.files.has(from)) throw new Error(`introuvable : ${from}`)
    const existing = this.find(to)
    if (existing && existing !== from) throw new Error(`existe déjà : ${to}`)
    const content = this.files.get(from)!
    this.files.delete(from)
    this.files.set(to, content)
  }

  snapshot() {
    return Object.fromEntries([...this.files].sort())
  }
}

const opts = { tempPrefix: '.tmp-' }

describe('applyRenames', () => {
  it('renomme et signale la progression', async () => {
    const dir = new FakeDir(['IMG_1.jpg', 'IMG_2.jpg'])
    const progress: number[] = []
    await applyRenames(dir, [{ from: 'IMG_1.jpg', to: 'Gorée 01.jpg' }, { from: 'IMG_2.jpg', to: 'Gorée 02.jpg' }], {
      ...opts,
      onProgress: (done) => progress.push(done),
    })
    expect(dir.snapshot()).toEqual({ 'Gorée 01.jpg': 'contenu de IMG_1.jpg', 'Gorée 02.jpg': 'contenu de IMG_2.jpg' })
    expect(progress).toEqual([1, 2, 3, 4])
  })

  it('échange deux noms et change la casse seule', async () => {
    const dir = new FakeDir(['a.txt', 'b.txt', 'photo.JPG'])
    await applyRenames(dir, [{ from: 'a.txt', to: 'b.txt' }, { from: 'b.txt', to: 'a.txt' }, { from: 'photo.JPG', to: 'photo.jpg' }], opts)
    expect(dir.snapshot()).toEqual({ 'a.txt': 'contenu de b.txt', 'b.txt': 'contenu de a.txt', 'photo.jpg': 'contenu de photo.JPG' })
  })

  it('ignore les noms inchangés', async () => {
    const dir = new FakeDir(['a.txt'])
    expect(await applyRenames(dir, [{ from: 'a.txt', to: 'a.txt' }], opts)).toEqual([])
    expect(dir.calls).toBe(0)
  })

  it('refuse deux fichiers vers le même nom', async () => {
    const dir = new FakeDir(['a', 'b'])
    await expect(applyRenames(dir, [{ from: 'a', to: 'x' }, { from: 'b', to: 'X' }], opts)).rejects.toThrow(/Deux fichiers/)
    expect(dir.calls).toBe(0)
  })

  it('remet tout en place si une étape échoue', async () => {
    const dir = new FakeDir(['a', 'b', 'c'])
    const before = dir.snapshot()
    dir.failOn = (from, to) => from === '.tmp-2' && to === 'z'
    const error = await applyRenames(dir, [{ from: 'a', to: 'b' }, { from: 'b', to: 'y' }, { from: 'c', to: 'z' }], opts).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RenameError)
    expect((error as RenameError).rolledBack).toBe(true)
    expect((error as RenameError).message).toMatch(/Rien n’a été modifié/)
    expect(dir.snapshot()).toEqual(before)
  })

  it('liste les fichiers bloqués si le retour en arrière échoue aussi', async () => {
    const dir = new FakeDir(['a', 'b'])
    dir.failOn = (from, to) => (from === '.tmp-1' && to === 'y') || (from === '.tmp-0' && to === 'a')
    const error = (await applyRenames(dir, [{ from: 'a', to: 'x' }, { from: 'b', to: 'y' }], opts).catch((e: unknown) => e)) as RenameError
    expect(error.rolledBack).toBe(false)
    expect(error.stranded).toEqual([{ original: 'a', current: '.tmp-0' }])
  })
})

describe('renameLogCsv', () => {
  it('produit un CSV pour Excel en français', () => {
    expect(renameLogCsv([{ from: 'a;b.jpg', to: 'Le "best".jpg' }])).toBe('﻿Ancien nom;Nouveau nom\r\n"a;b.jpg";"Le ""best"".jpg"\r\n')
  })
})
