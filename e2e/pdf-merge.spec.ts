import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { PDFDict, PDFDocument, PDFName, type PDFRawStream } from 'pdf-lib'

/** PDF dont les pages ont pour largeur `base`, `base + 1`… pour les reconnaître dans le résultat. */
async function makePdf(pages: number, base: number) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([base + i, 200])
  return Buffer.from(await doc.save())
}

async function pagesOf(data: Uint8Array) {
  const doc = await PDFDocument.load(data)
  return doc.getPages().map((p) => `${p.getWidth()}@${p.getRotation().angle}`)
}

test('fusionne deux PDF, réorganise, fait pivoter et supprime des pages', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  await page.getByLabel('Fichiers PDF').setInputFiles([
    { name: 'Contrat.pdf', mimeType: 'application/pdf', buffer: await makePdf(3, 300) },
    { name: 'Annexe.pdf', mimeType: 'application/pdf', buffer: await makePdf(2, 400) },
  ])

  const files = page.getByRole('list', { name: 'Fichiers ajoutés' })
  await expect(files.getByText('3 pages')).toBeVisible()
  await expect(files.getByText('2 pages')).toBeVisible()
  const pages = page.getByRole('list', { name: 'Pages' }).getByRole('listitem')
  await expect(pages).toHaveCount(5)
  // Les miniatures sont rendues par pdf.js.
  await expect(pages.first().locator('img')).toBeVisible()

  // La première page de l'annexe passe en tête.
  await page.getByRole('button', { name: 'Déplacer avant (Position 4 : Annexe, page 1)' }).click()
  await page.getByRole('button', { name: 'Déplacer avant (Position 3 : Annexe, page 1)' }).click()
  await page.getByRole('button', { name: 'Déplacer avant (Position 2 : Annexe, page 1)' }).click()
  await expect(pages.first()).toHaveAccessibleName('Position 1 : Annexe, page 1')

  await page.getByRole('button', { name: 'Pivoter à droite (Position 2 : Contrat, page 1)' }).click()
  await page.getByRole('button', { name: 'Supprimer (Position 3 : Contrat, page 2)' }).click()
  await expect(page.getByText('4 pages (1 page supprimée).')).toBeVisible()

  await expect(page.getByLabel('Nom du fichier')).toHaveValue('Contrat - fusionné')
  await page.getByLabel('Nom du fichier').fill('Dossier complet')

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le PDF' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename().normalize('NFC')).toBe('Dossier complet.pdf')
  expect(await pagesOf(await readFile(await download.path()))).toEqual(['400@0', '300@90', '302@0', '401@0'])
})

test('glisser-déposer une page et retirer un fichier', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  await page.getByLabel('Fichiers PDF').setInputFiles([
    { name: 'A.pdf', mimeType: 'application/pdf', buffer: await makePdf(3, 300) },
    { name: 'B.pdf', mimeType: 'application/pdf', buffer: await makePdf(1, 400) },
  ])
  const pages = page.getByRole('list', { name: 'Pages' }).getByRole('listitem')
  await expect(pages).toHaveCount(4)

  // On attend les miniatures : un glisser commencé pendant leur arrivée peut être abandonné par le navigateur.
  await expect(page.getByRole('list', { name: 'Pages' }).locator('img')).toHaveCount(4)
  // Un vrai geste, en plusieurs étapes : un saut direct vers la cible rend le glisser-déposer HTML5 instable sous charge.
  await pages.nth(2).hover()
  await page.mouse.down()
  const target = (await pages.nth(0).boundingBox())!
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 3, { steps: 10 })
  await page.mouse.up()
  await expect(pages.first()).toHaveAccessibleName('Position 1 : A, page 3')

  await page.getByRole('button', { name: 'Retirer B.pdf' }).click()
  await expect(pages).toHaveCount(3)
  await expect(page.getByLabel('Nom du fichier')).toHaveValue('A - modifié')
})

