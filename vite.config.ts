import pkg from './package.json';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig({
  define: {__APP_VERSION__: JSON.stringify(pkg.version)},
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png', 'vite.svg'],
      manifest: {
        name: '寶寶成長紀錄助手',
        short_name: '育兒助手',
        description: '全方位的寶寶成長與營養追蹤工具',
        theme_color: '#4F46E5',
        background_color: '#F8FAFC',
        display: 'standalone',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
      workbox: {
        globIgnores: ['ai-office/**'],
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        // 不要把其他 GitHub Pages 專案的路徑導回本 App 的 index.html
        // (本 PWA scope 為 /，Service Worker 會攔截整個網域的 navigation)
        navigateFallbackDenylist: [
          /^\/ai-office(?:\/|\?|$)/,
          /^\/RealSenseD430i_TEST\//,
          /^\/SICK-GLS611lector-monitor(?:\/|\?|$)/,
        ],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // <== 365 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
});
