import { existsSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { configDefaults, defineConfig } from 'vitest/config';

/** The LAN domain stays on the host that runs dev-expose, never in the repository. */
function previewHosts(): string[] {
  const conf = '/etc/dev-expose.conf';
  const domain =
    process.env.DEV_EXPOSE_DOMAIN ??
    (existsSync(conf) ? readFileSync(conf, 'utf8').match(/^DEV_PREVIEW_DOMAIN=["']?([^"'\s]+)/m)?.[1] : undefined);
  return domain ? [`.dev.${domain}`] : [];
}

/** Compact build stamp (`MM/DD HH:MM`, Japan time whatever the build host uses) for the Title screen. */
function makeBuildStamp(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)!.value;
  return `${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
}

export default defineConfig({
  define: { __BUILD_STAMP__: JSON.stringify(makeBuildStamp()) },
  server: { allowedHosts: previewHosts() },
  preview: { allowedHosts: previewHosts() },
  // Agent worktrees under .claude/ hold copies of these same tests.
  test: { exclude: [...configDefaults.exclude, '.claude/**'] },
  plugins: [
    react(),
    VitePWA({
      // The app owns registration via virtual:pwa-register/react (see src/ui/UpdateToast.tsx),
      // so it can prompt and reload on its own terms instead of updating mid-match.
      injectRegister: false,
      registerType: 'prompt',
      // Default globPatterns only cover js/css/html; sprites, sounds and fonts need to be precached
      // too, or they'd be missing when the installed PWA is offline.
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,webp,json,mp3,woff2,ttf}'],
        // Crawlers fetch the link card and the OS fetches the install icons; the app shows neither.
        globIgnores: ['ogp.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'],
      },
      // Would put the manifest's icons back into the precache.
      includeManifestIcons: false,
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
