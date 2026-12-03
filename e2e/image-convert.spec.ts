import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { crc32, deflateSync } from 'node:zlib'

/** PNG d'une seule couleur (RGBA), généré ici : pas de fichier binaire dans le dépôt. */
function png(name: string, width: number, height: number, [r, g, b, a]: [number, number, number, number]) {
  const row = Buffer.alloc(1 + width * 4)
  for (let x = 0; x < width; x++) row.set([r, g, b, a], 1 + x * 4)
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length)
    head.write(type, 4, 'latin1')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])))
    return Buffer.concat([head, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr.set([8, 6, 0, 0, 0], 8) // 8 bits, RGBA
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
  return { name, mimeType: 'image/png', buffer }
}

/** Largeur et hauteur d'un JPEG, lues dans son en-tête SOF. */
function jpegSize(data: Uint8Array) {
  const view = Buffer.from(data)
  expect(view.readUInt16BE(0)).toBe(0xffd8)
  for (let i = 2; i < view.length; ) {
    const marker = view.readUInt16BE(i)
    if (marker >= 0xffc0 && marker <= 0xffc2) return { width: view.readUInt16BE(i + 7), height: view.readUInt16BE(i + 5) }
    i += 2 + view.readUInt16BE(i + 2)
  }
  throw new Error('pas d’en-tête SOF')
}

async function openTool(page: Page) {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Convertir des images' }).click()
}

test('convertit et réduit des images, et laisse de côté ce qui n’en est pas', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Images', { exact: true }).setInputFiles([
    png('Affiche.png', 2400, 1200, [200, 30, 30, 255]),
    png('logo.png', 300, 400, [0, 0, 0, 0]),
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') },
  ])
  await expect(page.getByRole('alert')).toContainText('n’est pas un fichier')

  await expect(page.getByRole('row', { name: /Affiche\.png.*Affiche\.jpg/ })).toBeVisible()
  // Une miniature par image, réduite à 96 px sur le plus grand côté, sans déformer.
  const thumb = page.getByRole('row', { name: /Affiche\.png/ }).locator('img')
  await expect(thumb).toBeVisible()
  expect(await thumb.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([96, 48])
  await expect(page.getByRole('row', { name: /logo\.png/ }).locator('img')).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Convertir et télécharger le ZIP (2 images)' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('images converties.zip')
  const files = unzipSync(new Uint8Array(await readFile(await download.path())))
  expect(Object.keys(files).sort()).toEqual(['Affiche.jpg', 'logo.jpg'])
  // Réduite à 1920 px sur le plus grand côté, la petite image n'est pas agrandie.
  expect(jpegSize(files['Affiche.jpg'])).toEqual({ width: 1920, height: 960 })
  expect(jpegSize(files['logo.jpg'])).toEqual({ width: 300, height: 400 })

  await expect(page.getByText(/2 images converties : .* → /)).toBeVisible()
  await expect(page.getByRole('row', { name: /Affiche\.png.*1920×960/ })).toBeVisible()
})

test('une seule image se télécharge directement, et une image abîmée est signalée', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Images', { exact: true }).setInputFiles([png('photo.png', 50, 40, [10, 120, 200, 255])])
  await page.getByLabel('Format').selectOption('WebP')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Convertir et télécharger photo.webp' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('photo.webp')
  const data = await readFile(await download.path())
  expect(data.subarray(8, 12).toString('latin1')).toBe('WEBP')

  await page.getByLabel('Images', { exact: true }).setInputFiles([{ name: 'abime.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('pas une image') }])
  const zipPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Convertir et télécharger le ZIP (2 images)' }).click()
  const zipped = unzipSync(new Uint8Array(await readFile(await (await zipPromise).path())))
  expect(Object.keys(zipped)).toEqual(['photo.webp'])
  await expect(page.getByText('Une image n’a pas pu être convertie')).toBeVisible()
  await expect(page.getByRole('row', { name: /abime\.jpg.*Échec : image illisible ou abîmée/ })).toBeVisible()
  // Pas de miniature pour l'image abîmée.
  await expect(page.getByRole('row', { name: /photo\.png/ }).locator('img')).toBeVisible()
  await expect(page.getByRole('row', { name: /abime\.jpg/ }).locator('img')).toHaveCount(0)

  await page.getByRole('button', { name: 'Vider la liste' }).click()
  await expect(page.getByRole('row', { name: /photo\.png/ })).toHaveCount(0)
})
