import { defineConfig } from 'vite';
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

export default defineConfig(({ command }) => ({
  define: {
    __DEV_LAN_ORIGIN__: JSON.stringify(command === 'serve' ? `http://${lanIp()}:5173` : ''),
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: { '/ws': { target: 'http://127.0.0.1:8787', ws: true } },
  },
  build: {
    rollupOptions: {
      input: { index: resolve(__dirname, 'index.html'), play: resolve(__dirname, 'play.html') },
    },
  },
}));