test('sélectionne plusieurs pages pour les déplacer, pivoter et supprimer ensemble', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  await page.getByLabel('Fichiers PDF').setInputFiles([
    { name: 'Contrat.pdf', mimeType: 'application/pdf', buffer: await makePdf(3, 300) },
    { name: 'Annexe.pdf', mimeType: 'application/pdf', buffer: await makePdf(2, 400) },
  ])
  const grid = page.getByRole('list', { name: 'Pages' })
  const pages = grid.getByRole('listitem')
  await expect(grid.locator('img')).toHaveCount(5)
  const toolbar = page.getByRole('toolbar', { name: 'Sélection' })

  // Clic, puis Maj+clic : les trois pages du contrat.
  await page.getByLabel('Sélectionner (Position 1 : Contrat, page 1)').check()
  await page.getByLabel('Sélectionner (Position 3 : Contrat, page 3)').click({ modifiers: ['Shift'] })
  await expect(toolbar.getByText('3 pages sélectionnées')).toBeVisible()
  await toolbar.getByRole('button', { name: 'À la fin' }).click()
  await expect(pages.first()).toHaveAccessibleName('Position 1 : Annexe, page 1')
  await toolbar.getByRole('button', { name: 'Pivoter à droite', exact: true }).click()
  await toolbar.getByRole('button', { name: 'Désélectionner' }).click()
  await expect(toolbar.getByRole('button', { name: 'Tout sélectionner' })).toBeVisible()

  // Un clic sur la miniature sélectionne aussi.
  await pages.nth(1).locator('img').click()
  await expect(page.getByLabel('Sélectionner (Position 2 : Annexe, page 2)')).toBeChecked()
  await toolbar.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(page.getByText('4 pages (1 page supprimée).')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(toolbar.getByText('1 page sélectionnée')).toBeHidden()

  // Glisser une page sélectionnée emporte toute la sélection.
  await page.getByLabel('Sélectionner (Position 3 : Contrat, page 1)').check()
  await page.getByLabel('Sélectionner (Position 4 : Contrat, page 2)').check()
  await pages.nth(3).hover()
  await page.mouse.down()
  const target = (await pages.nth(0).boundingBox())!
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 3, { steps: 10 })
  await page.mouse.up()
  await expect(pages.nth(0)).toHaveAccessibleName('Position 1 : Contrat, page 1')
  await expect(pages.nth(1)).toHaveAccessibleName('Position 2 : Contrat, page 2')

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le PDF' }).click()
  expect(await pagesOf(await readFile(await (await downloadPromise).path()))).toEqual(['300@90', '301@90', '400@0', '302@90'])
})

test('refuse un PDF illisible sans bloquer les autres', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  await page.getByLabel('Fichiers PDF').setInputFiles([
    { name: 'casse.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pas un pdf') },
    { name: 'ok.pdf', mimeType: 'application/pdf', buffer: await makePdf(2, 300) },
  ])
  await expect(page.getByRole('list', { name: 'Fichiers ajoutés' }).getByText('Ce fichier ne semble pas être un PDF valide.')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Pages' }).getByRole('listitem')).toHaveCount(2)
})

test('numérote les pages et ajoute un texte et un filigrane', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  await page.getByLabel('Fichiers PDF').setInputFiles({ name: 'Rapport.pdf', mimeType: 'application/pdf', buffer: await makePdf(3, 300) })
  await expect(page.getByRole('list', { name: 'Pages' }).getByRole('listitem')).toHaveCount(3)

  const numbering = page.getByRole('group', { name: 'Numéroter les pages' })
  await numbering.getByLabel('Numéroter les pages').check()
  await numbering.getByRole('button', { name: '{n}/{total}', exact: true }).click()
  await numbering.getByLabel('Pas de numéro sur la première page').check()
  await expect(numbering.getByText('Sur la première page : rien')).toBeVisible()

  const text = page.getByRole('group', { name: 'Ajouter un texte sur chaque page' })
  await text.getByLabel('Ajouter un texte sur chaque page').check()
  await text.getByLabel('Texte', { exact: true }).fill('{page}')
  await expect(text.getByRole('alert')).toContainText('Variable inconnue : {page}')
  await expect(page.getByRole('button', { name: 'Télécharger le PDF' })).toBeDisabled()
  await text.getByLabel('Texte', { exact: true }).fill('Confidentiel')
  await expect(text.getByText('Sur la première page : « Confidentiel »')).toBeVisible()

  await page.getByRole('group', { name: 'Ajouter un filigrane' }).getByLabel('Ajouter un filigrane').check()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le PDF' }).click()
  const data = new Uint8Array(await readFile(await (await downloadPromise).path()))
  expect(await textsOf(data)).toEqual([
    ['COPIE', 'Confidentiel'],
    ['COPIE', '1/2', 'Confidentiel'],
    ['COPIE', '2/2', 'Confidentiel'],
  ])
})

