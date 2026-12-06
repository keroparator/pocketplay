// Roket Ralli — ana ekran. Oyunun tüm durumu burada hesaplanır (otoriter host).
import { connectScreen, type GamePlayer } from '@pocketplay/sdk';
import { buildTrack, nearest, project, ROAD_HALF } from './track';

// ------------------------------------------------------------------ ayarlar
const LAPS = 3;
const MAX_SPEED = 560;
const WALL = ROAD_HALF + 12; // pist kenarı: bariyer (arcade, pistten çıkılmaz)
const ACCEL = 420;
const BRAKE = 1200;
const TURN = 2.7;
const CAR_R = 24;
const ROCKET_CD = 5;
const SHIELD_CD = 9;
const SHIELD_TIME = 3;
const STUN_TIME = 1.2;
const ROCKET_SPEED = 1400;
const ROCKET_LIFE = 1.6;
const COUNTDOWN = 3.5;
const FINISH_GRACE = 25;
const RESULTS_TIME = 9;
const STEP = 1 / 60;

const sdk = connectScreen();
const track = buildTrack();
const N = track.n;

interface Input { l: boolean; r: boolean; b: boolean; at: number }
interface Car {
  id: string; name: string; color: string; bot: boolean;
  x: number; y: number; a: number; speed: number;
  idx: number; lap: number; half: boolean;
  finished: number | null; place: number;
  stun: number; shield: number; rocketCd: number; shieldCd: number;
  input: Input;
}
interface Rocket { x: number; y: number; a: number; owner: string; life: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }

type Phase = 'wait' | 'countdown' | 'race' | 'results';

let phase: Phase = 'wait';
let cars: Car[] = [];
let rockets: Rocket[] = [];
let particles: Particle[] = [];
let timer = 0;
let raceTime = 0;
let finishCount = 0;
let firstFinish: number | null = null;
let syncT = 0;
let banner = { text: '', t: 0 };
let lastLapShown = false;

// ------------------------------------------------------------------ kurulum

function startRace(players: GamePlayer[], bots = 0) {
  const list: (GamePlayer & { bot: boolean })[] = players.map((p) => ({ ...p, bot: false }));
  const botColors = ['#adb5bd', '#ced4da', '#868e96', '#dee2e6'];
  for (let i = 0; i < bots; i++) list.push({ id: `bot${i}`, name: `Bot ${i + 1}`, color: botColors[i % 4], bot: true });

  // Başlangıç ızgarası: çizginin arkasında iki sıra.
  const dx = track.xs[1] - track.xs[0];
  const dy = track.ys[1] - track.ys[0];
  const a = Math.atan2(dy, dx);
  const fx = Math.cos(a), fy = Math.sin(a);
  const px = -fy, py = fx;
  cars = list.map((p, i) => {
    const row = Math.floor(i / 2);
    const side = i % 2 ? 1 : -1;
    const back = 70 + row * 80;
    const x = track.xs[0] - fx * back + px * side * 50;
    const y = track.ys[0] - fy * back + py * side * 50;
    return {
      id: p.id, name: p.name, color: p.color, bot: p.bot,
      x, y, a, speed: 0,
      idx: nearest(track, x, y).i, lap: 0, half: true,
      finished: null, place: i + 1,
      stun: 0, shield: 0, rocketCd: 0, shieldCd: 0,
      input: { l: false, r: false, b: false, at: 0 },
    };
  });
  rockets = [];
  particles = [];
  finishCount = 0;
  firstFinish = null;
  lastLapShown = false;
  raceTime = 0;
  timer = COUNTDOWN;
  phase = 'countdown';
  snapCamera();
  syncControllers(true);
}

// ------------------------------------------------------------------ girdi

sdk.onStart((players) => startRace(players));
sdk.onInput((pid, d) => {
  const c = cars.find((c) => c.id === pid);
  if (c && d && typeof d === 'object') c.input = { l: !!d.l, r: !!d.r, b: !!d.b, at: performance.now() };
});
sdk.onMessage((pid, d) => {
  const c = cars.find((c) => c.id === pid);
  if (c && d?.s) useSkill(c, d.s);
});

