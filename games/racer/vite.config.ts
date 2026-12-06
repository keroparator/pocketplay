import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Oyun ayrı derlenir; platform yalnız adresini bilir.
export default defineConfig({
  base: '/games/racer/',
  build: {
    outDir: resolve(__dirname, '../../apps/platform/public/games/racer'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        screen: resolve(__dirname, 'screen.html'),
        controller: resolve(__dirname, 'controller.html'),
      },
    },
  },
});
