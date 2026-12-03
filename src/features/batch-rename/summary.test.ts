import { describe, expect, it } from 'vitest'
import { buildRenamePlan, type RenameOptions } from './plan'
import { renameSummary } from './summary'

const options: RenameOptions = { start: 1, sort: 'nom', search: '', replace: '', lowercaseExt: false }

describe('récapitulatif du renommage', () => {
  it('donne les anciens et les nouveaux noms dans l’ordre, avec les remarques', () => {
    const files = [
      { name: 'b.jpg', size: 1, lastModified: 0 },
      { name: 'a.jpg', size: 1, lastModified: 0 },
    ]
    const plan = buildRenamePlan({ files, template: 'Photo {n:01}', options, folderTemplate: '{date:AAAA}', now: new Date(2026, 0, 1) })
    expect(renameSummary(plan.items)).toEqual([
      ['N°', 'Nom actuel', 'Nouveau nom', 'Dossier', 'Remarques'],
      [1, 'a.jpg', 'Photo 01.jpg', '2026', ''],
      [2, 'b.jpg', 'Photo 02.jpg', '2026', ''],
    ])
  })
})
