import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { read, utils, write } from 'xlsx'

declare global {
  interface Window {
    showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>
    /** Fichiers du dossier simulé, si un test veut autre chose que le contenu par défaut. */
    opfsSeed?: [string, string][]
  }
}

const file = (name: string, content: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) })

function xlsx(rows: unknown[][]) {
  const wb = utils.book_new()
  utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), 'Photos')
  return {
    name: 'photos.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(write(wb, { type: 'buffer', bookType: 'xlsx' })),
  }
}

/**
 * Un JPEG réduit à ses métadonnées : bloc EXIF (marque, modèle, date de prise de vue « AAAA:MM:JJ HH:mm:ss »).
 * Pas d'image dedans, mais c'est tout ce que lit l'outil.
 */
function jpegWithExif(name: string, { make, model, date }: { make: string; model: string; date: string }) {
  const ascii = (s: string) => Buffer.from(s + '\0', 'latin1')
  const values = [ascii(make), ascii(model), ascii(date)]
  const dataStart = 8 + (2 + 3 * 12 + 4) + (2 + 12 + 4)
  const offsets = values.reduce<number[]>((acc, _, i) => [...acc, i === 0 ? dataStart : acc[i - 1] + values[i - 1].length], [])
  const tiff = Buffer.alloc(dataStart + values.reduce((n, v) => n + v.length, 0))
  tiff.write('II', 0, 'latin1')
  tiff.writeUInt16LE(42, 2)
  tiff.writeUInt32LE(8, 4)
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    tiff.writeUInt16LE(tag, at)
    tiff.writeUInt16LE(type, at + 2)
    tiff.writeUInt32LE(count, at + 4)
    tiff.writeUInt32LE(value, at + 8)
  }
  // IFD0 : Make, Model, pointeur vers le bloc EXIF.
  tiff.writeUInt16LE(3, 8)
  entry(10, 0x010f, 2, values[0].length, offsets[0])
  entry(22, 0x0110, 2, values[1].length, offsets[1])
  entry(34, 0x8769, 4, 1, 50)
  // Bloc EXIF : DateTimeOriginal.
  tiff.writeUInt16LE(1, 50)
  entry(52, 0x9003, 2, values[2].length, offsets[2])
  values.forEach((v, i) => v.copy(tiff, offsets[i]))

  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  const length = Buffer.alloc(2)
  length.writeUInt16BE(app1.length + 2)
  const buffer = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), length, app1, Buffer.from([0xff, 0xd9])])
  return { name, mimeType: 'image/jpeg', buffer }
}

async function openTool(page: Page) {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Renommer des fichiers' }).click()
}

test('importe des fichiers et télécharge une copie renommée en ZIP', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('IMG_8961.JPG', 'c'), file('IMG_8921.jpg', 'b'), file('IMG_10.jpg', 'a')])
  await expect(page.getByText('3 fichiers importés')).toBeVisible()

  // Modèle par défaut, tri par nom en tenant compte des nombres : IMG_10 passe avant IMG_8921.
  await expect(page.getByRole('row', { name: /IMG_10\.jpg.*Photo 001\.jpg/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /IMG_8961\.JPG.*Photo 003\.JPG/ })).toBeVisible()

  await page.getByLabel('Mettre l’extension en minuscules').check()
  await page.getByLabel('Modèle de nom').fill('Séminaire Gorée {n:01}')
  await page.getByLabel('Premier numéro').fill('5')
  await expect(page.getByRole('row', { name: /IMG_8961\.JPG.*Séminaire Gorée 07\.jpg/ })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le ZIP (3 fichiers)' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename().normalize('NFC')).toBe('fichiers renommés.zip')

  const files = unzipSync(new Uint8Array(await readFile(await download.path())))
  const contents = Object.fromEntries(Object.entries(files).map(([name, data]) => [name, new TextDecoder().decode(data)]))
  expect(contents).toEqual({ 'Séminaire Gorée 05.jpg': 'a', 'Séminaire Gorée 06.jpg': 'b', 'Séminaire Gorée 07.jpg': 'c' })
})

