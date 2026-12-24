import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Relative base so the same build works on any web host and inside the Capacitor WebView.
export default defineConfig({
  base: './',
  // Shown in Settings, so it is easy to tell which version a phone is running.
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // registered in main.tsx: checks for updates on every return to the app
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'Filamentory',
        short_name: 'Filamentory',
        description: 'Каталог філаменту для 3D-друку: кольори, залишок, місце зберігання, NFC-мітки.',
        lang: 'uk',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#16181b',
        theme_color: '#16181b',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        globIgnores: ['ocr/**'],
        // OCR engine + model (~7 MB) are cached on first use, then work offline.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/ocr/'),
            handler: 'CacheFirst',
            options: { cacheName: 'ocr', expiration: { maxEntries: 10 } },
          },
        ],
      },
    }),
  ],
})
