/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createReadStream, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const require = createRequire(import.meta.url)

/**
 * Fichiers chargés à la demande, servis par Nomina sous des noms fixes, jamais par un CDN.
 * - `ocr/` : la reconnaissance de texte (tesseract.js) charge son worker, son moteur WASM et le français
 *   par URL, et irait les chercher sur jsDelivr si on ne lui donnait rien. tesseract.js choisit seul
 *   la variante du moteur (SIMD ou non) dans le dossier.
 * - `polices/` : les polices Noto des tampons hors de l'alphabet latin (voir `fontsFor()`).
 */
const NOTO = '@expo-google-fonts'
const LAZY_FILES: Record<string, string> = {
  'ocr/worker.min.js': 'tesseract.js/dist/worker.min.js',
  'ocr/tesseract-core-relaxedsimd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'ocr/tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'ocr/tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'ocr/fra.traineddata.gz': '@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz',
  'polices/latin-regular.ttf': `${NOTO}/noto-sans/400Regular/NotoSans_400Regular.ttf`,
  'polices/latin-bold.ttf': `${NOTO}/noto-sans/700Bold/NotoSans_700Bold.ttf`,
  'polices/arabic-regular.ttf': `${NOTO}/noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf`,
  'polices/arabic-bold.ttf': `${NOTO}/noto-sans-arabic/700Bold/NotoSansArabic_700Bold.ttf`,
  'polices/hebrew-regular.ttf': `${NOTO}/noto-sans-hebrew/400Regular/NotoSansHebrew_400Regular.ttf`,
  'polices/hebrew-bold.ttf': `${NOTO}/noto-sans-hebrew/700Bold/NotoSansHebrew_700Bold.ttf`,
}

const CONTENT_TYPES: Record<string, string> = { gz: 'application/gzip', js: 'text/javascript', ttf: 'font/ttf' }

function lazyAssets(): Plugin {
  return {
    name: 'nomina-lazy-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0].match(/\/((?:ocr|polices)\/[^/]+)$/)?.[1]
        const module = path && LAZY_FILES[path]
        if (!module) return next()
        res.setHeader('Content-Type', CONTENT_TYPES[path.split('.').pop()!])
        createReadStream(require.resolve(module)).pipe(res)
      })
    },
    generateBundle() {
      for (const [fileName, module] of Object.entries(LAZY_FILES)) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(require.resolve(module)) })
      }
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    lazyAssets(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        // .mjs pour le worker de pdf.js, sinon le mode « d'après le texte » ne marche pas hors ligne.
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,webmanifest,woff2}'],
        // Le décodeur HEIC (libheif, ~3 Mo) n'est pas précaché : il est téléchargé au premier fichier
        // HEIC, puis gardé en cache pour le hors ligne.
        // Pareil pour la reconnaissance de texte (~4,5 Mo), téléchargée au premier scan, et pour les
        // polices des tampons hors de l'alphabet latin (50 à 600 ko chacune) et de fontkit qui les lit
        // (~700 ko), au premier tampon qui en a besoin.
        globIgnores: ['**/heic-to-*.js', '**/fontkit.es-*.js', 'ocr/**', 'polices/**'],
        runtimeCaching: [
          {
            urlPattern: /\/ocr\/[^/]+$/,
            handler: 'CacheFirst',
            options: { cacheName: 'nomina-ocr', expiration: { maxEntries: 8 } },
          },
          {
            urlPattern: /(\/assets\/fontkit\.es-[^/]*\.js|\/polices\/[^/]+\.ttf)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'nomina-polices', expiration: { maxEntries: 10 } },
          },
          {
            urlPattern: /\/assets\/heic-to-[^/]*\.js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'nomina-heic', expiration: { maxEntries: 2 } },
          },
        ],
      },
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Nomina',
        short_name: 'Nomina',
        description: 'Découpe, renomme et range tes fichiers, sans qu’ils quittent ton ordinateur.',
        lang: 'fr',
        theme_color: '#0f172a',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  worker: { format: 'es' },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
