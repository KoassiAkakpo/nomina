import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'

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
  expect(download.suggestedFilename()).toBe('Dossier complet.pdf')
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

  await pages.nth(2).dragTo(pages.nth(0))
  await expect(pages.first()).toHaveAccessibleName('Position 1 : A, page 3')

  await page.getByRole('button', { name: 'Retirer B.pdf' }).click()
  await expect(pages).toHaveCount(3)
  await expect(page.getByLabel('Nom du fichier')).toHaveValue('A - modifié')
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
