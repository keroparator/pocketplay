// Su Savaşı simülasyonu: çizim, DOM ve SDK bilmez. Kazanma kuralı (bölge) `Zone`da, silah `fire`/`stepShots`ta;
// başka mod ya da silah eklenince öbürü değişmesin.
import { angDiff, clamp, clearLine, dist, Match, moveBody, Nav, segHits, separate, steer, type Body, type Roster, type RosterChange, type Side, type Slot, type Vec } from '@pocketplay/arena';
import { newMind, type Mind } from './bots';
import type { ArenaMap } from './map';
import * as T from './tuning';

const RAD = Math.PI / 180;

/** Bir adımın girdisi. x/z yön (uzunluğu 0-1). `aim` verilirse (bot) nişan yardımı yerine o açı. */
export interface Input extends Vec {
  fire: boolean;
  roll: boolean;
  aim?: number;
}

export interface Fighter extends Body {
  slot: Slot;
  side: Side;
  /** Bakış açısı (atan2(z, x)). */
  face: number;
  alive: boolean;
  /** Dönüşe kalan süre (elendiyse). */
  back: number;
  safe: number;
  wet: number;
  dryIn: number;
  tank: number;
  refillIn: number;
  cool: number;
  rolling: number;
  rollCool: number;
  rollDir: Vec;
  refilling: boolean;
  kills: number;
  mind: Mind;
}

export interface Shot extends Vec {
  vx: number;
  vz: number;
  left: number;
  side: Side;
  by: Fighter;
}

export type SimEvent =
  | { type: 'shot' | 'roll' | 'spawn'; f: Fighter }
  | { type: 'hit' | 'kill'; f: Fighter; by: Fighter }
  | { type: 'splash'; x: number; z: number }
  | { type: 'point'; side: Side }
  | { type: 'zone' | 'play' | 'golden' | 'over' };

/** Gezici bölge: tek başına tutan takım puan alır; kişi sayısı hızı değiştirmez. */
export class Zone {
  at: Vec;
  next: Vec | null = null;
  left = T.ZONE_TIME;
  readonly r: number;
  /** Tek başına tutan takım; boşsa ya da iki takım da içindeyse null. */
  owner: Side | null = null;
  contested = false;
  hold: [number, number] = [0, 0];
  private queue: Vec[] = [];

  constructor(
    private map: ArenaMap,
    private rnd: () => number,
  ) {
    this.r = map.zones.r;
    this.at = map.zones.center;
  }

  /** Sıra: orta, bir yan, onun aynası, orta… İki takıma da eşit uzaklık düşer. */
  private pull(): Vec {
    if (!this.queue.length) {
      const pairs = this.map.zones.pairs;
      const p = pairs[Math.floor(this.rnd() * pairs.length)];
      const s = this.rnd() < 0.5 ? 1 : -1;
      this.queue = [{ x: p.x * s, z: p.z }, { x: -p.x * s, z: p.z }, this.map.zones.center];
    }
    return this.queue.shift()!;
  }

  has(p: Vec) {
    return dist(p, this.at) <= this.r;
  }

  /** Yer değiştirdiyse true; `point` puan kazanan takımla çağrılır. */
  step(dt: number, fighters: readonly Fighter[], point: (side: Side) => void): boolean {
    this.left -= dt;
    if (!this.next && this.left <= T.ZONE_WARN) this.next = this.pull();
    const moved = this.left <= 0;
    if (moved) {
      this.at = this.next!;
      this.next = null;
      this.left += T.ZONE_TIME;
    }
    const inside = [false, false];
    for (const f of fighters) if (f.alive && this.has(f)) inside[f.side] = true;
    this.contested = inside[0] && inside[1];
    this.owner = this.contested ? null : inside[0] ? 0 : inside[1] ? 1 : null;
    if (this.owner !== null) {
      const s = this.owner;
      this.hold[s] += dt;
      if (this.hold[s] >= T.POINT_EVERY - 1e-6) {
        this.hold[s] -= T.POINT_EVERY;
        point(s);
      }
    }
    return moved;
  }
}

export class Sim {
  readonly match = new Match({ countdown: T.COUNTDOWN, time: T.MATCH_TIME, target: T.TARGET });
  readonly zone: Zone;
  readonly nav: Nav;
  fighters: Fighter[] = [];
  shots: Shot[] = [];
  /** Bu adımların olayları; çizim/HUD okuyup boşaltır. */
  events: SimEvent[] = [];
  time = 0;

