import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Two builds share this config:
// Type checking is separate (npm run typecheck) so builds don't need the root's dev-only @types.
//   npm run build         → UI for the Express server (calls /api over HTTP)
//   npm run build:static  → self-contained site for GitHub Pages; the backend modules
//                           in ../ are bundled in and run in the browser (src/static/backend.ts)
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  resolve: {
    alias: {
      // Browser stand-ins for the Node built-ins the backend modules import.
      crypto: here('./src/static/node-crypto.ts'),
      events: here('./node_modules/events/events.js'),
      buffer: here('./node_modules/buffer/index.js'),
      // Backend files live outside this package; resolve their runtime deps from here so the
      // UI builds even when only src/ui is installed (e.g. a host with root directory = src/ui).
      uuid: here('./node_modules/uuid/dist/esm-browser/index.js'),
    },
  },
  define: {
    'process.env': '{}',
  },
  server: {
    port: 5173,
    fs: { allow: ['..', '../..'] },
    proxy: {
      '/api': 'http://localhost:3001',
      '/webhook': 'http://localhost:3001',
    },
  },
});
