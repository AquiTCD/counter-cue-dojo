import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // A new version waits until the app is closed, so a match is never reloaded.
      registerType: 'prompt',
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
