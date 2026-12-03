import { describe, expect, it } from 'vitest'
import {
  buildSplitPlan,
  byBookmarks,
  DEFAULT_PAGES_TEMPLATE,
  defaultBookmarkTemplate,
  defaultTemplate,
  everyNPages,
  suggestMatchColumns,
} from './plan'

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

describe('buildSplitPlan en mode texte', () => {
  const people = [
    { Matricule: 'A12', Nom: 'Ba', Prénom: 'Awa' },
    { Matricule: 'B7', Nom: 'Diop', Prénom: 'Moussa' },
    { Matricule: 'C3', Nom: 'Ba', Prénom: 'Fatou' },
  ]
  const texte = (pageTexts?: string[], columns = ['Nom', 'Prénom']) => ({ mode: 'texte' as const, columns, pageTexts })

  it('attribue les pages d’après leur texte', () => {
    const plan = buildSplitPlan({
      rows: people,
      template: '{Nom} {Prénom} p{pages}',
      assignment: texte(['Fatou BA', 'suite', 'Moussa DIOP', 'Awa Ba']),
    })
    expect(plan.ready).toBe(true)
    expect(plan.fileCount).toBe(3)
    expect(plan.pagesPerFile).toBeUndefined()
    expect(plan.items.map((i) => i.fileName)).toEqual(['Ba Awa p4.pdf', 'Diop Moussa p3.pdf', 'Ba Fatou p1-2.pdf'])
  })

  it('signale les lignes introuvables sans bloquer', () => {
    const plan = buildSplitPlan({ rows: people, template: '{Nom}', assignment: texte(['Awa Ba', 'Fatou Ba']) })
    expect(plan.ready).toBe(true)
    expect(plan.fileCount).toBe(2)
    expect(plan.items[1]).toMatchObject({ notFound: true, range: undefined })
    // La ligne introuvable ne compte pas dans les doublons.
    expect(plan.items.map((i) => i.fileName)).toEqual(['Ba.pdf', 'Diop.pdf', 'Ba (2).pdf'])
  })

  it('bloque sur une page ambiguë', () => {
    const plan = buildSplitPlan({ rows: people, template: '{Nom}', assignment: texte(['Ba'], ['Nom']) })
    expect(plan.ready).toBe(false)
    expect(plan.pagesError).toMatch(/page 1 \(lignes 1, 3\)/)
  })

  it('bloque sur un PDF sans texte ou sans colonne choisie', () => {
    expect(buildSplitPlan({ rows: people, template: '{Nom}', assignment: texte(['', '']) }).pagesError).toMatch(/scan/)
    expect(buildSplitPlan({ rows: people, template: '{Nom}', assignment: texte(['Awa Ba'], []) }).pagesError).toMatch(/au moins une colonne/)
  })

  it('n’est pas prêt tant que le texte n’est pas extrait', () => {
    const plan = buildSplitPlan({ rows: people, template: '{Nom}', assignment: texte() })
    expect(plan).toMatchObject({ ready: false, pagesError: undefined })
    expect(plan.items[0].notFound).toBe(false)
  })
})

describe('suggestMatchColumns', () => {
  it('propose la première colonne aux valeurs uniques', () => {
    expect(suggestMatchColumns(['Nom', 'Matricule'], [{ Nom: 'Ba', Matricule: 1 }, { Nom: 'Ba', Matricule: 2 }])).toEqual(['Matricule'])
    expect(suggestMatchColumns(['Nom'], [{ Nom: 'Ba' }, { Nom: 'Ba' }])).toEqual(['Nom'])
  })
})

describe('découpes sans Excel', () => {
  it('toutes les N pages', () => {
    const { rows, assignment } = everyNPages('Contrat', 5, 2)
    const plan = buildSplitPlan({ rows, assignment, template: DEFAULT_PAGES_TEMPLATE })
    expect(plan.ready).toBe(true)
    expect(plan.items.map((i) => i.fileName)).toEqual(['Contrat p1-2.pdf', 'Contrat p3-4.pdf', 'Contrat p5.pdf'])
    expect(plan.pagesPerFile).toBeUndefined()
  })

  it('bloque sur un nombre de pages invalide', () => {
    const { rows, assignment } = everyNPages('Contrat', 5, 0)
    const plan = buildSplitPlan({ rows, assignment, template: '{nom}' })
    expect(plan.ready).toBe(false)
    expect(plan.pagesError).toMatch(/au moins 1/)
  })

  it('par signet', () => {
    const bookmarks = [
      { title: 'Introduction', page: 1, level: 1 },
      { title: 'Budget : 2026/2027', page: 3, level: 1 },
    ]
    const { rows, assignment, split } = byBookmarks('Rapport', 4, bookmarks, 1)
    const plan = buildSplitPlan({ rows, assignment, template: defaultBookmarkTemplate(split.sections.length) })
    expect(plan.ready).toBe(true)
    expect(plan.items.map((i) => i.fileName)).toEqual(['01 Introduction.pdf', '02 Budget _ 2026_2027.pdf'])
  })

  it('bloque sur un PDF sans signets', () => {
    const { rows, assignment } = byBookmarks('Rapport', 4, [], 1)
    expect(buildSplitPlan({ rows, assignment, template: '{signet}' }).pagesError).toMatch(/pas de signets/)
  })

  it('numérote sur assez de chiffres', () => {
    expect(defaultBookmarkTemplate(5)).toBe('{n:00} {signet}')
    expect(defaultBookmarkTemplate(120)).toBe('{n:000} {signet}')
  })
})

describe('buildSplitPlan, rangement dans des dossiers', () => {
  const rows = [
    { Nom: 'Diop', Service: 'Finances' },
    { Nom: 'Diop', Service: 'Finances' },
    { Nom: 'Diop', Service: 'Programmes' },
    { Nom: 'Ba', Service: null },
  ]

  it('range chaque fichier dans le dossier de sa colonne, et dédoublonne par dossier', () => {
    const p = buildSplitPlan({ pageCount: 4, rows, template: '{Nom}', folderTemplate: '{Service}' })
    expect(p.items.map((i) => i.path)).toEqual(['Finances/Diop.pdf', 'Finances/Diop (2).pdf', 'Programmes/Diop.pdf', 'Ba.pdf'])
    expect(p.items[3].empty).toEqual(['Service'])
    expect(p.ready).toBe(true)
  })

  it('bloque sur une erreur ou une variable inconnue dans le modèle de dossier', () => {
    expect(buildSplitPlan({ pageCount: 4, rows, template: '{Nom}', folderTemplate: '{Service' })).toMatchObject({ ready: false })
    expect(buildSplitPlan({ pageCount: 4, rows, template: '{Nom}', folderTemplate: '{Ville}' }).unknownVariables).toEqual(['Ville'])
  })
})
