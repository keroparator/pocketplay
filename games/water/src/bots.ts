// Bot: bölgeye gider, görünce kısa gecikmeyle ve hatalı nişanla ateş eder, ıslanınca siper alır, suyu
// azalınca musluğa gider. Kopan oyuncunun karakterini de bu sürer. Oyuncuyla aynı girdiyi üretir.
import { clearLine, dist, type Vec } from '@pocketplay/arena';
import type { Fighter, Input, Sim } from './sim';
import { BOT, SHOT_RANGE, ZONE_WARN } from './tuning';

export interface Mind {
  /** Sonraki karar anına kalan süre. */
  think: number;
  goal: Vec | null;
  /** Siperde kalınacak süre. */
  cover: number;
  target: Fighter | null;
  /** Hedefi görünce ateşe kadar kalan gecikme. */
  react: number;
  burst: number;
  pause: number;
  aim: number;
  lastCool: number;
  /** Bölge içindeki kendi yeri (açı) ve yan yan yürüme yönü. */
  spot: number;
  strafe: number;
  /** Az önce ıslandı (yuvarlanma kararı bir kez verilir). */
  hurt: boolean;
}

export const newMind = (rnd: () => number): Mind => ({
  think: rnd() * 0.3, goal: null, cover: 0, target: null, react: 0, burst: 3, pause: 0, aim: 0, lastCool: 0,
  spot: rnd() * Math.PI * 2, strafe: 1, hurt: false,
});

const range = (r: readonly [number, number] | readonly number[], rnd: () => number) => r[0] + (r[1] - r[0]) * rnd();
/** Yaklaşık normal dağılım (ortalama 0, sapma 1). */
const gauss = (rnd: () => number) => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;

/** Rakibin göremediği, yakın bir nokta: engellerin rakibe ters yüzü. */
function coverSpot(f: Fighter, from: Fighter, sim: Sim): Vec | null {
  let best: Vec | null = null;
  let bd = 6;
  for (const w of sim.map.walls) {
    const d = dist(from, w) || 1;
    const reach = ('r' in w ? w.r : Math.min(w.hw, w.hd) + 0.15) + f.r + 0.15;
    const p = { x: w.x + ((w.x - from.x) / d) * reach, z: w.z + ((w.z - from.z) / d) * reach };
    const b = sim.map.bounds;
    if (Math.abs(p.x) > b.hw - f.r || Math.abs(p.z) > b.hd - f.r) continue;
    if (dist(f, p) < bd && !clearLine(from, p, sim.map.walls)) {
      bd = dist(f, p);
      best = p;
    }
  }
  return best;
}

function decide(f: Fighter, sim: Sim) {
  const m = f.mind;
  const rnd = sim.rnd;
  m.think = 0.2 + rnd() * 0.2;
  // En yakın görünen rakip; yeni hedefte tepki gecikmesi yeniden başlar.
  let target: Fighter | null = null;
  let td: number = BOT.sight;
  for (const o of sim.fighters) {
    if (!o.alive || o.side === f.side) continue;
    const d = dist(f, o);
    if (d < td && clearLine(f, o, sim.map.walls)) {
      td = d;
      target = o;
    }
  }
  if (target !== m.target) {
    m.target = target;
    m.react = range(BOT.react, rnd);
  }
  if (rnd() < 0.3) m.strafe = -m.strafe;

  if (m.cover > 0) return;
  if (target && f.wet >= BOT.coverWet && rnd() < BOT.coverChance) {
    const c = coverSpot(f, target, sim);
    if (c) {
      m.goal = c;
      m.cover = range(BOT.coverTime, rnd);
      return;
    }
  }
  // Depo bitti: yakın musluk (musluktayken dolana kadar kalır).
  if (f.tank < 2 || (f.refilling && f.tank < 9)) {
    const tap = [...sim.map.taps].sort((a, b) => dist(f, a) - dist(f, b))[0];
    if (dist(f, tap) < 8) {
      m.goal = tap;
      return;
    }
  }
  // Bölge taşınmak üzereyse yenisine; bölgede herkes kendi köşesinde durur.
  const z = sim.zone.next && sim.zone.left < ZONE_WARN * 0.6 ? sim.zone.next : sim.zone.at;
  const k = sim.zone.r * 0.55;
  m.goal = { x: z.x + Math.cos(m.spot) * k, z: z.z + Math.sin(m.spot) * k };
}

export function botInput(f: Fighter, sim: Sim, dt: number): Input {
  const m = f.mind;
  m.think -= dt;
  m.cover = Math.max(0, m.cover - dt);
  if (m.think <= 0) decide(f, sim);
  const out: Input = { x: 0, z: 0, fire: false, roll: false };
  if (sim.match.phase !== 'play') return out;

  if (m.goal) {
    const d = sim.nav.dir(f, m.goal);
    out.x = d.x * BOT.speed;
    out.z = d.z * BOT.speed;
  }
  const t = m.target;
  if (t?.alive) {
    const a = Math.atan2(t.z - f.z, t.x - f.x);
    // Bölgedeyken yerinde durmaz, rakibe yan yan yürür.
    if (!m.cover && m.goal && dist(f, m.goal) < 0.8) {
      out.x = -Math.sin(a) * m.strafe * 0.7;
      out.z = Math.cos(a) * m.strafe * 0.7;
    }
    m.react -= dt;
    m.pause -= dt;
    if (m.react <= 0 && m.pause <= 0 && f.tank >= 1 && dist(f, t) < SHOT_RANGE) {
      // Her atışın hatası ayrı.
      if (f.cool > m.lastCool) {
        m.aim = gauss(sim.rnd) * BOT.aimError * (Math.PI / 180);
        if (--m.burst <= 0) {
          m.burst = Math.round(range(BOT.burst, sim.rnd));
          m.pause = range(BOT.pause, sim.rnd);
        }
      }
      out.fire = m.pause <= 0;
      out.aim = a + m.aim;
    }
  }
  m.lastCool = f.cool;
  if (m.hurt) {
    m.hurt = false;
    out.roll = sim.rnd() < BOT.rollChance;
  }
  return out;
}