// Doğrudan açıldığında: klavye + botlar (geliştirme/deneme).
const keys = new Set<string>();
if (sdk.standalone) {
  const bots = Number(new URLSearchParams(location.search).get('bots') ?? 3);
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'KeyK') useSkill(cars.find((c) => c.id === 'k1')!, 'rocket');
    if (e.code === 'KeyL') useSkill(cars.find((c) => c.id === 'k1')!, 'shield');
    if (e.code === 'KeyQ') useSkill(cars.find((c) => c.id === 'k2')!, 'rocket');
    if (e.code === 'KeyE') useSkill(cars.find((c) => c.id === 'k2')!, 'shield');
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  const solo = [{ id: 'k1', name: 'Oklar', color: '#ff5a5f' }];
  if (new URLSearchParams(location.search).has('iki')) solo.push({ id: 'k2', name: 'WASD', color: '#3fa7ff' });
  queueMicrotask(() => startRace(solo, bots));
}

function keyboardInputs() {
  const now = performance.now();
  const k1 = cars.find((c) => c.id === 'k1');
  if (k1) k1.input = { l: keys.has('ArrowLeft'), r: keys.has('ArrowRight'), b: keys.has('ArrowDown'), at: now };
  const k2 = cars.find((c) => c.id === 'k2');
  if (k2) k2.input = { l: keys.has('KeyA'), r: keys.has('KeyD'), b: keys.has('KeyS'), at: now };
}

// ------------------------------------------------------------------ yetenekler

function useSkill(c: Car | undefined, s: string) {
  if (!c || phase !== 'race' || c.finished != null || c.stun > 0) return;
  if (s === 'rocket' && c.rocketCd <= 0) {
    c.rocketCd = ROCKET_CD;
    rockets.push({ x: c.x + Math.cos(c.a) * 34, y: c.y + Math.sin(c.a) * 34, a: c.a, owner: c.id, life: ROCKET_LIFE });
    if (!c.bot) sdk.send(c.id, { cd: 'rocket', t: ROCKET_CD });
  } else if (s === 'shield' && c.shieldCd <= 0) {
    c.shieldCd = SHIELD_CD;
    c.shield = SHIELD_TIME;
    if (!c.bot) sdk.send(c.id, { cd: 'shield', t: SHIELD_CD });
  }
}

function burst(x: number, y: number, color: string, n: number, speed: number) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.7);
    const life = 0.4 + Math.random() * 0.5;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, size: 6 + Math.random() * 10 });
  }
}

// ------------------------------------------------------------------ simülasyon

const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function botThink(c: Car) {
  const t = (c.idx + 14) % N;
  const want = Math.atan2(track.ys[t] - c.y, track.xs[t] - c.x);
  const d = angDiff(c.a, want);
  c.input = { l: d < -0.06, r: d > 0.06, b: Math.abs(d) > 0.9 && c.speed > 300, at: performance.now() };
  if (c.rocketCd <= 0 && Math.random() < 0.02) {
    const ahead = cars.some((o) => o !== c && Math.hypot(o.x - c.x, o.y - c.y) < 650 && Math.abs(angDiff(c.a, Math.atan2(o.y - c.y, o.x - c.x))) < 0.5);
    if (ahead) useSkill(c, 'rocket');
  }
  // Yaklaşan roketi her zaman değil, yaklaşık yarı yarıya fark eder.
  if (c.shieldCd <= 0 && Math.random() < 0.04 && rockets.some((r) => r.owner !== c.id && Math.hypot(r.x - c.x, r.y - c.y) < 220)) useSkill(c, 'shield');
}

