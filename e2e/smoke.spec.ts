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
