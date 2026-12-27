import { existsSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** The LAN domain stays on the host that runs dev-expose, never in the repository. */
function previewHosts(): string[] {
  const conf = '/etc/dev-expose.conf';
  const domain =
    process.env.DEV_EXPOSE_DOMAIN ??
    (existsSync(conf) ? readFileSync(conf, 'utf8').match(/^DEV_PREVIEW_DOMAIN=["']?([^"'\s]+)/m)?.[1] : undefined);
  return domain ? [`.dev.${domain}`] : [];
}

/** Compact local build stamp (`MM/DD HH:MM`) displayed on the Title screen. */
function makeBuildStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(now.getMonth() + 1)}/${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export default defineConfig({
  define: { __BUILD_STAMP__: JSON.stringify(makeBuildStamp()) },
  server: { allowedHosts: previewHosts() },
  preview: { allowedHosts: previewHosts() },
  plugins: [
    react(),
    VitePWA({
      // The app owns registration via virtual:pwa-register/react (see src/ui/UpdateToast.tsx),
      // so it can prompt and reload on its own terms instead of updating mid-match.
      injectRegister: false,
      registerType: 'prompt',
      // Default globPatterns only cover js/css/html; sprites (and their atlas JSON, once Unit D2
      // adds one) need to be precached too, or they'd be missing when the installed PWA is offline.
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,webp,json,mp3}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'google-fonts-stylesheets',
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-webfonts',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      manifest: {
        name: 'COUNTER-CUE',
        short_name: 'COUNTER-CUE',
        description: '相手の行動を見る・判別する・次に活かす格闘ゲーム向けトレーニング',
        lang: 'ja',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#f6efdd',
        theme_color: '#1d1a16',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
