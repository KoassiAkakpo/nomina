import { defineConfig, devices } from '@playwright/test'

// La suite e2e sur la version de l'application installée (Tauri) : construite sans service worker,
// servie avec la CSP de src-tauri/tauri.conf.json. Chromium ressemble à WebView2 (Windows), WebKit
// au moteur de macOS et Linux. Toute violation de la CSP fait échouer la suite.
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/csp-violations.ts',
  use: { baseURL: 'http://localhost:4174' },
  webServer: {
    command: 'TAURI_ENV_PLATFORM=test npm run build && TAURI_ENV_PLATFORM=test npx vite preview --port 4174 --strictPort',
    url: 'http://localhost:4174',
    reuseExistingServer: false,
  },
  projects: [
    { name: 'tauri-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'tauri-webkit', use: { ...devices['Desktop Safari'] } },
  ],
})
