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

export default defineConfig({
  server: { allowedHosts: previewHosts() },
  preview: { allowedHosts: previewHosts() },
  plugins: [
    react(),
    VitePWA({
      // A new version waits until the app is closed, so a match is never reloaded.
      registerType: 'prompt',
      // Default globPatterns only cover js/css/html; sprites (and their atlas JSON, once Unit D2
      // adds one) need to be precached too, or they'd be missing when the installed PWA is offline.
      workbox: { globPatterns: ['**/*.{js,css,html,png,webp,json}'] },
      manifest: {
        name: 'カンキュー道場',
        short_name: 'カンキュー道場',
        description: '相手の行動を見る・判別する・次に活かす格闘ゲーム向けトレーニング',
        lang: 'ja',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#f6efdd',
        theme_color: '#1d1a16',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