test('les modèles prêts à l’emploi et les erreurs de modèle', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('Réunion du Comité.pdf', 'x')])
  await page.getByRole('button', { name: 'Nettoyer le nom' }).click()
  await expect(page.getByRole('cell', { name: 'reunion-du-comite.pdf' })).toBeVisible()

  await page.getByLabel('Modèle de nom').fill('{auteur}')
  await expect(page.getByText('{auteur} n’existe pas')).toBeVisible()
  await expect(page.getByRole('button', { name: /Télécharger le ZIP/ })).toBeDisabled()
})

test('sans accès aux dossiers (Safari, Firefox), propose le ZIP et explique pourquoi', async ({ page }) => {
  await page.addInitScript(() => delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker)
  await openTool(page)
  await expect(page.getByRole('button', { name: 'Choisir un dossier' })).toHaveCount(0)
  // Dans l'application installée (suite Tauri), le message parle de l'application.
  await expect(page.getByText(/ouvre cette page dans Chrome ou Edge sur ordinateur|arrive bientôt dans l’application/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ajouter des fichiers' })).toBeVisible()
})

test.describe('renommage sur place (File System Access API)', () => {
  // Safari n'a pas cette API (Nomina y propose le ZIP), et le stockage privé qui la simule ici ne
  // marche pas dans le WebKit de Playwright.
  test.skip(({ browserName }) => browserName === 'webkit', 'Chromium seulement')
  // Le sélecteur de dossier natif n'est pas pilotable : on le remplace par le stockage privé du
  // navigateur (OPFS), qui expose la même API de dossiers et de fichiers.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.showDirectoryPicker = async () => {
        const root = await navigator.storage.getDirectory()
        // Une seule fois par test : après un rechargement de la page, on retrouve le dossier tel quel.
        if (sessionStorage.getItem('opfs-pret')) return root
        sessionStorage.setItem('opfs-pret', '1')
        for await (const name of root.keys()) await root.removeEntry(name, { recursive: true })
        const seed = window.opfsSeed ?? [['IMG_2.txt', 'deux'], ['IMG_1.txt', 'un'], ['.DS_Store', 'mac']]
        for (const [name, text] of seed) {
          const writable = await (await root.getFileHandle(name, { create: true })).createWritable()
          await writable.write(text)
          await writable.close()
        }
        await root.getDirectoryHandle('Photo 002.txt', { create: true }) // un sous-dossier qui porte un nom visé
        return root
      }
    })
  })

  const listOpfs = (page: Page) =>
    page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      const out: Record<string, string> = {}
      for await (const [name, entry] of root.entries()) {
        out[name] = entry.kind === 'file' ? await (await (entry as FileSystemFileHandle).getFile()).text() : '(dossier)'
      }
      return out
    })

  const tree = (page: Page) =>
    page.evaluate(async () => {
      const out: string[] = []
      const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
        for await (const [name, entry] of dir.entries()) {
          out.push(prefix + name + (entry.kind === 'directory' ? '/' : ''))
          if (entry.kind === 'directory') await walk(entry as FileSystemDirectoryHandle, `${prefix}${name}/`)
        }
      }
      await walk(await navigator.storage.getDirectory(), '')
      return out.sort()
    })

  test('renomme dans le dossier, évite les noms pris, puis annule', async ({ page }) => {
    await openTool(page)
    await page.getByRole('button', { name: 'Choisir un dossier' }).click()
    await expect(page.getByText(/Dossier .*: 2 fichiers/)).toBeVisible()

    // « Photo 002.txt » est déjà pris par un sous-dossier : le 2e fichier reçoit « (2) ».
    await expect(page.getByRole('row', { name: /IMG_2\.txt.*Photo 002 \(2\)\.txt.*Doublon renommé/ })).toBeVisible()

    await page.getByRole('button', { name: 'Renommer 2 fichiers' }).click()
    await expect(page.getByText('2 fichiers renommés')).toBeVisible()
    expect(await listOpfs(page)).toEqual({
      'Photo 001.txt': 'un',
      'Photo 002 (2).txt': 'deux',
      'Photo 002.txt': '(dossier)',
      '.DS_Store': 'mac',
    })

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Télécharger le journal (CSV)' }).click()
    const csv = await readFile(await (await downloadPromise).path(), 'utf8')
    expect(csv).toBe('﻿Ancien nom;Nouveau nom\r\nIMG_1.txt;Photo 001.txt\r\nIMG_2.txt;Photo 002 (2).txt\r\n')

    await page.getByRole('button', { name: 'Annuler le renommage' }).click()
    await expect(page.getByText('Renommage annulé')).toBeVisible()
    expect(await listOpfs(page)).toEqual({ 'IMG_1.txt': 'un', 'IMG_2.txt': 'deux', 'Photo 002.txt': '(dossier)', '.DS_Store': 'mac' })
  })

  test('range dans des sous-dossiers, puis l’annulation les supprime', async ({ page }) => {
    await openTool(page)
    await page.getByRole('button', { name: 'Choisir un dossier' }).click()
    await expect(page.getByText(/Dossier .*: 2 fichiers/)).toBeVisible()

    await page.getByLabel('Modèle de nom').fill('{nom}')
    await page.getByLabel('Ranger dans des dossiers').check()
    await page.getByLabel('Modèle de dossier').fill('Rangé/{nom|sansespace:-}')
    await expect(page.getByText('2 fichiers à renommer, 3 dossiers à créer.')).toBeVisible()
    await expect(page.getByRole('row', { name: /IMG_1\.txt.*Rangé\/IMG_1\/IMG_1\.txt/ })).toBeVisible()

    await page.getByRole('button', { name: 'Renommer 2 fichiers' }).click()
    await expect(page.getByText('2 fichiers renommés')).toBeVisible()
    expect(await tree(page)).toEqual([
      '.DS_Store',
      'Photo 002.txt/',
      'Rangé/',
      'Rangé/IMG_1/',
      'Rangé/IMG_1/IMG_1.txt',
      'Rangé/IMG_2/',
      'Rangé/IMG_2/IMG_2.txt',
    ])

    await page.getByRole('button', { name: 'Annuler le renommage' }).click()
    await expect(page.getByText('Renommage annulé')).toBeVisible()
    expect(await tree(page)).toEqual(['.DS_Store', 'IMG_1.txt', 'IMG_2.txt', 'Photo 002.txt/'])
  })

  test('annule plus tard, à partir du journal CSV réimporté', async ({ page }) => {
    await openTool(page)
    await page.getByRole('button', { name: 'Choisir un dossier' }).click()
    await page.getByLabel('Ranger dans des dossiers').check()
    await page.getByLabel('Modèle de dossier').fill('Rangé')
    await page.getByRole('button', { name: 'Renommer 2 fichiers' }).click()
    await expect(page.getByText('2 fichiers renommés')).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Télécharger le journal (CSV)' }).click()
    const csv = await readFile(await (await downloadPromise).path(), 'utf8')
    expect(csv).toContain('IMG_1.txt;Rangé/Photo 001.txt')

    // Plus tard : la page a été fermée, on rouvre le dossier et on réimporte le journal (avec une ligne en trop).
    await page.reload()
    await page.getByRole('tab', { name: 'Renommer des fichiers' }).click()
    await page.getByRole('button', { name: 'Choisir un dossier' }).click()
    await expect(page.getByText(/Dossier .*: 0 fichier/)).toBeVisible()
    await page.getByRole('button', { name: 'Annuler un renommage précédent' }).click()
    await page.getByLabel('Journal du renommage').setInputFiles({
      name: 'journal-renommage.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv + 'IMG_9.txt;Rangé/Photo 009.txt\r\n'),
    })
    await expect(page.getByText('2 fichiers à remettre à leur ancien nom, 1 introuvable.')).toBeVisible()
    await expect(page.getByRole('row', { name: /Rangé\/Photo 001\.txt.*IMG_1\.txt.*À remettre/ })).toBeVisible()

    await page.getByRole('button', { name: 'Remettre 2 fichiers à leur ancien nom' }).click()
    await expect(page.getByText('2 fichiers remis à leur ancien nom')).toBeVisible()
    expect(await tree(page)).toEqual(['.DS_Store', 'IMG_1.txt', 'IMG_2.txt', 'Photo 002.txt/'])
    // Le dossier a été relu : relancer ne referait rien.
    await expect(page.getByText('0 fichier à remettre à son ancien nom, 2 déjà remis, 1 introuvable.')).toBeVisible()
  })

  test('met les doublons de côté dans un dossier, puis annule', async ({ page }) => {
    await page.addInitScript(() => {
      window.opfsSeed = [['a.txt', 'même'], ['b.txt', 'autre'], ['copie de a.txt', 'même'], ['IMG_1.txt', 'un']]
    })
    await openTool(page)
    await page.getByRole('button', { name: 'Choisir un dossier' }).click()
    await page.getByRole('button', { name: 'Chercher les doublons' }).click()
    await page.getByRole('button', { name: 'Chercher parmi 4 fichiers' }).click()
    await expect(page.getByText('1 groupe de fichiers identiques : 1 doublon à écarter (5 octets).')).toBeVisible()

    await page.getByRole('button', { name: 'Mettre 1 doublon de côté dans « Doublons »' }).click()
    await expect(page.getByText('1 doublon déplacé dans « Doublons »')).toBeVisible()
    expect(await tree(page)).toEqual(['Doublons/', 'Doublons/copie de a.txt', 'IMG_1.txt', 'Photo 002.txt/', 'a.txt', 'b.txt'])

    await page.getByRole('button', { name: 'Annuler', exact: true }).click()
    await expect(page.getByText('Doublons remis à leur place')).toBeVisible()
    expect(await tree(page)).toEqual(['IMG_1.txt', 'Photo 002.txt/', 'a.txt', 'b.txt', 'copie de a.txt'])
  })
})

