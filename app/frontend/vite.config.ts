import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSourceLocator } from '@metagptx/vite-plugin-source-locator';
import { splashScreen } from './splash/plugin';
import { atoms } from '@metagptx/web-sdk/plugins';

process.env.VITE_APP_TITLE ??= process.env.OVERVIEW_TITLE ?? 'Сортировка 24 — цифровой портал района';
process.env.VITE_APP_DESCRIPTION ??= process.env.OVERVIEW_DESCRIPTION ?? 'Район Сортировка в Караганде онлайн: доставка еды DÄM ALEM, справочник и телефоны служб, участковые, «Мой дом» для соседей, объявления и приглашения на той.';
process.env.VITE_APP_LOGO_URL ??= process.env.OVERVIEW_LOGO_URL ?? '/icon-192-v4.png';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  define: {
    'import.meta.env.VITE_APP_BUILD_ID': JSON.stringify(process.env.APP_BUILD_ID || process.env.RAILWAY_GIT_COMMIT_SHA || String(Date.now())),
  },
  plugins: [
    viteSourceLocator({
      prefix: 'mgx', // 前缀用于标识源代码位置，不能修改
    }),
    react(),
    splashScreen(),
    atoms(),
    VitePWA({
      disable: mode === 'mobile',
      injectRegister: null,
      registerType: 'prompt',
      includeAssets: [
        'icon-192-v4.png',
        'icon-512-v4.png',
        'icon-maskable-192-v4.png',
        'icon-maskable-512-v4.png',
        'apple-touch-icon-v4.png',
        'splash/winter*.webp',
      ],
      manifest: false,
      workbox: {
        importScripts: ['/push-sw.js'],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: false,
        globPatterns: ['**/*.{js,css,ico,png,svg,woff2}'],
        // Photos load when viewed; installing the app should not download every cover.
        globIgnores: ['gorod/**', 'news-covers/**', 'partners/**', 'food-hero-reference.png', '**/*-v2.png', '**/*-v3.png', '**/*-ny.png', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
          // Staff screens and maps load on demand: residents installing the app should not download them.
          'assets/Admin*', 'assets/admin*', 'assets/Partner*Admin*', 'assets/PartnerAdminShell*', 'assets/CabinetAdmin*',
          'assets/CabinetDriver*', 'assets/CabinetPartner*', 'assets/Dam{Operator,AlemCourier}*', 'assets/TaxiDriverHub*',
          'assets/DriverDocUpload*', 'assets/crm*', 'assets/leaflet*', 'assets/{ParkMap,TaxiLiveMap,Polygon}*', 'assets/PwaDiagnostics*',
          'assets/*-{vietnamese,latin-ext,cyrillic-ext}-*'],
        navigateFallback: undefined,
        // Public pages must reach the server so every navigation receives
        // route-specific metadata and the server-rendered SEO shell.
        navigateFallbackDenylist: [
          /^\/api(?:\/|$)/,
          /^\/gorod\//,
          /^\/(?:news|announcements|real-estate|jobs|food|directory|transport|inspectors|business|partners|masters|salons|support|questions|complaints)(?:\/|$)/,
          /^\/(?:dam-alem|delivery|cabinet|account|partner|admin)(?:\/|$)/,
        ],
        // Account, order and payment APIs are deliberately network-only.
        // Workbox precaches static assets but never stores private API responses.
        runtimeCaching: [],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0', // 监听所有网络接口
    port: parseInt(process.env.VITE_PORT || '3000'),
    proxy: {
      '/api': {
        target: `http://localhost:${process.env.BACKEND_PORT || '8000'}`,
        changeOrigin: true,
        ws: true,
      },
    },
    watch: { usePolling: true, interval: 600 },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          // Vendor chunks — split for optimal caching
          'react-vendor': ['react', 'react-dom'],
          'router-vendor': ['react-router-dom'],
          'ui-vendor': [
            '@radix-ui/react-accordion',
            '@radix-ui/react-alert-dialog',
            '@radix-ui/react-aspect-ratio',
            '@radix-ui/react-avatar',
            '@radix-ui/react-checkbox',
            '@radix-ui/react-collapsible',
            '@radix-ui/react-context-menu',
            '@radix-ui/react-dialog',
            '@radix-ui/react-dropdown-menu',
            '@radix-ui/react-hover-card',
            '@radix-ui/react-label',
            '@radix-ui/react-menubar',
            '@radix-ui/react-navigation-menu',
            '@radix-ui/react-popover',
            '@radix-ui/react-progress',
            '@radix-ui/react-radio-group',
            '@radix-ui/react-scroll-area',
            '@radix-ui/react-select',
            '@radix-ui/react-separator',
            '@radix-ui/react-slider',
            '@radix-ui/react-slot',
            '@radix-ui/react-switch',
            '@radix-ui/react-tabs',
            '@radix-ui/react-toast',
            '@radix-ui/react-toggle',
            '@radix-ui/react-toggle-group',
            '@radix-ui/react-tooltip',
          ],
          'form-vendor': ['react-hook-form', '@hookform/resolvers', 'zod'],
          'utils-vendor': [
            'axios',
            'clsx',
            'tailwind-merge',
            'class-variance-authority',
            'date-fns',
          ],
          'icons-vendor': ['lucide-react'],
          'query-vendor': ['@tanstack/react-query'],
        },
      },
    },
    chunkSizeWarningLimit: 500,
    // Enable CSS code splitting
    cssCodeSplit: true,
    // Minification
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
    },
    // Target modern browsers for smaller output
    target: 'es2020',
  },
}));
