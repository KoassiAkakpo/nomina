import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { png } from './fixtures.ts'

// La construction Tauri dans un vrai moteur, avec une fausse application autour : `window.isTauri`
// et `__TAURI_INTERNALS__.invoke` répondent à la place des commandes Rust. Ça vérifie tout le
// chemin côté interface (worker, fil principal, arguments et en-têtes envoyés à Rust) ; Rust a ses
// propres tests (cargo test). La web app n'a pas ce code : seulement dans la suite Tauri.
test.skip(({ baseURL }) => !baseURL?.includes(':4174'), 'construction Tauri seulement (npm run test:e2e:tauri)')

/** Un WebP de 1 × 1 pixel, comme celui que rendrait libwebp. */
const TINY_WEBP = 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'

type Call = { cmd: string; args: unknown; headers?: Record<string, string> }

async function fakeApp(page: Page, folder: Record<string, string> = {}, update?: string) {
  await page.addInitScript(
    ({ folder, webp, update }) => {
      const calls: Call[] = []
      const text = new TextEncoder()
      Object.assign(window, {
        calls,
        isTauri: true,
        __TAURI_INTERNALS__: {
          async invoke(cmd: string, args: Record<string, unknown> | Uint8Array, options?: { headers?: Record<string, string> }) {
            calls.push({ cmd, args: args instanceof Uint8Array ? { octets: args.byteLength } : args, headers: options?.headers })
            const a = args as Record<string, string>
            switch (cmd) {
              case 'encode_webp':
                return Uint8Array.from(atob(webp), (c) => c.charCodeAt(0)).buffer
              case 'save_file': {
                // La vraie commande ouvre « Enregistrer sous » ; ici, un téléchargement que Playwright attrape.
                const link = document.createElement('a')
                link.href = URL.createObjectURL(new Blob([args as Uint8Array<ArrayBuffer>]))
                link.download = decodeURIComponent(options!.headers!['x-nom'])
                link.click()
                return true
              }
              case 'pick_folder':
                return { id: 0, name: 'Photos' }
              case 'list_dir':
                return a.path === ''
                  ? Object.entries(folder).map(([name, content]) => ({ name, kind: 'file', size: text.encode(content).length, lastModified: 1_700_000_000_000 }))
                  : []
              case 'hash_file':
                return `empreinte de ${folder[a.path]}`
              case 'read_file':
                return text.encode(folder[a.path]).buffer
              case 'plugin:updater|check':
                return update ? { rid: 1, currentVersion: '0.1.0', version: update, rawJson: {} } : null
              default:
                throw `commande inconnue : ${cmd}`
            }
          },
        },
      })
    },
    { folder, webp: TINY_WEBP, update },
  )
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: Call[] }).calls)

test('enregistre en WebP, par Rust quand le moteur ne sait pas l’écrire', async ({ page, browserName }) => {
  await fakeApp(page)
  await page.goto('/')
  await page.getByRole('tab', { name: 'Convertir des images' }).click()
  await page.getByLabel('Images', { exact: true }).setInputFiles([png('photo.png', 50, 40, [10, 120, 200, 255])])
  // Plus de « (pas dans ce navigateur) » : dans l'application, Rust sait faire.
  await page.getByLabel('Format').selectOption('WebP')
  await expect(page.getByText('Ce navigateur ne sait pas enregistrer en WebP')).toHaveCount(0)

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Convertir et enregistrer photo.webp…' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('photo.webp')
  const data = await readFile((await download.path())!)
  expect(data.subarray(8, 12).toString('latin1')).toBe('WEBP')

  const log = await calls(page)
  const encoded = log.filter((c) => c.cmd === 'encode_webp')
  if (browserName === 'webkit') {
    // WebKit ne sait pas : les pixels redimensionnés partent à Rust, la taille et la qualité en en-têtes.
    expect(encoded).toEqual([{ cmd: 'encode_webp', args: { octets: 50 * 40 * 4 }, headers: { 'x-largeur': '50', 'x-hauteur': '40', 'x-qualite': '0.82' } }])
    expect(data.toString('base64')).toBe(TINY_WEBP)
  } else {
    // Chromium sait écrire le WebP : Rust n'est pas sollicité.
    expect(encoded).toEqual([])
  }
  expect(log.filter((c) => c.cmd === 'save_file')).toEqual([{ cmd: 'save_file', args: { octets: data.length }, headers: { 'x-nom': 'photo.webp' } }])
})

test('cherche les doublons d’un dossier avec les empreintes de Rust, sans lire les fichiers', async ({ page }) => {
  await fakeApp(page, { 'a.txt': 'même', 'b.txt': 'autre', 'copie de a.txt': 'même' })
  await page.goto('/')
  await page.getByRole('tab', { name: 'Renommer des fichiers' }).click()
  await page.getByRole('button', { name: 'Choisir un dossier' }).click()
  await page.getByRole('button', { name: 'Chercher les doublons' }).click()
  await page.getByRole('button', { name: 'Chercher parmi 3 fichiers' }).click()
  await expect(page.getByText('1 groupe de fichiers identiques : 1 doublon à écarter (5 octets).')).toBeVisible()

  const log = await calls(page)
  // Les trois font 5 octets : trois empreintes, et aucun contenu n'a traversé l'interface.
  expect(log.filter((c) => c.cmd === 'hash_file').map((c) => (c.args as { path: string }).path).sort()).toEqual(['a.txt', 'b.txt', 'copie de a.txt'])
  expect(log.filter((c) => c.cmd === 'read_file')).toEqual([])
})

test('propose une nouvelle version au lancement, et « Plus tard » la laisse de côté', async ({ page }) => {
  await fakeApp(page, {}, '0.2.0')
  await page.goto('/')
  const banner = page.getByRole('status').filter({ hasText: 'Nomina 0.2.0 est disponible' })
  await expect(banner).toBeVisible()
  await expect(banner.getByRole('button', { name: 'Installer et redémarrer' })).toBeVisible()
  await banner.getByRole('button', { name: 'Plus tard' }).click()
  await expect(banner).toHaveCount(0)
})

test('ne dit rien quand l’application est à jour', async ({ page }) => {
  await fakeApp(page)
  await page.goto('/')
  await expect(page.getByRole('tab', { name: 'Découper un PDF' })).toBeVisible()
  await expect.poll(async () => (await calls(page)).some((c) => c.cmd === 'plugin:updater|check')).toBe(true)
  await expect(page.getByText('est disponible')).toHaveCount(0)
})