test('retire les doublons de la liste avant le ZIP', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('a.txt', 'x'), file('b.txt', 'x'), file('c.txt', 'y'), file('d.txt', 'x')])
  await page.getByRole('button', { name: 'Chercher les doublons' }).click()
  await page.getByRole('button', { name: 'Chercher parmi 4 fichiers' }).click()
  await expect(page.getByText('1 groupe de fichiers identiques : 2 doublons à écarter (2 octets).')).toBeVisible()
  await expect(page.getByRole('radio', { name: /a\.txt/ })).toBeChecked()

  await page.getByRole('radio', { name: /d\.txt/ }).check()
  await page.getByRole('button', { name: 'Retirer 2 doublons de la liste' }).click()
  await expect(page.getByText('2 doublons retirés de la liste')).toBeVisible()
  await expect(page.getByText('2 fichiers importés')).toBeVisible()

  await page.getByRole('button', { name: 'Revenir au renommage' }).click()
  await page.getByLabel('Modèle de nom').fill('{nom}')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le ZIP (2 fichiers)' }).click()
  const files = unzipSync(new Uint8Array(await readFile(await (await downloadPromise).path())))
  expect(Object.keys(files).sort()).toEqual(['c.txt', 'd.txt'])
})

test('range les fichiers du ZIP dans des dossiers', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('a.pdf', 'a'), file('b.JPG', 'b'), file('c.jpg', 'c')])
  await page.getByLabel('Modèle de nom').fill('{nom}')
  await page.getByLabel('Ranger dans des dossiers').check()
  await page.getByRole('button', { name: 'Type de fichier' }).click()
  await expect(page.getByLabel('Modèle de dossier')).toHaveValue('{ext|maj}')

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le ZIP (3 fichiers)' }).click()
  const files = unzipSync(new Uint8Array(await readFile(await (await downloadPromise).path())))
  expect(Object.keys(files).sort()).toEqual(['JPG/b.JPG', 'JPG/c.jpg', 'PDF/a.pdf'])
})

