import { describe, expect, it } from 'vitest'
import { buildMergePlan, checkStamps, DEFAULT_STAMPS, defaultOutputName, movePage, pagesOf, resetPages, rotatePages, toggleDeleted, type SourceFile } from './plan'

const a: SourceFile = { id: 'a', name: 'Contrat.pdf', pageCount: 3 }
const b: SourceFile = { id: 'b', name: 'Annexe.pdf', pageCount: 2 }
const ids = (pages: { id: string }[]) => pages.map((p) => p.id)

describe('opérations sur les pages', () => {
  it('liste les pages des fichiers dans l’ordre', () => {
    expect(ids(resetPages([a, b]))).toEqual(['a:0', 'a:1', 'a:2', 'b:0', 'b:1'])
  })

  it('déplace une page', () => {
    const pages = pagesOf(a)
    expect(ids(movePage(pages, 0, 2))).toEqual(['a:1', 'a:2', 'a:0'])
    expect(ids(movePage(pages, 2, 0))).toEqual(['a:2', 'a:0', 'a:1'])
    expect(movePage(pages, 1, 1)).toBe(pages)
  })

  it('fait pivoter une page ou toutes', () => {
    const one = rotatePages(pagesOf(a), -90, 'a:1')
    expect(one.map((p) => p.rotation)).toEqual([0, 270, 0])
    expect(rotatePages(one, 90).map((p) => p.rotation)).toEqual([90, 0, 90])
  })

  it('supprime et remet une page', () => {
    const pages = toggleDeleted(pagesOf(a), 'a:1')
    expect(pages[1].deleted).toBe(true)
    expect(toggleDeleted(pages, 'a:1')[1].deleted).toBe(false)
  })
})

describe('buildMergePlan', () => {
  it('assemble les pages gardées, dans l’ordre affiché', () => {
    let pages = resetPages([a, b])
    pages = movePage(pages, 3, 0)
    pages = toggleDeleted(pages, 'a:1')
    pages = rotatePages(pages, 90, 'a:2')
    const plan = buildMergePlan([a, b], pages, 'Dossier : complet')
    expect(plan.specs).toEqual([
      { source: 1, index: 0, rotation: 0 },
      { source: 0, index: 0, rotation: 0 },
      { source: 0, index: 2, rotation: 90 },
      { source: 1, index: 1, rotation: 0 },
    ])
    expect(plan).toMatchObject({ deletedCount: 1, ready: true, fileName: 'Dossier _ complet.pdf' })
  })

  it('ignore les pages d’un fichier retiré', () => {
    const plan = buildMergePlan([b], resetPages([a, b]), 'x')
    expect(plan.specs).toEqual([{ source: 0, index: 0, rotation: 0 }, { source: 0, index: 1, rotation: 0 }])
  })

  it('bloque quand toutes les pages sont supprimées', () => {
    const plan = buildMergePlan([a], pagesOf(a).map((p) => ({ ...p, deleted: true })), 'x')
    expect(plan.ready).toBe(false)
    expect(plan.error).toMatch(/rien à enregistrer/)
  })

  it('propose un nom', () => {
    expect(defaultOutputName([a, b])).toBe('Contrat - fusionné')
    expect(defaultOutputName([a])).toBe('Contrat - modifié')
    expect(defaultOutputName([])).toBe('')
  })
})

describe('checkStamps', () => {
  const date = new Date(2026, 0, 1)

  it('ne produit rien quand aucun tampon n’est activé', () => {
    expect(checkStamps(DEFAULT_STAMPS, date)).toEqual({ options: undefined, errors: {}, ok: true })
  })

  it('traduit les tampons activés', () => {
    const settings = { ...DEFAULT_STAMPS, numbering: { ...DEFAULT_STAMPS.numbering, enabled: true } }
    const { options, ok } = checkStamps(settings, date)
    expect(ok).toBe(true)
    expect(options).toMatchObject({ numbering: { template: 'Page {n} sur {total}' }, text: undefined, watermark: undefined })
  })

  it('signale les erreurs de chaque tampon', () => {
    const { errors, ok, options } = checkStamps(
      {
        numbering: { ...DEFAULT_STAMPS.numbering, enabled: true, template: '{page}' },
        text: { ...DEFAULT_STAMPS.text, enabled: true, size: 200 },
        watermark: { ...DEFAULT_STAMPS.watermark, enabled: true, text: ' ' },
      },
      date,
    )
    expect(ok).toBe(false)
    expect(options).toBeUndefined()
    expect(errors.numbering).toMatch(/\{page\}/)
    expect(errors.text).toMatch(/entre 6 et 72/)
    expect(errors.watermark).toMatch(/vide/)
  })
})