  constructor(
    readonly map: ArenaMap,
    roster: Roster,
    readonly rnd: () => number = Math.random,
  ) {
    this.zone = new Zone(map, rnd);
    this.nav = new Nav(map.walls, map.bounds, T.RADIUS);
    for (const side of [0, 1] as const) {
      const home = map.spawns.filter((s) => s.x < 0 === (side === 0));
      const team = roster.team(side);
      // Az kişi ortadaki noktalardan başlar.
      const order = team.length <= 2 ? [1, 2] : [0, 1, 2, 3];
      team.forEach((slot, i) => this.add(slot, home[order[i % order.length]]));
    }
  }

  private add(slot: Slot, at?: Vec): Fighter {
    const f: Fighter = {
      slot, side: slot.side, x: 0, z: 0, vx: 0, vz: 0, r: T.RADIUS, face: slot.side ? Math.PI : 0,
      alive: true, back: 0, safe: 0, wet: 0, dryIn: 0, tank: T.TANK, refillIn: 0, cool: 0,
      rolling: 0, rollCool: 0, rollDir: { x: 1, z: 0 }, refilling: false, kills: 0, mind: newMind(this.rnd),
    };
    this.fighters.push(f);
    this.place(f, at ?? this.spawnPoint(f));
    return f;
  }

  private place(f: Fighter, p: Vec) {
    f.x = p.x;
    f.z = p.z;
    f.vx = f.vz = f.wet = f.dryIn = f.cool = f.rolling = f.rollCool = 0;
    f.tank = T.TANK;
    f.alive = true;
    f.face = p.x < 0 ? 0 : Math.PI;
    this.events.push({ type: 'spawn', f });
  }

  /** Bölgeden ve rakipten uzak doğma noktası; kendi yarısı biraz yeğlenir, takım arkadaşının üstüne doğulmaz. */
  spawnPoint(f: Pick<Fighter, 'side'>): Vec {
    let best = this.map.spawns[0];
    let bestV = -Infinity;
    for (const p of this.map.spawns) {
      let v = 0.6 * Math.min(dist(p, this.zone.at), 9) + (p.x < 0 === (f.side === 0) ? 3 : 0);
      let enemy = 10;
      for (const o of this.fighters) {
        if (!o.alive || o === f) continue;
        if (o.side !== f.side) enemy = Math.min(enemy, dist(p, o));
        else if (dist(p, o) < 1.2) v -= 5;
      }
      v += enemy;
      if (v > bestV) {
        bestV = v;
        best = p;
      }
    }
    return best;
  }

  /** Kadro değişikliği: yer nesnesi aynıysa karakter de aynı kalır (kopan, dönen, botun yerine geçen). */
  apply(changes: readonly RosterChange[]) {
    for (const c of changes) {
      if (c.type === 'add') this.add(c.slot);
      else if (c.type === 'remove') this.fighters = this.fighters.filter((f) => f.slot !== c.slot);
      // Başkasının yerine geçen onun öldürmelerini almaz.
      else if (c.type === 'take' || c.type === 'bot') this.fighters.find((f) => f.slot === c.slot)!.kills = 0;
    }
  }

  step(dt: number, input: (f: Fighter) => Input) {
    this.time += dt;
    const change = this.match.step(dt);
    if (change) this.events.push({ type: change });
    if (change === 'golden') this.zone.hold = [0, 0];
    const phase = this.match.phase;
    if (phase === 'over') return;
    if (phase === 'countdown') {
      // Sayımda yürünmez ama joystick karakteri döndürür: "hangisi benim?" burada çözülür.
      for (const f of this.fighters) {
        const i = input(f);
        if (i.x || i.z) f.face = Math.atan2(i.z, i.x);
      }
      return;
    }
    for (const f of this.fighters) this.stepFighter(f, dt, input);
    separate(this.fighters.filter((f) => f.alive));
    this.stepShots(dt);
    const moved = this.zone.step(dt, this.fighters, (side) => {
      this.match.add(side);
      this.events.push({ type: 'point', side });
      if (this.match.winner !== null) this.events.push({ type: 'over' });
    });
    if (moved) this.events.push({ type: 'zone' });
  }

