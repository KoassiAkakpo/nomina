import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { PDFDict, PDFDocument, PDFHexString, PDFName, type PDFRef, StandardFonts } from 'pdf-lib'
import { read, utils, write } from 'xlsx'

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
  expect(download.suggestedFilename().normalize('NFC')).toBe('attestations - découpé.zip')

  const files = unzipSync(new Uint8Array(await readFile(await download.path())))
  expect(Object.keys(files).sort()).toEqual(['Attestation BA Awa.pdf', 'Attestation DIOP Moussa.pdf', 'Attestation NDIAYE Fatou.pdf'])
  const second = await PDFDocument.load(files['Attestation DIOP Moussa.pdf'])
  expect(second.getPageCount()).toBe(2)
  expect(second.getPage(0).getWidth()).toBe(202)
})

test('télécharge le récapitulatif Excel de la découpe', async ({ page }) => {
  await upload(page, 6)
  await expect(page.getByText('3 fichiers de 2 pages.')).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Récapitulatif (Excel)' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename().normalize('NFC')).toBe('attestations - récapitulatif.xlsx')
  const book = read(await readFile(await download.path()))
  expect(book.SheetNames).toEqual(['Récapitulatif'])
  expect(utils.sheet_to_json(book.Sheets['Récapitulatif'], { header: 1 })).toEqual([
    ['Ligne', 'Fichier', 'Dossier', 'Pages', 'Nombre de pages', 'Nom', 'Prénom', 'Remarques'],
    [1, 'Ba Awa.pdf', '', '1-2', 2, 'Ba', 'Awa', ''],
    [2, 'Diop Moussa.pdf', '', '3-4', 2, 'Diop', 'Moussa', ''],
    [3, 'Ndiaye Fatou.pdf', '', '5-6', 2, 'Ndiaye', 'Fatou', ''],
  ])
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

/**
 * PDF de scans : chaque texte est dessiné par le navigateur sur un canvas, puis la page ne contient
 * que cette image, sans aucun texte. Une chaîne vide donne une page avec du vrai texte (« Sommaire »).
 */
async function makeScannedPdf(page: Page, scans: string[]) {
  const images = await page.evaluate((lines) => {
    return lines.map((line) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1240
      canvas.height = 1754
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#000'
      ctx.font = '56px serif'
      ctx.fillText(line, 120, 600)
      return canvas.toDataURL('image/png')
    })
  }, scans)
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const [i, dataUrl] of images.entries()) {
    const pdfPage = doc.addPage([595, 842])
    if (!scans[i]) {
      pdfPage.drawText('Sommaire', { x: 50, y: 700, size: 14, font })
      continue
    }
    const png = await doc.embedPng(Buffer.from(dataUrl.split(',')[1], 'base64'))
    pdfPage.drawImage(png, { x: 0, y: 0, width: 595, height: 842 })
  }
  return Buffer.from(await doc.save())
}

test('reconnaît le texte des pages scannées, sans rien envoyer', async ({ page, baseURL }) => {
  test.setTimeout(90_000)
  const outside: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith(baseURL!) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) outside.push(r.url())
  })

  await page.goto('/')
  const pdf = await makeScannedPdf(page, ['', 'Attestation : Moussa DIOP', 'Attestation : Awa BA', 'Attestation : Fatou NDIAYE'])
  await page.getByLabel('Fichier PDF').setInputFiles({ name: 'scans.pdf', mimeType: 'application/pdf', buffer: pdf })
  await page.getByLabel('Fichier Excel').setInputFiles({
    name: 'participants.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: makeXlsx(PARTICIPANTS),
  })
  await page.getByLabel('D’après le texte des pages').check()

  await expect(page.getByText('3 pages sans texte')).toBeVisible()
  await expect(page.getByText('Aucune ligne de l’Excel n’a été trouvée', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Reconnaître le texte (3 pages)' }).click()

  await expect(page.getByText('Texte reconnu sur 3 pages scannées.', { exact: false })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('3 fichiers sur 3 lignes.')).toBeVisible()
  await page.getByLabel('Modèle de nom').fill('{Nom} p{pages}')
  const files = await unzipDownload(page, /Télécharger le ZIP \(3 fichiers\)/)
  expect(Object.keys(files).sort()).toEqual(['Ba p3.pdf', 'Diop p2.pdf', 'Ndiaye p4.pdf'])
  expect(outside).toEqual([])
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
