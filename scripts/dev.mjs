// Geliştirme: eşleştirme sunucusu (wrangler), oyun derleyicileri (watch) ve platform (vite) birlikte.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

mkdirSync('apps/platform/dist', { recursive: true });

const procs = [
  ['signal', 'npx', ['wrangler', 'dev', '--port', '8787', '--ip', '0.0.0.0'], 'services/signal'],
  ['racer', 'npx', ['vite', 'build', '--watch', '--logLevel', 'warn'], 'games/racer'],
  ['water', 'npx', ['vite', 'build', '--watch', '--logLevel', 'warn'], 'games/water'],
  ['kahvehane', 'npx', ['vite', 'build', '--watch', '--logLevel', 'warn'], 'games/kahvehane'],
  ['web', 'npx', ['vite'], 'apps/platform'],
];

const kids = procs.map(([name, cmd, args, cwd]) => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, FORCE_COLOR: '1' } });
  const pre = `[${name}] `;
  const out = (d) => process.stdout.write(d.toString().split('\n').filter(Boolean).map((l) => pre + l).join('\n') + '\n');
  p.stdout.on('data', out);
  p.stderr.on('data', out);
  p.on('exit', (c) => console.log(`${pre}çıktı (${c})`));
  return p;
});

const ip = Object.values(networkInterfaces()).flat().find((a) => a?.family === 'IPv4' && !a.internal)?.address;
setTimeout(() => console.log(`\nAna ekran: http://localhost:5173  ·  ağdan: http://${ip}:5173\n`), 2500);

const stop = () => { kids.forEach((k) => k.kill('SIGTERM')); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