test('renomme d’après un fichier Excel', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([
    file('IMG_8921.jpg', 'a'),
    file('IMG_8922.JPG', 'b'),
    file('IMG_8923.jpg', 'c'),
    file('notes.txt', 'd'),
  ])
  await page.getByLabel('D’après un fichier Excel').check()
  await expect(page.getByRole('region', { name: 'Aperçu' })).toHaveCount(0)

  await page.getByLabel('Fichier Excel', { exact: true }).setInputFiles(
    xlsx([
      ['Nom', 'Prénom', 'Photo', 'Nouveau nom'],
      ['Ba', 'Awa', 'IMG_8921', 'Awa Ba'],
      ['Diop', 'Moussa', 'img_8922.jpg', 'Moussa Diop'],
      ['Ndiaye', 'Fatou', 'IMG_8923.jpg', ''],
      ['Sow', 'Aminata', 'IMG_9999.jpg', 'Aminata Sow'],
    ]),
  )
  // La colonne « Photo » est devinée : c'est elle qui retrouve le plus de fichiers.
  await expect(page.getByLabel('Colonne qui contient le nom actuel')).toHaveValue('Photo')
  await expect(page.getByLabel('Modèle de nom')).toHaveValue('{Nouveau nom}')
  await expect(page.getByRole('row', { name: /IMG_8922\.JPG.*Moussa Diop\.JPG/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /IMG_8923\.jpg.*Nouveau nom vide/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /notes\.txt.*Absent de l’Excel/ })).toBeVisible()
  await expect(page.getByText('1 fichier absent de l’Excel : il garde son nom.')).toBeVisible()
  await expect(page.getByText('Une ligne de l’Excel ne correspond à aucun fichier : « IMG_9999.jpg » (ligne 4).')).toBeVisible()

  // Le nom peut aussi se construire avec plusieurs colonnes.
  await page.getByLabel('Modèle de nom').fill('{n:01} {Nom|maj} {Prénom}')
  await expect(page.getByRole('row', { name: /IMG_8923\.jpg.*03 NDIAYE Fatou\.jpg/ })).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le ZIP (4 fichiers)' }).click()
  const files = unzipSync(new Uint8Array(await readFile(await (await downloadPromise).path())))
  expect(Object.keys(files).sort()).toEqual(['01 BA Awa.jpg', '02 DIOP Moussa.JPG', '03 NDIAYE Fatou.jpg', 'notes.txt'])
})

