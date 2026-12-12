import { expect, test } from '@playwright/test'

test("la page d'accueil affiche les outils", async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Nomina')
  await expect(page.getByRole('heading', { level: 1, name: 'Nomina' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Découper un PDF' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Fusionner et organiser' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Renommer des fichiers' })).toBeVisible()
  const footer = page.getByRole('contentinfo')
  await expect(footer).toHaveText('Conçu par Koassi Akakpo avec Claude Code.')
  await expect(footer.getByRole('link', { name: 'Koassi Akakpo' })).toHaveAttribute('href', 'mailto:akakpo.koassi@gmail.com')
})

test('le thème choisi est gardé, et « Comme l’ordinateur » suit le système', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const html = page.locator('html')
  const theme = page.getByRole('group', { name: 'Thème' })
  await expect(theme.getByLabel('Comme l’ordinateur')).toBeChecked()
  await expect(html).not.toHaveClass(/dark/)

  await theme.getByLabel('Sombre').check()
  await expect(html).toHaveClass(/dark/)
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0f1226')

  // Appliqué dès le chargement, avant React : pas d'éclair blanc.
  await page.reload()
  await expect(html).toHaveClass(/dark/)
  await expect(theme.getByLabel('Sombre')).toBeChecked()

  await theme.getByLabel('Clair').check()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).not.toHaveClass(/dark/)

  await theme.getByLabel('Comme l’ordinateur').check()
  await expect(html).toHaveClass(/dark/)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html).not.toHaveClass(/dark/)
})

test('le lien GitHub mène au dépôt, et l’aide explique chaque outil', async ({ page, baseURL }) => {
  await page.goto('/')
  const github = page.getByRole('link', { name: 'Code source sur GitHub' })
  await expect(github).toHaveAttribute('href', 'https://github.com/KoassiAkakpo/nomina')
  await expect(github).toHaveAttribute('target', '_blank')
  // L'application pour ordinateur : proposée sur le site, pas dans l'application elle-même (suite Tauri).
  const inApp = baseURL?.includes(':4174')
  const download = page.getByRole('link', { name: 'Télécharger l’application pour ordinateur' })
  if (inApp) await expect(download).toHaveCount(0)
  else await expect(download).toHaveAttribute('href', 'https://github.com/KoassiAkakpo/nomina/releases/latest')

  await page.getByRole('button', { name: 'Aide' }).click()
  const help = page.getByRole('dialog', { name: 'Comment ça marche' })
  await expect(help).toBeVisible()
  for (const tool of ['Découper un PDF', 'Fusionner et organiser', 'Renommer des fichiers', 'Convertir des images']) {
    await expect(help.getByRole('heading', { name: tool })).toBeVisible()
  }
  await expect(help.getByRole('link', { name: 'Télécharger l’application' })).toHaveCount(inApp ? 0 : 1)
  await page.keyboard.press('Escape')
  await expect(help).toBeHidden()
  await expect(page.getByRole('button', { name: 'Aide' })).toBeFocused()
})