test('écrit des tampons en arabe et en wolof avec une police téléchargée depuis Nomina', async ({ page, baseURL }) => {
  const outside: string[] = []
  const fonts: string[] = []
  page.on('request', (r) => {
    const url = r.url()
    if (!url.startsWith(baseURL!) && !url.startsWith('blob:') && !url.startsWith('data:')) outside.push(url)
    if (url.includes('/polices/')) fonts.push(url.split('/polices/')[1])
  })
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  await page.getByLabel('Fichiers PDF').setInputFiles({ name: 'Rapport.pdf', mimeType: 'application/pdf', buffer: await makePdf(2, 300) })
  await expect(page.getByRole('list', { name: 'Pages' }).getByRole('listitem')).toHaveCount(2)

  const text = page.getByRole('group', { name: 'Ajouter un texte sur chaque page' })
  await text.getByLabel('Ajouter un texte sur chaque page').check()
  await text.getByLabel('Texte', { exact: true }).fill('Ŋaay {n}')
  const watermark = page.getByRole('group', { name: 'Ajouter un filigrane' })
  await watermark.getByLabel('Ajouter un filigrane').check()
  await watermark.getByLabel('Texte du filigrane').fill('نسخة')

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le PDF' }).click()
  const data = new Uint8Array(await readFile(await (await downloadPromise).path()))
  const texts = await textsOf(data)
  expect(texts.map((t) => t.join(' '))).toEqual([expect.stringContaining('Ŋaay 1'), expect.stringContaining('Ŋaay 2')])
  expect(texts[0].join('')).toMatch(/[\u0600-\u06ff]/)
  expect(texts.flat().join('')).not.toContain('?')
  expect(fonts.sort()).toEqual(['arabic-bold.ttf', 'latin-regular.ttf'])
  expect(outside).toEqual([])
})

/** Textes de chaque page, lus avec pdf.js. */
async function textsOf(data: Uint8Array) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await getDocument({ data }).promise
  const pages: string[][] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent()
    pages.push(content.items.flatMap((i) => ('str' in i && i.str.trim() ? [i.str] : [])))
  }
  return pages
}

test('pose une signature sur la dernière page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  await page.getByLabel('Fichiers PDF').setInputFiles([{ name: 'Contrat.pdf', mimeType: 'application/pdf', buffer: await makePdf(3, 300) }])
  await expect(page.getByRole('list', { name: 'Pages' }).getByRole('listitem')).toHaveCount(3)

  const block = page.getByRole('group', { name: 'Ajouter une image' })
  await block.getByLabel('Ajouter une image').check()
  await expect(block.getByRole('alert')).toHaveText(/Choisis une image/)
  await expect(page.getByRole('button', { name: 'Télécharger le PDF' })).toBeDisabled()

  // Une « signature » au fond transparent, dessinée par le navigateur.
  const base64 = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(300, 100)
    const ctx = canvas.getContext('2d')!
    ctx.strokeStyle = '#1f2a5c'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.moveTo(10, 80)
    ctx.bezierCurveTo(80, -20, 120, 140, 290, 20)
    ctx.stroke()
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
    return btoa(String.fromCharCode(...bytes))
  })
  await block.getByLabel('Image', { exact: true }).setInputFiles({ name: 'signature.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') })
  await expect(block.getByText('300 × 100 px')).toBeVisible()
  await expect(block.getByRole('img', { name: 'Aperçu de signature.png' })).toBeVisible()
  await block.getByLabel('Sur').selectOption('La dernière page')
  await block.getByLabel('Largeur (cm)').fill('3')

  // Décocher puis recocher retrouve l'image.
  await block.getByLabel('Ajouter une image').uncheck()
  await block.getByLabel('Ajouter une image').check()
  await expect(block.getByRole('img', { name: 'Aperçu de signature.png' })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le PDF' }).click()
  const doc = await PDFDocument.load(await readFile(await (await downloadPromise).path()))
  const images = doc.getPages().map((p) => (p.node.Resources()?.toString().match(/\/XObject/g) ?? []).length)
  expect(images).toEqual([0, 0, 1])
})

/** Largeur et hauteur d'un JPEG, lues dans son en-tête SOF. */
function jpegSize(data: Uint8Array) {
  const view = Buffer.from(data)
  for (let i = 2; i < view.length; ) {
    const marker = view.readUInt16BE(i)
    if (marker >= 0xffc0 && marker <= 0xffc2) return { width: view.readUInt16BE(i + 7), height: view.readUInt16BE(i + 5) }
    i += 2 + view.readUInt16BE(i + 2)
  }
  throw new Error('pas d’en-tête SOF')
}