test('bloque quand un fichier figure sur plusieurs lignes de l’Excel', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('a.jpg', 'a')])
  await page.getByLabel('D’après un fichier Excel').check()
  await page.getByLabel('Fichier Excel', { exact: true }).setInputFiles(
    xlsx([
      ['Ancien', 'Nouveau'],
      ['a.jpg', 'Un'],
      ['A', 'Deux'],
    ]),
  )
  await expect(page.getByText('« a.jpg » : lignes 1, 2')).toBeVisible()
  await expect(page.getByRole('button', { name: /Télécharger le ZIP/ })).toBeDisabled()
})

test('enregistre un modèle et le retrouve après un rechargement', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('IMG_1.jpg', 'a')])
  const template = page.getByLabel('Modèle de nom')
  await template.fill('Gorée Institute {n:001}')
  await page.getByRole('button', { name: 'Enregistrer ce modèle' }).click()
  await expect(page.getByRole('button', { name: 'Modèle enregistré' })).toBeDisabled()

  await page.reload()
  await page.getByRole('tab', { name: 'Renommer des fichiers' }).click()
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('IMG_1.jpg', 'a')])
  await expect(template).toHaveValue('Photo {n:001}')
  await page.getByRole('button', { name: 'Gorée Institute {n:001}', exact: true }).click()
  await expect(template).toHaveValue('Gorée Institute {n:001}')
  await expect(page.getByRole('cell', { name: 'Gorée Institute 001.jpg' })).toBeVisible()

  // Rangé à part : le modèle de dossier ne le propose pas.
  await page.getByLabel('Ranger dans des dossiers').check()
  await expect(page.getByRole('button', { name: 'Gorée Institute {n:001}', exact: true })).toHaveCount(1)

  await page.getByRole('button', { name: 'Oublier le modèle « Gorée Institute {n:001} »' }).click()
  await expect(page.getByRole('button', { name: 'Gorée Institute {n:001}', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Enregistrer ce modèle' }).first()).toBeEnabled()
})

test('télécharge le récapitulatif Excel du renommage', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('IMG_2.jpg', 'b'), file('IMG_1.jpg', 'a')])
  await expect(page.getByRole('cell', { name: 'Photo 002.jpg' })).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Récapitulatif (Excel)' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename().normalize('NFC')).toBe('récapitulatif du renommage.xlsx')
  const book = read(await readFile(await download.path()))
  expect(utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 })).toEqual([
    ['N°', 'Nom actuel', 'Nouveau nom', 'Dossier', 'Remarques'],
    [1, 'IMG_1.jpg', 'Photo 001.jpg', '', ''],
    [2, 'IMG_2.jpg', 'Photo 002.jpg', '', ''],
  ])
})

