import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// vitest's default include picks up the Playwright specs in e2e/ (they match *.spec.ts), which
// blows up on Playwright's own describe() - so the vitest suite is scoped explicitly.
// `npm test` runs the unit suite; `npm run test:e2e` runs Playwright separately. The server's own
// tests live outside its tsconfig (which only builds src), so they are included here.
export default defineConfig({
  plugins: [react()],
  // Pin the dev-server root to this project folder, and never follow the watcher
  // outside it. Without this, launching vite from a wrong cwd (e.g. an elevated
  // CMD sitting in C:\Windows\System32) makes the file watcher walk the OS tree
  // and spam EBUSY errors on locked registry hives. `ignored` covers the usual
  // suspects even if the root is somehow wider.
  server: {
    fs: { strict: false },
    watch: {
      ignored: [
        '**/node_modules/**',
        '**/dist/**',
        '**/.git/**',
        '**/server/**',
        '**/e2e/**',
        '**/test-results/**',
        'C:/Windows/**',
      ],
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // Split stable libraries from app code: a settings change should not invalidate the
        // cached MUI/React vendor bundles, and the 500 kB single-chunk warning goes away.
        // React must come before the `@mui`/`@emotion` rule and match only real React packages:
        // a loose `includes('react')` above the MUI rule pulled React's runtime into the MUI chunk
        // as well, leaving two React copies and a blank production screen (t is not a function).
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            // Keep the small keyboard/scanner helpers in reusable chunks; PriceCheck stays out of
            // the eager POS shell without changing any chunk-size limits.
            if (id.endsWith('scannerConfig.ts')) return 'keyboard'
            if (id.endsWith('priceCheck.ts')) return 'price-check'
            if (id.endsWith('ReceiptView.tsx')) return 'receipt'
            return undefined
          }
          if (id.includes('xlsx')) return 'xlsx'
          if (id.includes('qrcode')) return 'qrcode'
          if (/(^|[\\/])node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react'
          if (id.includes('react-router')) return 'router'
          if (id.includes('@mui') || id.includes('@emotion')) return 'mui'
          return 'vendor'
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'server/tests/**/*.test.ts'],
  },
})