function updateCar(c: Car, dt: number) {
  if (c.bot || c.finished != null) {
    if (phase === 'race') botThink(c);
  } else if (performance.now() - c.input.at > 1000) {
    c.input = { l: false, r: false, b: false, at: c.input.at };
  }

  c.shield = Math.max(0, c.shield - dt);
  c.rocketCd = Math.max(0, c.rocketCd - dt);
  c.shieldCd = Math.max(0, c.shieldCd - dt);

  if (phase !== 'race') return;

  if (c.stun > 0) {
    c.stun -= dt;
    c.speed *= Math.exp(-3 * dt);
    c.a += 11 * dt * Math.max(0.2, c.stun / STUN_TIME);
  } else {
    const target = c.finished != null ? 260 : MAX_SPEED;
    if (c.input.b) c.speed = Math.max(0, c.speed - BRAKE * dt);
    else if (c.speed < target) c.speed = Math.min(target, c.speed + ACCEL * dt);
    else c.speed = Math.max(target, c.speed - 700 * dt);
    const steer = (c.input.r ? 1 : 0) - (c.input.l ? 1 : 0);
    const grip = Math.min(1, c.speed / 220);
    c.a += steer * TURN * (c.input.b ? 1.35 : 1) * grip * dt;
  }
  c.x += Math.cos(c.a) * c.speed * dt;
  c.y += Math.sin(c.a) * c.speed * dt;

  // İlerleme ve tur sayımı.
  let n = nearest(track, c.x, c.y, c.idx);
  if (n.d > 450) n = nearest(track, c.x, c.y);
  const prev = c.idx;
  c.idx = n.i;
  wall(c, dt);
  if (c.idx > N * 0.4 && c.idx < N * 0.6) c.half = true;
  if (prev > N * 0.75 && c.idx < N * 0.25 && c.half) {
    c.lap++;
    c.half = false;
    if (c.lap > LAPS && c.finished == null) {
      c.finished = raceTime;
      c.place = ++finishCount;
      firstFinish ??= raceTime;
      burst(c.x, c.y, c.color, 30, 380);
      if (!c.bot) sdk.send(c.id, { fin: c.place });
    } else if (c.lap === LAPS && !c.bot) {
      sdk.send(c.id, { last: 1 });
    }
    if (c.lap === LAPS && !lastLapShown) {
      lastLapShown = true;
      banner = { text: 'SON TUR!', t: 2 };
    }
  } else if (prev < N * 0.25 && c.idx > N * 0.75) {
    c.lap--;
    c.half = true;
  }
}

/** Pist kenarı bariyeri: arabayı içeri iter, burnunu pist yönüne çevirir, biraz yavaşlatır. */
function wall(c: Car, dt: number) {
  const p = project(track, c.x, c.y, c.idx);
  if (p.d <= WALL) return;
  const k = WALL / p.d;
  c.x = p.px + (c.x - p.px) * k;
  c.y = p.py + (c.y - p.py) * k;
  const fwd = Math.abs(angDiff(c.a, p.ta)) < Math.PI / 2 ? p.ta : p.ta + Math.PI;
  c.a += angDiff(c.a, fwd) * Math.min(1, 9 * dt);
  c.speed *= Math.exp(-0.9 * dt);
  if (c.speed > 200 && Math.random() < 0.5) {
    particles.push({ x: c.x, y: c.y, vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.5) * 120, life: 0.3, max: 0.3, color: '#ffe066', size: 4 });
  }
}

function collideCars() {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0 && d < CAR_R * 2) {
        const push = (CAR_R * 2 - d) / 2;
        const nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        a.speed *= 0.97; b.speed *= 0.97;
        wall(a, STEP);
        wall(b, STEP);
      }
    }
  }
}

function updateRockets(dt: number) {
  for (const r of rockets) {
    let target: Car | null = null;
    let best = 1000;
    for (const c of cars) {
      if (c.id === r.owner || c.finished != null) continue;
      const d = Math.hypot(c.x - r.x, c.y - r.y);
      if (d < best && Math.abs(angDiff(r.a, Math.atan2(c.y - r.y, c.x - r.x))) < 0.9) {
        best = d;
        target = c;
      }
    }
    if (target) {
      const d = angDiff(r.a, Math.atan2(target.y - r.y, target.x - r.x));
      r.a += Math.max(-2.4 * dt, Math.min(2.4 * dt, d));
    }
    r.x += Math.cos(r.a) * ROCKET_SPEED * dt;
    r.y += Math.sin(r.a) * ROCKET_SPEED * dt;
    r.life -= dt;
    if (Math.random() < 0.8) {
      particles.push({ x: r.x - Math.cos(r.a) * 14, y: r.y - Math.sin(r.a) * 14, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, life: 0.35, max: 0.35, color: '#ffd8a8', size: 7 });
    }
    for (const c of cars) {
      if (c.id === r.owner || r.life <= 0) continue;
      if (Math.hypot(c.x - r.x, c.y - r.y) < CAR_R + 10) {
        r.life = 0;
        if (c.shield > 0) {
          c.shield = 0;
          burst(r.x, r.y, '#66d9ff', 22, 300);
        } else {
          c.stun = STUN_TIME;
          c.speed *= 0.35;
          burst(r.x, r.y, '#ff922b', 34, 420);
          if (!c.bot) sdk.send(c.id, { hit: 1 });
        }
      }
    }
    if (r.life <= 0 && r.life > -1) burst(r.x, r.y, '#ffa94d', 8, 160);
  }
  rockets = rockets.filter((r) => r.life > 0);
}

