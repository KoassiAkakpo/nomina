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
  expect(download.suggestedFilename().normalize('NFC')).toBe('images converties.zip')
  const files = unzipSync(new Uint8Array(await readFile(await download.path())))
  expect(Object.keys(files).sort()).toEqual(['Affiche.jpg', 'logo.jpg'])
  // Réduite à 1920 px sur le plus grand côté, la petite image n'est pas agrandie.
  expect(jpegSize(files['Affiche.jpg'])).toEqual({ width: 1920, height: 960 })
  expect(jpegSize(files['logo.jpg'])).toEqual({ width: 300, height: 400 })

  await expect(page.getByText(/2 images converties : .* → /)).toBeVisible()
  await expect(page.getByRole('row', { name: /Affiche\.png.*1920×960/ })).toBeVisible()
})

test('une seule image se télécharge directement, et une image abîmée est signalée', async ({ page, browserName }) => {
  await openTool(page)
  await page.getByLabel('Images', { exact: true }).setInputFiles([png('photo.png', 50, 40, [10, 120, 200, 255])])
  // Safari (WebKit) ne sait pas écrire le WebP : l'option est grisée, on passe par le JPG.
  const webp = browserName !== 'webkit'
  if (webp) await page.getByLabel('Format').selectOption('WebP')
  else await expect(page.getByRole('option', { name: 'WebP (pas dans ce navigateur)' })).toBeDisabled()
  const output = webp ? 'photo.webp' : 'photo.jpg'
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: `Convertir et télécharger ${output}` }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename().normalize('NFC')).toBe(output)
  const data = await readFile(await download.path())
  if (webp) expect(data.subarray(8, 12).toString('latin1')).toBe('WEBP')
  else expect(data.readUInt16BE(0)).toBe(0xffd8)

  await page.getByLabel('Images', { exact: true }).setInputFiles([{ name: 'abime.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('pas une image') }])
  const zipPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Convertir et télécharger le ZIP (2 images)' }).click()
  const zipped = unzipSync(new Uint8Array(await readFile(await (await zipPromise).path())))
  expect(Object.keys(zipped)).toEqual([output])
  await expect(page.getByText('Une image n’a pas pu être convertie')).toBeVisible()
  await expect(page.getByRole('row', { name: /abime\.jpg.*Échec : image illisible ou abîmée/ })).toBeVisible()
  // Pas de miniature pour l'image abîmée.
  await expect(page.getByRole('row', { name: /photo\.png/ }).locator('img')).toBeVisible()
  await expect(page.getByRole('row', { name: /abime\.jpg/ }).locator('img')).toHaveCount(0)

  await page.getByRole('button', { name: 'Vider la liste' }).click()
  await expect(page.getByRole('row', { name: /photo\.png/ })).toHaveCount(0)
})

/** Insère un bloc EXIF (marque « Canon », orientation) juste après le début d'un JPEG. */
function withExif(jpeg: Buffer, orientation: number) {
  const tiff = Buffer.alloc(8 + 2 + 2 * 12 + 4)
  tiff.write('II', 0, 'latin1')
  tiff.writeUInt16LE(42, 2)
  tiff.writeUInt32LE(8, 4)
  tiff.writeUInt16LE(2, 8)
  tiff.writeUInt16LE(0x010f, 10) // Make : « Canon » ne tient pas dans 4 octets, on écrit « Cano »
  tiff.writeUInt16LE(2, 12)
  tiff.writeUInt32LE(4, 14)
  tiff.write('Cano', 18, 'latin1')
  tiff.writeUInt16LE(0x0112, 22) // Orientation
  tiff.writeUInt16LE(3, 24)
  tiff.writeUInt32LE(1, 26)
  tiff.writeUInt16LE(orientation, 30)
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from('GPS 14.6937N 17.4441W', 'latin1')])
  const head = Buffer.from([0xff, 0xe1, 0, 0])
  head.writeUInt16BE(payload.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), head, payload, jpeg.subarray(2)])
}

test('efface les métadonnées des photos, même quand l’original est gardé', async ({ page }) => {
  await openTool(page)
  // Une photo bruitée, très compressée : la réencoder en qualité normale la rendrait plus lourde.
  const base64 = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(80, 60)
    const ctx = canvas.getContext('2d')!
    for (let x = 0; x < 80; x += 4) for (let y = 0; y < 60; y += 4) {
      ctx.fillStyle = `rgb(${(x * 37 + y * 11) % 256}, ${(x * 7 + y * 53) % 256}, ${(x * y) % 256})`
      ctx.fillRect(x, y, 4, 4)
    }
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.3 })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    return btoa(String.fromCharCode(...bytes))
  })
  const jpeg = Buffer.from(base64, 'base64')
  await page.getByLabel('Images', { exact: true }).setInputFiles([
    { name: 'droite.jpg', mimeType: 'image/jpeg', buffer: withExif(jpeg, 1) },
    { name: 'couchee.jpg', mimeType: 'image/jpeg', buffer: withExif(jpeg, 6) },
  ])
  await page.getByLabel('Taille').selectOption('Taille d’origine')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Convertir et télécharger le ZIP (2 images)' }).click()
  const files = unzipSync(new Uint8Array(await readFile(await (await downloadPromise).path())))

  // Gardée, mais sans son EXIF : exactement les pixels d'origine (tout ce qui suit le début de
  // l'image, SOS). Le JPEG de départ peut porter ses propres en-têtes selon le navigateur (WebKit).
  await expect(page.getByRole('row', { name: /droite\.jpg.*original gardé/ })).toBeVisible()
  const imageData = (data: Uint8Array) => Buffer.from(data).subarray(Buffer.from(data).indexOf(Buffer.from([0xff, 0xda])))
  expect(imageData(files['droite.jpg']).equals(imageData(jpeg))).toBe(true)
  // À tourner : réencodée, debout, et sans EXIF non plus.
  expect(jpegSize(files['couchee.jpg'])).toEqual({ width: 60, height: 80 })
  for (const data of Object.values(files)) expect(Buffer.from(data).toString('latin1')).not.toMatch(/Exif|Cano|GPS/)
})
