import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Oyun ayrı derlenir; platform yalnız adresini bilir.
export default defineConfig({
  base: '/games/kahvehane/',
  build: {
    outDir: resolve(__dirname, '../../apps/platform/public/games/kahvehane'),
    emptyOutDir: true,
    rollupOptions: {
      // Kumandayı platform çizer (ortak kumanda); oyun yalnız ana ekran sayfası verir.
      input: { screen: resolve(__dirname, 'screen.html') },
    },
  },
});