function rankCars() {
  const sorted = [...cars].sort((a, b) => {
    if (a.finished != null && b.finished != null) return a.finished - b.finished;
    if (a.finished != null) return -1;
    if (b.finished != null) return 1;
    return b.lap * N + b.idx - (a.lap * N + a.idx);
  });
  sorted.forEach((c, i) => (c.place = i + 1));
  return sorted;
}

function step(dt: number) {
  if (sdk.standalone) keyboardInputs();
  if (phase === 'countdown') {
    timer -= dt;
    if (timer <= 0) {
      phase = 'race';
      banner = { text: 'BAŞLA!', t: 1 };
      syncControllers(true);
    }
  } else if (phase === 'race') {
    raceTime += dt;
  }
  for (const c of cars) updateCar(c, dt);
  collideCars();
  updateRockets(dt);
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
    p.life -= dt;
  }
  particles = particles.filter((p) => p.life > 0);
  banner.t -= dt;

  if (phase === 'race') {
    rankCars();
    const humans = cars.filter((c) => !c.bot);
    const allDone = (humans.length ? humans : cars).every((c) => c.finished != null);
    if (allDone || (firstFinish != null && raceTime - firstFinish > FINISH_GRACE)) {
      phase = 'results';
      timer = RESULTS_TIME;
      syncControllers(true);
    }
  } else if (phase === 'results') {
    timer -= dt;
    if (timer <= 0) {
      if (sdk.standalone) startRace(cars.filter((c) => !c.bot), cars.filter((c) => c.bot).length);
      else {
        phase = 'wait';
        sdk.end(rankCars().map((c) => ({ id: c.id, place: c.place, time: c.finished })));
      }
    }
  }

  syncT -= dt;
  if (syncT <= 0) syncControllers();
}

function syncControllers(force = false) {
  syncT = 0.5;
  if (!force && phase === 'wait') return;
  for (const c of cars) {
    if (c.bot) continue;
    sdk.send(c.id, {
      st: { phase, lap: Math.min(Math.max(c.lap, 1), LAPS), laps: LAPS, place: c.place, n: cars.length, fin: c.finished != null, cd: { rocket: c.rocketCd, shield: c.shieldCd } },
    });
  }
}

// ------------------------------------------------------------------ kamera

const cam = { x: 0, y: 0, z: 0.5 };
const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
let W = 0, H = 0, DPR = 1;

function resize() {
  DPR = Math.min(2, devicePixelRatio || 1);
  W = innerWidth;
  H = innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
}
addEventListener('resize', resize);
resize();

function cameraTarget() {
  const b = track.bounds;
  const minZ = Math.min(W / (b.maxX - b.minX + 500), H / (b.maxY - b.minY + 500));
  const maxZ = Math.min(W, H) / 720;
  const focus = cars.filter((c) => c.finished == null);
  const list = focus.length ? focus : cars;
  if (!list.length) return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, z: minZ };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of list) {
    // Hız yönüne biraz önden bak.
    const lx = c.x + Math.cos(c.a) * c.speed * 0.35;
    const ly = c.y + Math.sin(c.a) * c.speed * 0.35;
    x0 = Math.min(x0, c.x, lx); y0 = Math.min(y0, c.y, ly);
    x1 = Math.max(x1, c.x, lx); y1 = Math.max(y1, c.y, ly);
  }
  const pad = 260;
  const z = Math.min(W / (x1 - x0 + pad * 2), H / (y1 - y0 + pad * 2));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: Math.max(minZ, Math.min(maxZ, z)) };
}

function snapCamera() {
  const t = cameraTarget();
  cam.x = t.x; cam.y = t.y; cam.z = t.z;
}

function updateCamera(dt: number) {
  const t = cameraTarget();
  const k = 1 - Math.exp(-3.5 * dt);
  cam.x += (t.x - cam.x) * k;
  cam.y += (t.y - cam.y) * k;
  // Yakınlaştırma logaritmik ve biraz daha yavaş (göz yormasın).
  const kz = 1 - Math.exp(-2.2 * dt);
  cam.z = Math.exp(Math.log(cam.z) + (Math.log(t.z) - Math.log(cam.z)) * kz);
}

const toScreen = (x: number, y: number) => ({ x: (x - cam.x) * cam.z + W / 2, y: (y - cam.y) * cam.z + H / 2 });

// ------------------------------------------------------------------ çizim