  private stepFighter(f: Fighter, dt: number, input: (f: Fighter) => Input) {
    if (!f.alive) {
      f.back -= dt;
      if (f.back > 0) return;
      this.place(f, this.spawnPoint(f));
      f.safe = T.SAFE_TIME;
    }
    const i = input(f);
    f.safe = Math.max(0, f.safe - dt);
    f.cool = Math.max(0, f.cool - dt);
    f.rollCool = Math.max(0, f.rollCool - dt);
    if ((f.dryIn -= dt) <= 0) f.wet = Math.max(0, f.wet - T.DRY_RATE * dt);

    const len = Math.hypot(i.x, i.z);
    if (i.roll && f.rollCool <= 0) {
      f.rolling = T.ROLL_TIME;
      f.rollCool = T.ROLL_COOLDOWN;
      f.rollDir = len > 0.1 ? { x: i.x / len, z: i.z / len } : { x: Math.cos(f.face), z: Math.sin(f.face) };
      f.face = Math.atan2(f.rollDir.z, f.rollDir.x);
      this.events.push({ type: 'roll', f });
    }
    if (f.rolling > 0) {
      f.rolling = Math.max(0, f.rolling - dt);
      f.vx = f.rollDir.x * T.ROLL_SPEED;
      f.vz = f.rollDir.z * T.ROLL_SPEED;
    } else {
      steer(f, i, T.SPEED * (i.fire ? T.FIRE_SLOW : 1), T.ACCEL, dt);
      // Ateş basılıyken bakış kilitli (yan yan yürünür), değilse yürünen yöne döner.
      if (i.aim !== undefined && i.fire) f.face = i.aim;
      else if (!i.fire && len > 0.1) {
        const d = angDiff(f.face, Math.atan2(i.z, i.x));
        f.face += clamp(d, -T.TURN * RAD * dt, T.TURN * RAD * dt);
      }
    }
    moveBody(f, this.map.walls, this.map.bounds, dt);

    f.refilling = f.tank < T.TANK && this.map.taps.some((t) => dist(t, f) < T.TAP_RADIUS);
    if (f.refilling) f.tank = Math.min(T.TANK, f.tank + T.TAP_RATE * dt);
    else if ((f.refillIn -= dt) <= 0) f.tank = Math.min(T.TANK, f.tank + T.REFILL_RATE * dt);
    if (i.fire && f.rolling <= 0 && f.cool <= 0 && f.tank >= 1) this.fire(f, i.aim === undefined);
  }

  /** Bakış konisindeki en yakın görünen rakip. */
  private aimTarget(f: Fighter): Fighter | null {
    let best: Fighter | null = null;
    let bd: number = T.SHOT_RANGE;
    for (const o of this.fighters) {
      if (!o.alive || o.side === f.side) continue;
      const d = dist(f, o);
      if (d >= bd || Math.abs(angDiff(f.face, Math.atan2(o.z - f.z, o.x - f.x))) > T.AIM_CONE * RAD) continue;
      if (!clearLine(f, o, this.map.walls)) continue;
      best = o;
      bd = d;
    }
    return best;
  }

  private fire(f: Fighter, assist: boolean) {
    const target = assist ? this.aimTarget(f) : null;
    if (target) f.face = Math.atan2(target.z - f.z, target.x - f.x);
    f.cool = T.FIRE_EVERY;
    f.tank -= 1;
    f.refillIn = T.REFILL_DELAY;
    f.safe = 0;
    const cx = Math.cos(f.face);
    const cz = Math.sin(f.face);
    this.events.push({ type: 'shot', f });
    // Karakterin merkezinden çıkar: dibindeki engelin içinden geçmesin.
    this.shots.push({ x: f.x, z: f.z, vx: cx * T.SHOT_SPEED, vz: cz * T.SHOT_SPEED, left: T.SHOT_RANGE, side: f.side, by: f });
  }

  private stepShots(dt: number) {
    const b = this.map.bounds;
    this.shots = this.shots.filter((s) => {
      const from = { x: s.x, z: s.z };
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.left -= T.SHOT_SPEED * dt;
      for (const f of this.fighters) {
        if (!f.alive || f.side === s.side || f.rolling > 0 || dist(f, s) > f.r + T.SHOT_RADIUS) continue;
        if (f.safe <= 0) this.hit(f, s.by);
        this.events.push({ type: 'splash', x: s.x, z: s.z });
        return false;
      }
      if (s.left > 0 && Math.abs(s.x) < b.hw && Math.abs(s.z) < b.hd && !this.map.walls.some((w) => segHits(from, s, w, 0.05))) return true;
      this.events.push({ type: 'splash', x: s.x, z: s.z });
      return false;
    });
  }

  hit(f: Fighter, by: Fighter, wet = T.SHOT_WET) {
    f.wet += wet;
    f.dryIn = T.DRY_DELAY;
    f.mind.hurt = true;
    if (f.wet < 100) {
      this.events.push({ type: 'hit', f, by });
      return;
    }
    f.wet = 100;
    f.alive = false;
    f.back = T.RESPAWN;
    f.rolling = 0;
    by.kills++;
    this.events.push({ type: 'kill', f, by });
  }
}