test('ajoute une photo comme une page A4, puis exporte les pages en images', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  // Une « photo de reçu » en largeur, faite par le navigateur.
  const base64 = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(600, 400)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#e8e2d0'
    ctx.fillRect(0, 0, 600, 400)
    ctx.fillStyle = '#222'
    ctx.font = '40px sans-serif'
    ctx.fillText('Reçu n° 42', 40, 80)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer())
    return btoa(String.fromCharCode(...bytes))
  })
  await page.getByLabel('Fichiers PDF ou images').setInputFiles([
    { name: 'Contrat.pdf', mimeType: 'application/pdf', buffer: await makePdf(2, 300) },
    { name: 'reçu.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') },
  ])
  const files = page.getByRole('list', { name: 'Fichiers ajoutés' })
  await expect(files.getByRole('listitem').filter({ hasText: 'reçu.jpg' })).toContainText('1 page')
  const pages = page.getByRole('list', { name: 'Pages' }).getByRole('listitem')
  await expect(pages).toHaveCount(3)
  await expect(pages.nth(2).locator('img')).toBeVisible()

  const pdfDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le PDF' }).click()
  const doc = await PDFDocument.load(await readFile(await (await pdfDownload).path()))
  // La photo est en largeur : A4 paysage.
  expect(doc.getPage(2).getSize()).toEqual({ width: 841.89, height: 595.28 })

  await page.getByLabel('Format', { exact: true }).selectOption('JPG')
  await page.getByLabel('Résolution').selectOption('150 dpi (écran, e-mail)')
  const zipDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger les pages en images (ZIP)' }).click()
  const zip = await zipDownload
  expect(zip.suggestedFilename().normalize('NFC')).toBe('Contrat - fusionné - pages.zip')
  const images = unzipSync(new Uint8Array(await readFile(await zip.path())))
  expect(Object.keys(images)).toEqual(['Contrat - fusionné - page 01.jpg', 'Contrat - fusionné - page 02.jpg', 'Contrat - fusionné - page 03.jpg'])
  // 300 × 200 points à 150 dpi : 625 × 417 pixels.
  expect(jpegSize(images['Contrat - fusionné - page 01.jpg'])).toEqual({ width: 625, height: 417 })
  expect(jpegSize(images['Contrat - fusionné - page 03.jpg'])).toEqual({ width: 1754, height: 1241 })
})

test('allège un PDF scanné en réduisant ses images', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Fusionner et organiser' }).click()
  // Un « scan » : une photo de 2400 × 1800, peu compressée, sur une page A4.
  const base64 = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(2400, 1800)
    const ctx = canvas.getContext('2d')!
    for (let x = 0; x < 2400; x += 6) for (let y = 0; y < 1800; y += 6) {
      ctx.fillStyle = `rgb(${(x * 13 + y * 7) % 256}, ${(x * 3 + y * 17) % 256}, ${(x ^ y) % 256})`
      ctx.fillRect(x, y, 6, 6)
    }
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer())
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(s)
  })
  const scan = await PDFDocument.create()
  const image = await scan.embedJpg(Buffer.from(base64, 'base64'))
  scan.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 446 })
  const before = Buffer.from(await scan.save())
  await page.getByLabel('Fichiers PDF ou images').setInputFiles({ name: 'Scan.pdf', mimeType: 'application/pdf', buffer: before })

  await page.getByLabel('Alléger le PDF').check()
  await page.getByLabel('Compression').selectOption('Forte (écran, e-mail)')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le PDF' }).click()
  const after = await readFile(await (await downloadPromise).path())
  await expect(page.getByRole('status').filter({ hasText: '1 image allégée' })).toBeVisible()

  expect(after.length).toBeLessThan(before.length / 2)
  const doc = await PDFDocument.load(after)
  const xobjects = doc.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  const [ref] = xobjects.values()
  const stream = doc.context.lookup(ref) as PDFRawStream
  expect(String(stream.dict.get(PDFName.of('Width')))).toBe('1200')
  expect(String(stream.dict.get(PDFName.of('Height')))).toBe('900')
  // La page n'a pas bougé : l'image est toujours dessinée à la même taille.
  expect(doc.getPage(0).getSize()).toEqual({ width: 595, height: 842 })
})
