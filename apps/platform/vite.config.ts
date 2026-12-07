import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';

// Geliştirmede QR'ın telefondan açılabilmesi için yerel ağ adresi.
function lanIp(): string {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('172.')) return a.address;
    }
  }
  return 'localhost';
}

// Her derlemenin kimliği. version.json ile karşılaştırılır (bkz. src/version.ts).
const BUILD_ID = Date.now().toString(36);

// Geliştirmede /play → play.html (yayında Worker yapar).
function playRoute(): Plugin {
  return {
    name: 'pp-play-route',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/play' || req.url === '/play/') req.url = '/play.html';
        next();
      });
    },
  };
}

function versionFile(): Plugin {
  return {
    name: 'pp-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [preact(), playRoute(), versionFile()],
  define: {
    __DEV_LAN_ORIGIN__: JSON.stringify(command === 'serve' ? `http://${lanIp()}:5173` : ''),
    __BUILD__: JSON.stringify(command === 'serve' ? 'dev' : BUILD_ID),
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: { '/ws': { target: 'http://127.0.0.1:8787', ws: true }, '/api': { target: 'http://127.0.0.1:8787' } },
  },
  build: {
    rollupOptions: {
      input: { index: resolve(__dirname, 'index.html'), play: resolve(__dirname, 'play.html') },
    },
  },
}));
