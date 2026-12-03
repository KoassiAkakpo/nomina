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
