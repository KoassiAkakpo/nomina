/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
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

/**
 * `vite preview` de la version Tauri (tests e2e) : applique la même CSP que l'application
 * (src-tauri/tauri.conf.json, plus l'empreinte des scripts en ligne, comme le fait Tauri), et note
 * chaque violation dans test-results/csp-violations.log, que les tests relisent à la fin.
 */
function tauriPreviewCsp(): Plugin {
  const csp = () => {
    const policy: Record<string, string> = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).app.security.csp
    const html = readFileSync('dist-tauri/index.html', 'utf8')
    const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
    const directives = { ...policy, 'script-src': [policy['script-src'], ...hashes].join(' '), 'report-uri': '/csp-report' }
    return Object.entries(directives).map(([k, v]) => `${k} ${v}`).join('; ')
  }
  return {
    name: 'nomina-tauri-preview-csp',
    configurePreviewServer(server) {
      server.middlewares.use('/csp-report', (req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
          mkdirSync('test-results', { recursive: true })
          appendFileSync('test-results/csp-violations.log', body + '\n')
          res.statusCode = 204
          res.end()
        })
      })
      server.middlewares.use((_req, res, next) => {
        if (existsSync('dist-tauri/index.html')) res.setHeader('Content-Security-Policy', csp())
        next()
      })
    },
  }
}

// Construction pour l'application installée (Tauri) : la CLI de Tauri lance `npm run build` avec
// TAURI_ENV_PLATFORM. Tout est déjà dans le programme, donc pas de service worker, et une sortie à part
// (dist-tauri) pour ne jamais mélanger avec la web app publiée par Netlify.
const tauri = Boolean(process.env.TAURI_ENV_PLATFORM)

export default defineConfig({
  // `import.meta.env.TAURI_ENV_PLATFORM` dit au code qu'il tourne dans l'application installée.
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  // Le port attendu par `devUrl` dans src-tauri/tauri.conf.json.
  server: { port: 5173, strictPort: true },
  clearScreen: false,
  build: { outDir: tauri ? 'dist-tauri' : 'dist' },
  plugins: [
    react(),
    tailwindcss(),
    lazyAssets(),
    tauri && tauriPreviewCsp(),
    VitePWA({
      disable: tauri,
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
