import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { PDFDict, PDFDocument, PDFHexString, PDFName, type PDFRef, StandardFonts } from 'pdf-lib'
import { utils, write } from 'xlsx'

async function makePdf(pages: number) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([200 + i, 200])
  return Buffer.from(await doc.save())
}

async function makeTextPdf(pages: string[]) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of pages) doc.addPage([300, 200]).drawText(text, { x: 20, y: 100, size: 14, font })
  return Buffer.from(await doc.save())
}

interface Outline {
  title: string
  page: number
  children?: Outline[]
}

/** PDF dont chaque page a une largeur différente (200, 201…), avec un sommaire de signets. */
async function makeBookmarkedPdf(pages: number, outline: Outline[]) {
  const doc = await makePdfDoc(pages)
  const ctx = doc.context
  const addLevel = (items: Outline[], parent: PDFRef) => {
    const refs = items.map(() => ctx.nextRef())
    items.forEach((item, i) => {
      const dict = ctx.obj({ Title: PDFHexString.fromText(item.title), Parent: parent, Dest: [doc.getPage(item.page - 1).ref, PDFName.of('Fit')] }) as PDFDict
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1])
      if (i < items.length - 1) dict.set(PDFName.of('Next'), refs[i + 1])
      if (item.children?.length) {
        const [first, last] = addLevel(item.children, refs[i])
        dict.set(PDFName.of('First'), first)
        dict.set(PDFName.of('Last'), last)
      }
      ctx.assign(refs[i], dict)
    })
    return [refs[0], refs[refs.length - 1]] as const
  }
  const root = ctx.nextRef()
  const [first, last] = addLevel(outline, root)
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: first, Last: last }))
  doc.catalog.set(PDFName.of('Outlines'), root)
  return Buffer.from(await doc.save())
}

async function makePdfDoc(pages: number) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([200 + i, 200])
  return doc
}

async function unzipDownload(page: Page, button: RegExp) {
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: button }).click()
  return unzipSync(new Uint8Array(await readFile(await (await downloadPromise).path())))
}

function makeXlsx(rows: unknown[][]) {
  const wb = utils.book_new()
  utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), 'Participants')
  return Buffer.from(write(wb, { type: 'buffer', bookType: 'xlsx' }))
}

const PARTICIPANTS = [
  ['Nom', 'Prénom'],
  ['Ba', 'Awa'],
  ['Diop', 'Moussa'],
  ['Ndiaye', 'Fatou'],
]

async function upload(page: Page, pdfPages: number) {
  await page.goto('/')
  await page.getByLabel('Fichier PDF').setInputFiles({ name: 'attestations.pdf', mimeType: 'application/pdf', buffer: await makePdf(pdfPages) })
  await page.getByLabel('Fichier Excel').setInputFiles({
    name: 'participants.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: makeXlsx(PARTICIPANTS),
  })
}

test('découpe un PDF et télécharge un ZIP nommé d’après l’Excel', async ({ page }) => {
  await upload(page, 6)
  await expect(page.getByText('6 pages')).toBeVisible()
  await expect(page.getByText('3 lignes, 2 colonnes')).toBeVisible()

  const template = page.getByLabel('Modèle de nom')
  await expect(template).toHaveValue('{Nom} {Prénom}')
  await template.fill('Attestation {Nom|maj} ')
  await page.getByRole('button', { name: 'Prénom' }).click()
  await expect(template).toHaveValue('Attestation {Nom|maj} {Prénom}')

  await expect(page.getByText('3 fichiers de 2 pages.')).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Attestation BA Awa.pdf' })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Télécharger le ZIP \(3 fichiers\)/ }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('attestations - découpé.zip')

  const files = unzipSync(new Uint8Array(await readFile(await download.path())))
  expect(Object.keys(files).sort()).toEqual(['Attestation BA Awa.pdf', 'Attestation DIOP Moussa.pdf', 'Attestation NDIAYE Fatou.pdf'])
  const second = await PDFDocument.load(files['Attestation DIOP Moussa.pdf'])
  expect(second.getPageCount()).toBe(2)
  expect(second.getPage(0).getWidth()).toBe(202)
})

test('bloque la découpe quand les pages ne tombent pas juste', async ({ page }) => {
  await upload(page, 7)
  await expect(page.getByText('Les pages ne correspondent pas aux lignes')).toBeVisible()
  await expect(page.getByRole('button', { name: /Télécharger le ZIP/ })).toBeDisabled()
})

test('signale une colonne inconnue', async ({ page }) => {
  await upload(page, 3)
  await page.getByLabel('Modèle de nom').fill('{Ville}')
  await expect(page.getByText('{Ville} ne correspond à aucune colonne')).toBeVisible()
  await expect(page.getByRole('button', { name: /Télécharger le ZIP/ })).toBeDisabled()
})

test('range les PDF dans un dossier par colonne', async ({ page }) => {
  await upload(page, 3)
  await page.getByLabel('Modèle de nom').fill('{Prénom}')
  await page.getByLabel('Ranger dans des dossiers').check()
  await expect(page.getByLabel('Modèle de dossier')).toHaveValue('{Nom}')
  await page.getByLabel('Modèle de dossier').fill('Attestations/{Nom|maj}')
  await expect(page.getByRole('cell', { name: 'Attestations/BA/Awa.pdf' })).toBeVisible()

  const files = await unzipDownload(page, /Télécharger le ZIP \(3 fichiers\)/)
  expect(Object.keys(files).sort()).toEqual(['Attestations/BA/Awa.pdf', 'Attestations/DIOP/Moussa.pdf', 'Attestations/NDIAYE/Fatou.pdf'])
})