test('exporte les modèles dans un fichier et les réimporte', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('IMG_1.jpg', 'a')])
  await page.getByLabel('Modèle de nom').fill('Gorée Institute {n:001}')
  await page.getByRole('button', { name: 'Enregistrer ce modèle' }).click()
  await page.getByLabel('Ranger dans des dossiers').check()
  await page.getByLabel('Modèle de dossier').fill('{date:AAAA}')
  await page.getByRole('button', { name: 'Enregistrer ce modèle' }).click()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exporter mes modèles' }).first().click()
  const exported = await download
  expect(exported.suggestedFilename()).toMatch(/^nomina-modeles-\d{4}-\d{2}-\d{2}\.json$/)
  const content = await readFile((await exported.path())!, 'utf8')
  expect(JSON.parse(content).modeles).toEqual({ renommage: ['Gorée Institute {n:001}'], 'dossiers-renommage': ['{date:AAAA}'] })
  await expect(page.getByRole('status').filter({ hasText: '2 modèles exportés' })).toBeVisible()

  // Un collègue sans aucun modèle importe le fichier.
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('tab', { name: 'Renommer des fichiers' }).click()
  await page.getByLabel('Ajouter des fichiers').setInputFiles([file('IMG_1.jpg', 'a')])
  await expect(page.getByRole('button', { name: 'Gorée Institute {n:001}', exact: true })).toHaveCount(0)
  await page.getByLabel('Importer des modèles').first().setInputFiles({ name: 'modeles.json', mimeType: 'application/json', buffer: Buffer.from(content) })
  await expect(page.getByRole('status').filter({ hasText: '2 modèles ajoutés.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Gorée Institute {n:001}', exact: true })).toBeVisible()
  await page.getByLabel('Ranger dans des dossiers').check()
  await expect(page.getByRole('button', { name: '{date:AAAA}', exact: true })).toBeVisible()

  // Le même fichier une seconde fois n'ajoute rien, un autre fichier est refusé.
  await page.getByLabel('Importer des modèles').first().setInputFiles({ name: 'modeles.json', mimeType: 'application/json', buffer: Buffer.from(content) })
  await expect(page.getByRole('status').filter({ hasText: 'Aucun nouveau modèle' })).toBeVisible()
  await page.getByLabel('Importer des modèles').first().setInputFiles({ name: 'autre.json', mimeType: 'application/json', buffer: Buffer.from('{"a": 1}') })
  await expect(page.getByRole('status').filter({ hasText: 'n’est pas un export de modèles Nomina' })).toBeVisible()
})

test('nomme et range des photos d’après leur date de prise de vue et leur appareil', async ({ page }) => {
  await openTool(page)
  await page.getByLabel('Ajouter des fichiers').setInputFiles([
    jpegWithExif('IMG_0002.jpg', { make: 'Apple', model: 'iPhone 13', date: '2026:06:14 10:30:00' }),
    jpegWithExif('DSC_0001.JPG', { make: 'NIKON CORPORATION', model: 'NIKON D750', date: '2025:12:31 23:59:00' }),
    file('capture.jpg', 'pas de métadonnées'),
  ])
  await page.getByLabel('Ordre de numérotation').selectOption('Date de prise de vue')
  await page.getByLabel('Modèle de nom').fill('{dateprise:AAAA-MM-JJ} {appareil|sansespace:-} {n:01}')
  await expect(page.getByRole('row', { name: /DSC_0001\.JPG.*2025-12-31 NIKON-D750 01\.JPG/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /IMG_0002\.jpg.*2026-06-14 Apple-iPhone-13 02\.jpg/ })).toBeVisible()
  await expect(page.getByText('1 fichier sans date de prise de vue')).toBeVisible()

  await page.getByLabel('Ranger dans des dossiers').check()
  await page.getByRole('button', { name: 'Prise de vue : année / mois' }).click()
  await page.getByLabel('Modèle de nom').fill('{nom}')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger le ZIP (3 fichiers)' }).click()
  const zipped = unzipSync(new Uint8Array(await readFile(await (await downloadPromise).path())))
  expect(Object.keys(zipped).sort()).toEqual(['2025/12/DSC_0001.JPG', '2026/06/IMG_0002.jpg', 'capture.jpg'])
})
