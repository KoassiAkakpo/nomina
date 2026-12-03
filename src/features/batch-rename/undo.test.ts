import { describe, expect, it } from 'vitest'
import { parseRenameLog } from '@/lib/rename/log'
import { buildUndoPlan } from './undo'

const plan = (csv: string, files: string[], existing: { path: string; kind: 'file' | 'directory' }[] = []) =>
  buildUndoPlan({ log: parseRenameLog(csv), files, existing })

const statuses = (p: ReturnType<typeof plan>) => p.items.map((i) => [i.current, i.status])

describe('buildUndoPlan', () => {
  it('remet chaque fichier à son ancien nom, y compris depuis un sous-dossier', () => {
    const p = plan('IMG_1.jpg;Awa.jpg\nIMG_2.jpg;2026/12/Moussa.jpg', ['Awa.jpg'], [
      { path: '2026', kind: 'directory' },
      { path: '2026/12', kind: 'directory' },
      { path: '2026/12/moussa.JPG', kind: 'file' },
    ])
    expect(p.ops).toEqual([
      { from: 'Awa.jpg', to: 'IMG_1.jpg' },
      { from: '2026/12/Moussa.jpg', to: 'IMG_2.jpg' },
    ])
    expect(p.folders).toEqual(['2026', '2026/12'])
    expect(p.ready).toBe(true)
  })

  it('repère les fichiers déjà annulés ou introuvables', () => {
    const p = plan('a.jpg;A1.jpg\nb.jpg;B1.jpg\nc.jpg;C1.jpg', ['A1.jpg', 'b.jpg'])
    expect(statuses(p)).toEqual([
      ['A1.jpg', 'ok'],
      ['B1.jpg', 'deja'],
      ['C1.jpg', 'introuvable'],
    ])
  })

  it('gère les échanges, mais pas un ancien nom pris par un fichier qui reste', () => {
    expect(statuses(plan('a.jpg;b.jpg\nb.jpg;a.jpg', ['a.jpg', 'b.jpg']))).toEqual([
      ['b.jpg', 'ok'],
      ['a.jpg', 'ok'],
    ])
    // x.jpg occupe l'ancien nom de y.jpg, et ne peut pas bouger : son propre ancien nom, w.jpg, est pris par un fichier qui reste.
    const p = plan('x.jpg;y.jpg\nw.jpg;x.jpg', ['y.jpg', 'x.jpg', 'w.jpg'])
    expect(statuses(p)).toEqual([
      ['y.jpg', 'pris'],
      ['x.jpg', 'pris'],
    ])
    expect(p.ready).toBe(false)
  })

  it('un changement de casse seule n’est pas bloqué par lui-même', () => {
    expect(statuses(plan('photo.JPG;photo.jpg', ['photo.jpg']))).toEqual([['photo.jpg', 'ok']])
  })

  it('ignore les noms cités sur plusieurs lignes', () => {
    const p = plan('a.jpg;n.jpg\nb.jpg;N.jpg\nc.jpg;d.jpg', ['n.jpg', 'd.jpg'])
    expect(statuses(p)).toEqual([
      ['n.jpg', 'doublon'],
      ['N.jpg', 'doublon'],
      ['d.jpg', 'ok'],
    ])
  })
})
