import { describe, expect, it } from 'vitest'
import { buildSplitPlan } from './plan'
import { splitSummary } from './summary'

describe('récapitulatif de la découpe', () => {
  it('liste les fichiers, leurs pages et les colonnes de l’Excel', () => {
    const rows = [
      { Nom: 'Diop', Prénom: 'Awa' },
      { Nom: 'Diop', Prénom: 'Awa' },
      { Nom: 'Sarr', Prénom: null },
    ]
    const plan = buildSplitPlan({ pageCount: 6, rows, template: '{Nom} {Prénom}' })
    expect(splitSummary(plan.items, rows, ['Nom', 'Prénom'])).toEqual([
      ['Ligne', 'Fichier', 'Dossier', 'Pages', 'Nombre de pages', 'Nom', 'Prénom', 'Remarques'],
      [1, 'Diop Awa.pdf', '', '1-2', 2, 'Diop', 'Awa', ''],
      [2, 'Diop Awa (2).pdf', '', '3-4', 2, 'Diop', 'Awa', 'Nom modifié pour éviter un doublon'],
      [3, 'Sarr.pdf', '', '5-6', 2, 'Sarr', null, 'Vide : Prénom'],
    ])
  })

  it('signale une ligne introuvable dans le PDF, sans fichier', () => {
    const rows = [{ Nom: 'Diop' }, { Nom: 'Sarr' }]
    const plan = buildSplitPlan({
      pageCount: 2,
      rows,
      template: '{Nom}',
      assignment: { mode: 'texte', columns: ['Nom'], pageTexts: ['Attestation Diop', 'suite'] },
    })
    const [, first, second] = splitSummary(plan.items, rows, [])
    expect(first).toEqual([1, 'Diop.pdf', '', '1-2', 2, ''])
    expect(second).toEqual([2, '', '', '', 0, 'Introuvable dans le PDF, aucun fichier'])
  })
})
