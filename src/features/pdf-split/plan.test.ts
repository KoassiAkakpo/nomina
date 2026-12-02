import { describe, expect, it } from 'vitest'
import { buildSplitPlan, defaultTemplate } from './plan'

const rows = [
  { Nom: 'Ba', Prénom: 'Awa' },
  { Nom: 'Diop', Prénom: null },
  { Nom: 'Ba', Prénom: 'Awa' },
]

describe('buildSplitPlan', () => {
  it('associe les pages et construit les noms', () => {
    const plan = buildSplitPlan({ pageCount: 6, rows, template: '{n:00} {Nom|maj} {Prénom} p{pages}' })
    expect(plan.ready).toBe(true)
    expect(plan.pagesPerFile).toBe(2)
    expect(plan.items.map((i) => i.fileName)).toEqual(['01 BA Awa p1-2.pdf', '02 DIOP p3-4.pdf', '03 BA Awa p5-6.pdf'])
    expect(plan.items[1].empty).toEqual(['Prénom'])
  })

  it('dédoublonne les noms identiques', () => {
    const plan = buildSplitPlan({ pageCount: 3, rows, template: '{Nom}' })
    expect(plan.items.map((i) => [i.fileName, i.deduped])).toEqual([
      ['Ba.pdf', false],
      ['Diop.pdf', false],
      ['Ba (2).pdf', true],
    ])
  })

  it('bloque si les pages ne se répartissent pas', () => {
    const plan = buildSplitPlan({ pageCount: 4, rows, template: '{Nom}' })
    expect(plan.ready).toBe(false)
    expect(plan.pagesError).toMatch(/4 pages pour 3 lignes/)
    expect(plan.items[0].fileName).toBe('Ba.pdf')
  })

  it('bloque sur une colonne inconnue ou un modèle invalide', () => {
    expect(buildSplitPlan({ pageCount: 3, rows, template: '{Ville}' })).toMatchObject({ ready: false, unknownVariables: ['Ville'] })
    expect(buildSplitPlan({ pageCount: 3, rows, template: '{Nom' }).templateError).toMatchObject({ position: 0 })
    expect(buildSplitPlan({ pageCount: 3, rows, template: '  ' }).templateError?.message).toMatch(/vide/)
  })

  it('laisse une colonne Excel prendre le pas sur une variable intégrée', () => {
    const plan = buildSplitPlan({ pageCount: 1, rows: [{ Date: 'mardi' }], template: '{date}', now: new Date(2026, 0, 1) })
    expect(plan.items[0].fileName).toBe('mardi.pdf')
  })
})

describe('defaultTemplate', () => {
  it('propose les deux premières colonnes', () => {
    expect(defaultTemplate(['Nom', 'Prénom', 'Ville'])).toBe('{Nom} {Prénom}')
  })
})

describe('buildSplitPlan sans PDF', () => {
  it('prévisualise les noms mais n’est pas prêt', () => {
    const plan = buildSplitPlan({ rows, template: '{Nom}' })
    expect(plan.ready).toBe(false)
    expect(plan.pagesError).toBeUndefined()
    expect(plan.items[0]).toMatchObject({ fileName: 'Ba.pdf', range: undefined })
  })
})