function drawWorld() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#3f8f45';
  ctx.fillRect(0, 0, W, H);

  const z = cam.z * DPR;
  ctx.setTransform(z, 0, 0, z, DPR * (W / 2 - cam.x * cam.z), DPR * (H / 2 - cam.y * cam.z));
  const b = track.bounds;

  // Çim şeritleri
  ctx.fillStyle = '#459a4b';
  for (let x = b.minX - 1600; x < b.maxX + 1600; x += 400) ctx.fillRect(x, b.minY - 1600, 200, b.maxY - b.minY + 3200);

  // Ağaç gölgeleri
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (const t of track.trees) {
    ctx.beginPath();
    ctx.arc(t.x + 14, t.y + 14, t.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pist
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#e03131';
  ctx.lineWidth = ROAD_HALF * 2 + 30;
  ctx.stroke(track.path);
  ctx.strokeStyle = '#f8f9fa';
  ctx.lineCap = 'butt';
  ctx.setLineDash([40, 40]);
  ctx.stroke(track.path);
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#4a505c';
  ctx.lineWidth = ROAD_HALF * 2;
  ctx.stroke(track.path);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 6;
  ctx.setLineDash([44, 56]);
  ctx.stroke(track.path);
  ctx.setLineDash([]);

  // Başlangıç çizgisi (dama)
  {
    const a = Math.atan2(track.ys[1] - track.ys[0], track.xs[1] - track.xs[0]);
    ctx.save();
    ctx.translate(track.xs[0], track.ys[0]);
    ctx.rotate(a);
    const cells = 10;
    const s = (ROAD_HALF * 2) / cells;
    for (let i = 0; i < cells; i++) {
      for (let r = 0; r < 2; r++) {
        ctx.fillStyle = (i + r) % 2 ? '#111' : '#fff';
        ctx.fillRect(-s + r * s, -ROAD_HALF + i * s, s, s);
      }
    }
    ctx.restore();
  }

  // Ağaçlar
  for (const t of track.trees) {
    ctx.fillStyle = '#2b6e33';
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#378a3f';
    ctx.beginPath();
    ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Parçacıklar
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * (p.life / p.max)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Roketler
  for (const r of rockets) {
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.a);
    ctx.fillStyle = '#ff6b00';
    ctx.beginPath();
    ctx.ellipse(-14, 0, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f1f3f5';
    ctx.beginPath();
    ctx.roundRect(-10, -6, 24, 12, 6);
    ctx.fill();
    ctx.fillStyle = '#e03131';
    ctx.beginPath();
    ctx.moveTo(14, -6); ctx.lineTo(22, 0); ctx.lineTo(14, 6);
    ctx.fill();
    ctx.restore();
  }

  // Arabalar
  for (const c of cars) drawCar(c);
}

function drawCar(c: Car) {
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.a);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.roundRect(-22, -11, 52, 30, 9);
  ctx.fill();
  ctx.fillStyle = '#111';
  for (const [wx, wy] of [[-20, -18], [10, -18], [-20, 12], [10, 12]]) ctx.fillRect(wx, wy, 13, 6);
  ctx.fillStyle = c.color;
  ctx.beginPath();
  ctx.roundRect(-26, -15, 52, 30, 9);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(-28, -13, 6, 26);
  ctx.fillStyle = 'rgba(10,16,32,0.7)';
  ctx.beginPath();
  ctx.roundRect(2, -11, 12, 22, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(-16, -3, 16, 6);
  ctx.restore();

  if (c.shield > 0) {
    const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 90);
    const fade = Math.min(1, c.shield / 0.6);
    ctx.save();
    ctx.globalAlpha = 0.35 * fade;
    ctx.fillStyle = '#66d9ff';
    ctx.beginPath();
    ctx.arc(c.x, c.y, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = (0.6 + 0.4 * pulse) * fade;
    ctx.strokeStyle = '#c5f6fa';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
  }
}

function drawHud() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const font = (px: number, w = 800) => `${w} ${px}px Outfit, system-ui, sans-serif`;

  // Araba isimleri
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const c of cars) {
    const s = toScreen(c.x, c.y);
    const y = s.y - Math.max(26, 44 * cam.z);
    ctx.font = font(15, 700);
    const w = ctx.measureText(c.name).width + 14;
    ctx.fillStyle = 'rgba(13,15,26,0.7)';
    ctx.beginPath();
    ctx.roundRect(s.x - w / 2, y - 22, w, 22, 11);
    ctx.fill();
    ctx.fillStyle = c.color;
    ctx.fillText(c.name, s.x, y - 3);
    if (c.stun > 0) {
      ctx.font = font(18);
      ctx.fillStyle = '#ffd43b';
      ctx.fillText('✦ ✦', s.x, y - 24);
    }
  }

  // Sıralama paneli
  const ranked = rankCars();
  const rowH = 34;
  const panelW = 250;
  ctx.fillStyle = 'rgba(13,15,26,0.72)';
  ctx.beginPath();
  ctx.roundRect(16, 16, panelW, 18 + ranked.length * rowH, 16);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ranked.forEach((c, i) => {
    const y = 34 + i * rowH + 8;
    ctx.font = font(18);
    ctx.fillStyle = '#9aa0b8';
    ctx.fillText(`${c.place}`, 30, y);
    ctx.fillStyle = c.color;
    ctx.beginPath();
    ctx.arc(62, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = font(17, 600);
    ctx.fillStyle = '#f4f5fb';
    ctx.fillText(c.name.slice(0, 12), 78, y);
    ctx.textAlign = 'right';
    ctx.font = font(14, 600);
    ctx.fillStyle = c.finished != null ? '#3ddc97' : '#9aa0b8';
    ctx.fillText(c.finished != null ? fmt(c.finished) : `Tur ${Math.min(Math.max(c.lap, 1), LAPS)}/${LAPS}`, panelW + 2, y);
    ctx.textAlign = 'left';
  });

  // Geri sayım / afiş
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (phase === 'countdown') {
    const n = Math.ceil(timer - 0.5);
    const txt = n > 0 ? String(n) : 'BAŞLA!';
    ctx.font = font(Math.min(W, H) * 0.22);
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(13,15,26,0.8)';
    ctx.strokeText(txt, W / 2, H / 2);
    ctx.fillStyle = '#fff';
    ctx.fillText(txt, W / 2, H / 2);
  } else if (banner.t > 0) {
    ctx.globalAlpha = Math.min(1, banner.t * 2);
    ctx.font = font(Math.min(W, H) * 0.12);
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(13,15,26,0.8)';
    ctx.strokeText(banner.text, W / 2, H * 0.3);
    ctx.fillStyle = '#ffd43b';
    ctx.fillText(banner.text, W / 2, H * 0.3);
    ctx.globalAlpha = 1;
  }

  if (phase === 'results') drawResults(ranked);
}

function drawResults(ranked: Car[]) {
  const font = (px: number, w = 800) => `${w} ${px}px Outfit, system-ui, sans-serif`;
  ctx.fillStyle = 'rgba(13,15,26,0.7)';
  ctx.fillRect(0, 0, W, H);
  const rowH = 56;
  const h = 150 + ranked.length * rowH;
  const w = Math.min(560, W - 40);
  const x = (W - w) / 2;
  let y = (H - h) / 2;
  ctx.fillStyle = '#151829';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 28);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(40);
  ctx.fillStyle = '#fff';
  ctx.fillText('Sonuçlar', W / 2, y + 50);
  y += 100;
  ranked.forEach((c, i) => {
    const ry = y + i * rowH;
    ctx.textAlign = 'left';
    ctx.font = font(28);
    ctx.fillStyle = i === 0 ? '#ffd43b' : i === 1 ? '#ced4da' : i === 2 ? '#e8590c' : '#9aa0b8';
    ctx.fillText(`${c.place}.`, x + 36, ry);
    ctx.fillStyle = c.color;
    ctx.beginPath();
    ctx.arc(x + 100, ry, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4f5fb';
    ctx.font = font(26, 600);
    ctx.fillText(c.name, x + 124, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9aa0b8';
    ctx.font = font(22, 600);
    ctx.fillText(c.finished != null ? fmt(c.finished) : 'bitiremedi', x + w - 36, ry);
  });
  ctx.textAlign = 'center';
  ctx.font = font(16, 400);
  ctx.fillStyle = '#9aa0b8';
  ctx.fillText(sdk.standalone ? `Yeni yarış ${Math.ceil(timer)} sn` : `Menüye dönülüyor ${Math.ceil(timer)} sn`, W / 2, y + ranked.length * rowH + 4);
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

// ------------------------------------------------------------------ döngü

let last = performance.now();
let acc = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= STEP) {
    if (phase !== 'wait') step(STEP);
    acc -= STEP;
  }
  updateCamera(dt);
  drawWorld();
  drawHud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
