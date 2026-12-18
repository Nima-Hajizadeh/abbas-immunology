import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const BASE_PATH = '/abbas-immunology/';

export default defineConfig({
  base: BASE_PATH,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: 'auto',
      includeAssets: [
        'icons/pwa-192x192.png',
        'icons/pwa-512x512.png',
        'icons/pwa-maskable-512x512.png',
        'icons/apple-touch-icon.png',
      ],
      manifest: {
        id: BASE_PATH,
        name: 'ایمونولوژی ابولعباس — پایگاه دانش، جزوه و بانک تست',
        short_name: 'ابولعباس',
        description:
          'جزوه کامل دانشگاهی، گراف دانش مولکول‌ها، بانک تست مفهومی و مرور هوشمند FSRS ایمونولوژی ابولعباس ویرایش ۱۱',
        dir: 'rtl',
        lang: 'fa',
        start_url: BASE_PATH,
        scope: BASE_PATH,
        display: 'standalone',
        background_color: '#FAF9F6',
        theme_color: '#FAF9F6',
        icons: [
          {
            src: `${BASE_PATH}icons/pwa-192x192.png`,
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: `${BASE_PATH}icons/pwa-512x512.png`,
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: `${BASE_PATH}icons/pwa-maskable-512x512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Slim App-Shell precache (~150KB gzipped) for rapid SW activation even on slow mobile networks;
        // lazy route chunks, secondary font weights, icons, JSON, WebP & SVGs cache via runtimeCaching.
        globPatterns: [
          'index.html',
          'assets/index-*.{js,css}',
          'assets/vendor-data-*.js',
          'assets/vendor-icons-*.js',
          'assets/ChapterStudyView-*.js',
          'assets/search.worker-*.js',
          'assets/workbox-window*.js',
          'fonts/Vazirmatn-Regular.woff2',
          'fonts/Vazirmatn-Bold.woff2',
          'icons/pwa-192x192.png',
        ],
        globIgnores: ['**/synced-data/pdfs/**', '**/synced-data/assets/book-figures/**'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: `${BASE_PATH}index.html`,
        navigateFallbackDenylist: [/\/pdfs\//i, /\/handwritten(\/|$)/i, /\.pdf(\?.*)?$/i, /\.docx(\?.*)?$/i],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Never intercept or buffer PDF/DOCX downloads or the standalone handwritten notes microsite
            urlPattern: ({ url }) =>
              url.pathname.includes('/pdfs/') ||
              url.pathname.includes('/handwritten/') ||
              url.pathname.toLowerCase().endsWith('.pdf') ||
              url.pathname.toLowerCase().endsWith('.docx'),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.includes('/assets/') &&
              (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')),
            handler: 'CacheFirst',
            options: {
              cacheName: 'abbas-lazy-chunks-v1',
              expiration: {
                maxEntries: 80,
                maxAgeSeconds: 60 * 60 * 24 * 60,
              },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.includes('/synced-data/') && url.pathname.endsWith('.json'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'abbas-synced-json-v1',
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.includes('/synced-data/assets/') &&
              (url.pathname.endsWith('.webp') || url.pathname.endsWith('.svg')),
            handler: 'CacheFirst',
            options: {
              cacheName: 'abbas-media-assets-v1',
              expiration: {
                maxEntries: 500,
                maxAgeSeconds: 60 * 60 * 24 * 60,
              },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.endsWith('.woff2') || url.pathname.includes('/icons/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'abbas-fonts-icons-v1',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    open: false,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-data': ['@tanstack/react-query', '@tanstack/react-virtual', 'dexie', 'dexie-react-hooks'],
          'vendor-srs': ['ts-fsrs'],
          'vendor-icons': ['lucide-react'],
        },
      },
    },
  },
});
