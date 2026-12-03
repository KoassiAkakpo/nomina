/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        // .mjs pour le worker de pdf.js, sinon le mode « d'après le texte » ne marche pas hors ligne.
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,webmanifest,woff2}'],
        // Le décodeur HEIC (libheif, ~3 Mo) n'est pas précaché : il est téléchargé au premier fichier
        // HEIC, puis gardé en cache pour le hors ligne.
        globIgnores: ['**/heic-to-*.js'],
        runtimeCaching: [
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
