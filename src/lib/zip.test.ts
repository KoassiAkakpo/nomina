import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { zipLazy } from './zip'

describe('zipLazy', () => {
  it('produit un ZIP lisible et signale la progression', async () => {
    const enc = new TextEncoder()
    const progress: number[] = []
    const chunks = await zipLazy(
      [
        { name: 'Séminaire 001.txt', read: async () => enc.encode('un') },
        { name: 'Séminaire 002.txt', read: async () => enc.encode('deux') },
      ],
      (done) => progress.push(done),
    )
    const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
    let offset = 0
    for (const c of chunks) {
      bytes.set(c, offset)
      offset += c.length
    }
    const files = unzipSync(bytes)
    expect(Object.keys(files)).toEqual(['Séminaire 001.txt', 'Séminaire 002.txt'])
    expect(new TextDecoder().decode(files['Séminaire 002.txt'])).toBe('deux')
    expect(progress).toEqual([1, 2])
  })
  it('laisse de côté un fichier dont la lecture renvoie null', async () => {
    const chunks = await zipLazy([
      { name: 'a.txt', read: async () => new TextEncoder().encode('a') },
      { name: 'illisible.txt', read: async () => null },
    ])
    expect(Object.keys(unzipSync(new Uint8Array(await new Blob(chunks as Uint8Array<ArrayBuffer>[]).arrayBuffer())))).toEqual(['a.txt'])
  })
})
