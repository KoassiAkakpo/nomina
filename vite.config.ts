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
 * La reconnaissance de texte (tesseract.js) charge son worker, son moteur WASM et le français par URL,
 * et va les chercher sur un CDN si on ne lui donne rien. On les sert nous-mêmes sous `ocr/`, avec des
 * noms fixes : tesseract.js choisit seul la variante du moteur (SIMD ou non) dans le dossier.
 */
const OCR_FILES: Record<string, string> = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'fra.traineddata.gz': '@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz',
}

function ocrAssets(): Plugin {
  return {
    name: 'nomina-ocr-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0].match(/\/ocr\/([^/]+)$/)?.[1]
        const module = name && OCR_FILES[name]
        if (!module) return next()
        res.setHeader('Content-Type', name.endsWith('.gz') ? 'application/gzip' : 'text/javascript')
        createReadStream(require.resolve(module)).pipe(res)
      })
    },
    generateBundle() {
      for (const [name, module] of Object.entries(OCR_FILES)) {
        this.emitFile({ type: 'asset', fileName: `ocr/${name}`, source: readFileSync(require.resolve(module)) })
      }
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ocrAssets(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        // .mjs pour le worker de pdf.js, sinon le mode « d'après le texte » ne marche pas hors ligne.
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,webmanifest,woff2}'],
        // Le décodeur HEIC (libheif, ~3 Mo) n'est pas précaché : il est téléchargé au premier fichier
        // HEIC, puis gardé en cache pour le hors ligne.
        // Pareil pour la reconnaissance de texte (~4,5 Mo), téléchargée au premier scan.
        globIgnores: ['**/heic-to-*.js', 'ocr/**'],
        runtimeCaching: [
          {
            urlPattern: /\/ocr\/[^/]+$/,
            handler: 'CacheFirst',
            options: { cacheName: 'nomina-ocr', expiration: { maxEntries: 8 } },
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
