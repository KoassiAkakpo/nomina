import { describe, expect, it } from 'vitest'
import { findDuplicates, sha256 } from './duplicates'

const contents = ['photo', 'photo', 'autre', 'photo', 'phot0', '', '']
const files = [
  { name: 'IMG_2.jpg', size: 5, lastModified: 30 },
  { name: 'copie.jpg', size: 5, lastModified: 10 },
  { name: 'b.jpg', size: 5, lastModified: 0 },
  { name: 'IMG_10.jpg', size: 5, lastModified: 30 },
  { name: 'c.jpg', size: 5, lastModified: 0 },
  { name: 'vide1.txt', size: 0, lastModified: 0 },
  { name: 'vide2.txt', size: 0, lastModified: 0 },
]
const digest = (i: number) => sha256(new TextEncoder().encode(contents[i]))

describe('findDuplicates', () => {
  it('regroupe les contenus identiques, le plus ancien d’abord, et ignore les fichiers vides', async () => {
    const progress: number[] = []
    const r = await findDuplicates(files, digest, (done) => progress.push(done))
    // À date égale, l'ordre des noms tient compte des nombres : IMG_2 avant IMG_10.
    expect(r.groups).toEqual([[1, 0, 3]])
    expect(r.read).toBe(5)
    expect(progress).toEqual([1, 2, 3, 4, 5])
  })

  it('ne lit pas les fichiers dont la taille est unique', async () => {
    const read: number[] = []
    const r = await findDuplicates(
      [
        { name: 'a', size: 1, lastModified: 0 },
        { name: 'b', size: 2, lastModified: 0 },
      ],
      async (i) => (read.push(i), 'x'),
    )
    expect(r).toEqual({ groups: [], read: 0 })
    expect(read).toEqual([])
  })

  it('s’arrête si on annule', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(findDuplicates(files, digest, undefined, controller.signal)).rejects.toThrow()
  })
})