test('refuse un fichier qui n’est pas un PDF', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Fichier PDF').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('bonjour') })
  await expect(page.getByRole('alert')).toContainText('n’est pas un fichier .pdf')
})

test('associe les pages d’après leur texte', async ({ page }) => {
  await page.goto('/')
  // Dans le désordre, avec une page de garde, une page de suite, et sans Fatou Ndiaye.
  const pdf = await makeTextPdf(['Liste des attestations', 'Attestation : Moussa DIOP', 'Annexe', 'Attestation : Awa BA'])
  await page.getByLabel('Fichier PDF').setInputFiles({ name: 'attestations.pdf', mimeType: 'application/pdf', buffer: pdf })
  await page.getByLabel('Fichier Excel').setInputFiles({
    name: 'participants.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: makeXlsx(PARTICIPANTS),
  })
  await page.getByLabel('D’après le texte des pages').check()

  // Colonne proposée : Nom, la première aux valeurs uniques. On ajoute le prénom.
  const columns = page.getByRole('group', { name: 'Colonnes à chercher dans les pages' })
  await expect(columns.getByRole('button', { name: 'Nom', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await columns.getByRole('button', { name: 'Prénom' }).click()

  await page.getByLabel('Modèle de nom').fill('{Nom} p{pages}')
  await expect(page.getByText('2 fichiers sur 3 lignes.')).toBeVisible()
  await expect(page.getByText('Ligne introuvable dans le PDF : 3.')).toBeVisible()
  await expect(page.getByText('La page 1 est mise de côté')).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Diop p2-3.pdf' })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Télécharger le ZIP \(2 fichiers\)/ }).click()
  const files = unzipSync(new Uint8Array(await readFile(await (await downloadPromise).path())))
  expect(Object.keys(files).sort()).toEqual(['Ba p4.pdf', 'Diop p2-3.pdf'])
  expect((await PDFDocument.load(files['Diop p2-3.pdf'])).getPageCount()).toBe(2)
})

test('bloque quand deux lignes correspondent à la même page', async ({ page }) => {
  await page.goto('/')
  const pdf = await makeTextPdf(['Awa Ba et Moussa Ly'])
  await page.getByLabel('Fichier PDF').setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: pdf })
  await page.getByLabel('Fichier Excel').setInputFiles({
    name: 'p.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: makeXlsx([['Nom'], ['Ba'], ['Ly']]),
  })
  await page.getByLabel('D’après le texte des pages').check()
  await expect(page.getByText(/Plusieurs lignes correspondent à la même page : page 1 \(lignes 1, 2\)/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Télécharger le ZIP/ })).toBeDisabled()
})

test('découpe toutes les N pages, sans Excel', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Toutes les N pages').check()
  await expect(page.getByLabel('Fichier Excel')).toHaveCount(0)
  await page.getByLabel('Fichier PDF').setInputFiles({ name: 'contrats.pdf', mimeType: 'application/pdf', buffer: await makePdf(5) })
  await page.getByLabel('Pages par fichier').fill('2')

  await expect(page.getByLabel('Modèle de nom')).toHaveValue('{nom} p{pages}')
  await expect(page.getByText('3 fichiers de 2 pages, le dernier en a 1.')).toBeVisible()

  const files = await unzipDownload(page, /Télécharger le ZIP \(3 fichiers\)/)
  expect(Object.keys(files).sort()).toEqual(['contrats p1-2.pdf', 'contrats p3-4.pdf', 'contrats p5.pdf'])
  const last = await PDFDocument.load(files['contrats p5.pdf'])
  expect(last.getPage(0).getWidth()).toBe(204)
})

test('découpe selon les signets', async ({ page }) => {
  await page.goto('/')
  const pdf = await makeBookmarkedPdf(7, [
    { title: 'Rapport annuel', page: 2, children: [{ title: 'Activités', page: 2 }, { title: 'Budget', page: 4 }] },
    { title: 'Annexes', page: 6 },
  ])
  await page.getByLabel('Fichier PDF').setInputFiles({ name: 'rapport.pdf', mimeType: 'application/pdf', buffer: pdf })
  await page.getByLabel('Un fichier par signet').check()

  await expect(page.getByText('4 signets dans ce PDF.')).toBeVisible()
  await expect(page.getByLabel('Modèle de nom')).toHaveValue('{n:00} {signet}')
  await expect(page.getByText('La page 1 est mise de côté')).toBeVisible()

  // Signets principaux : « Rapport annuel » (pages 2 à 5) et « Annexes » (6-7).
  await expect(page.getByLabel('Signets pris en compte')).toHaveValue('1')
  await expect(page.getByRole('cell', { name: '01 Rapport annuel.pdf' })).toBeVisible()

  // Jusqu'au niveau 2 : « Activités » est sur la même page que « Rapport annuel ».
  await page.getByLabel('Signets pris en compte').selectOption('2')
  await expect(page.getByText('« Activités » (page 2)')).toBeVisible()
  const files = await unzipDownload(page, /Télécharger le ZIP \(3 fichiers\)/)
  expect(Object.keys(files).sort()).toEqual(['01 Rapport annuel.pdf', '02 Budget.pdf', '03 Annexes.pdf'])
  expect((await PDFDocument.load(files['02 Budget.pdf'])).getPageCount()).toBe(2)
})

test('signale un PDF sans signets', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Un fichier par signet').check()
  await page.getByLabel('Fichier PDF').setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: await makePdf(3) })
  await expect(page.getByText(/n’a pas de signets/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Télécharger le ZIP/ })).toBeDisabled()
})
