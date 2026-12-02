import { expect, test } from '@playwright/test'

test("la page d'accueil affiche les deux outils", async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('tab', { name: 'Découper un PDF' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Renommer des fichiers' })).toBeVisible()
})
