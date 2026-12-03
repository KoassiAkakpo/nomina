import { describe, expect, it } from 'vitest'
import {
  buildMergePlan,
  checkStamps,
  clickSelect,
  DEFAULT_STAMPS,
  MAX_RENDER_SIDE,
  pageImageNames,
  renderScale,
  defaultOutputName,
  movePage,
  movePages,
  movePagesToEdge,
  pagesOf,
  resetPages,
  rotatePages,
  setDeleted,
  toggleDeleted,
  type SourceFile,
} from './plan'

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

  it('déplace plusieurs pages d’un bloc, dans leur ordre', () => {
    const pages = resetPages([a, b])
    // Vers l'avant : le bloc se pose après la page visée.
    expect(ids(movePages(pages, new Set(['a:0', 'a:2']), 3))).toEqual(['a:1', 'b:0', 'a:0', 'a:2', 'b:1'])
    // Vers l'arrière : avant la page visée.
    expect(ids(movePages(pages, new Set(['b:1', 'a:2']), 0))).toEqual(['a:2', 'b:1', 'a:0', 'a:1', 'b:0'])
    // Une seule page : comme movePage.
    expect(ids(movePages(pages, new Set(['a:0']), 2))).toEqual(ids(movePage(pages, 0, 2)))
    // Sur une page du bloc, ou sans sélection : rien ne bouge.
    expect(movePages(pages, new Set(['a:0', 'a:1']), 1)).toBe(pages)
    expect(movePages(pages, new Set(), 1)).toBe(pages)
  })

  it('met une sélection au début ou à la fin', () => {
    const pages = resetPages([a, b])
    const chosen = new Set(['b:0', 'a:1'])
    expect(ids(movePagesToEdge(pages, chosen, 'debut'))).toEqual(['a:1', 'b:0', 'a:0', 'a:2', 'b:1'])
    expect(ids(movePagesToEdge(pages, chosen, 'fin'))).toEqual(['a:0', 'a:2', 'b:1', 'a:1', 'b:0'])
  })

  it('fait pivoter et supprime une sélection', () => {
    const chosen = new Set(['a:0', 'a:2'])
    expect(rotatePages(pagesOf(a), 90, chosen).map((p) => p.rotation)).toEqual([90, 0, 90])
    const deleted = setDeleted(pagesOf(a), chosen, true)
    expect(deleted.map((p) => p.deleted)).toEqual([true, false, true])
    expect(setDeleted(deleted, chosen, false).every((p) => !p.deleted)).toBe(true)
  })

  it('sélectionne au clic, et une plage avec Maj', () => {
    const pages = resetPages([a, b])
    const one = clickSelect(pages, new Set(), 'a:1', { shift: false })
    expect([...one]).toEqual(['a:1'])
    expect([...clickSelect(pages, one, 'a:1', { shift: false })]).toEqual([])
    // Maj+clic de a:1 à b:0, dans les deux sens.
    expect([...clickSelect(pages, one, 'b:0', { shift: true, anchor: 'a:1' })].sort()).toEqual(['a:1', 'a:2', 'b:0'])
    const backwards = clickSelect(pages, new Set(['b:0']), 'a:0', { shift: true, anchor: 'b:0' })
    expect([...backwards].sort()).toEqual(['a:0', 'a:1', 'a:2', 'b:0'])
    // L'ancre désélectionnée : Maj+clic désélectionne la plage.
    const all = new Set(ids(pages))
    all.delete('a:0')
    expect([...clickSelect(pages, all, 'a:2', { shift: true, anchor: 'a:0' })].sort()).toEqual(['b:0', 'b:1'])
    // Sans ancre, Maj+clic est un clic simple.
    expect([...clickSelect(pages, new Set(), 'b:1', { shift: true })]).toEqual(['b:1'])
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
        image: { ...DEFAULT_STAMPS.image, enabled: true },
      },
      date,
    )
    expect(ok).toBe(false)
    expect(options).toBeUndefined()
    expect(errors.numbering).toMatch(/\{page\}/)
    expect(errors.text).toMatch(/entre 6 et 72/)
    expect(errors.watermark).toMatch(/vide/)
    expect(errors.image).toMatch(/Choisis une image/)
  })

  it('traduit le tampon image, sans le fichier ni l’aperçu gardés par la page', () => {
    const source = { data: new Uint8Array([1]), format: 'png' as const, pixelWidth: 4, pixelHeight: 2, url: 'blob:x' }
    const image = { ...DEFAULT_STAMPS.image, enabled: true, source, pages: 'derniere' as const }
    expect(checkStamps({ ...DEFAULT_STAMPS, image }, date).options?.image).toEqual({
      data: source.data,
      format: 'png',
      pixelWidth: 4,
      pixelHeight: 2,
      position: 'bas-droite',
      widthCm: 4,
      pages: 'derniere',
    })
    expect(checkStamps({ ...DEFAULT_STAMPS, image: { ...image, widthCm: 40 } }, date).errors.image).toMatch(/entre 0,5 et 25 cm/)
  })
})

describe('pages en images', () => {
  it('nomme les images dans l’ordre des pages', () => {
    expect(pageImageNames('Contrat', 3, '.jpg')).toEqual(['Contrat - page 01.jpg', 'Contrat - page 02.jpg', 'Contrat - page 03.jpg'])
    expect(pageImageNames('Rapport', 120, '.png')[0]).toBe('Rapport - page 001.png')
  })

  it('rend à la résolution voulue, sans dépasser la taille qu’un navigateur sait dessiner', () => {
    expect(renderScale(595, 842, 150)).toBeCloseTo(150 / 72)
    // A0 (2384 × 3370 pt) à 300 dpi ferait plus de 14 000 pixels : ramené à 8000.
    expect(renderScale(2384, 3370, 300) * 3370).toBeCloseTo(MAX_RENDER_SIDE)
  })
})
