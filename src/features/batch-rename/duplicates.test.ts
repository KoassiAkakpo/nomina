import { describe, expect, it } from 'vitest'
import { filesToSetAside, setAsidePlan } from './duplicates'

describe('filesToSetAside', () => {
  it('garde le premier de chaque groupe, ou celui choisi', () => {
    expect(filesToSetAside([[1, 0, 3], [4, 2]])).toEqual([0, 3, 2])
    expect(filesToSetAside([[1, 0, 3], [4, 2]], { 0: 3 })).toEqual([1, 0, 2])
    // Un choix qui n'est pas dans le groupe (liste changée entre-temps) revient au défaut.
    expect(filesToSetAside([[1, 0]], { 0: 7 })).toEqual([0])
  })
})

describe('setAsidePlan', () => {
  const names = ['a.jpg', 'copie.jpg', 'b.jpg', 'Copie.JPG']

  it('déplace les doublons dans « Doublons »', () => {
    expect(setAsidePlan(names, [1, 2], [])).toEqual({
      ops: [
        { from: 'copie.jpg', to: 'Doublons/copie.jpg' },
        { from: 'b.jpg', to: 'Doublons/b.jpg' },
      ],
      folder: 'Doublons',
      newFolder: true,
      conflict: undefined,
    })
  })

  it('réutilise un dossier existant et évite les noms qu’il contient', () => {
    const p = setAsidePlan(names, [1, 3], [
      { path: 'doublons', kind: 'directory' },
      { path: 'doublons/copie.jpg', kind: 'file' },
    ])
    expect(p.ops.map((o) => o.to)).toEqual(['doublons/copie (2).jpg', 'doublons/Copie (3).JPG'])
    expect(p).toMatchObject({ folder: 'doublons', newFolder: false })
  })

  it('signale un fichier qui porte déjà le nom du dossier', () => {
    expect(setAsidePlan(['Doublons', 'x', 'y'], [2], []).conflict).toBe('Doublons')
  })
})
