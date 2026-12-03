import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { utils, write } from 'xlsx'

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
  expect(download.suggestedFilename()).toBe('fichiers renommés.zip')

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

test.describe('renommage sur place (File System Access API)', () => {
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
