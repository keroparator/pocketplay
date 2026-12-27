// 52 kart: tek geometri, tek doku, tek çizim çağrısı. Bir kart (Slot) yalnız duruş bilir; hangi yüzü
// taşıdığı oynanana kadar yazılmaz (eldeki kartın yüzü ana ekrana hiç gelmez).
import * as THREE from 'three';
import { CARD_RADIUS, CARD_RATIO, type Card } from '@pocketplay/cards';
import { Atlas, BACK_CELL, EDGE_CELL, cellOf } from './atlas';
import { blobTexture, ramp } from './toon';
import { clamp01, ease, lerp, type Ease } from './tween';
import { COLORS, LAYOUT as L, LIGHT } from './tuning';

export const DECK = 52;

/** Kartın duruşu. Açılar radyan: `yaw` masada dönme, `tilt` üst kenarın kalkması, `flip` π iken kapalı. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  tilt: number;
  flip: number;
  scale: number;
}
const KEYS = ['x', 'y', 'z', 'yaw', 'tilt', 'flip', 'scale'] as const;
export const pose = (p: Partial<Pose> = {}): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, tilt: 0, flip: 0, scale: 1, ...p });
const copy = (to: Pose, from: Pose) => {
  for (const k of KEYS) to[k] = from[k];
};

export interface Move {
  dur: number;
  arc?: number;
  bend?: number;
  /** Yolda savrulma (radyan); varışta sıfırlanır. */
  spin?: number;
  curve?: Ease;
}

export interface Slot {
  index: number;
  now: Pose;
  from: Pose;
  to: Pose;
  t: number;
  move: Required<Move> | null;
  /** Yayın altındaki zemin yüksekliği (düşük kalitede gölge lekesi buraya düşer). */
  base: number;
  bend: number;
  /** Dış çizgisi görünsün mü (istifin içindeki kartta kapalı). */
  inked: boolean;
}

const H = L.cardW / CARD_RATIO;
/** Yarım tur: aradaki açı en kısa yoldan dönsün. */
const near = (from: number, to: number) => to + Math.round((from - to) / (Math.PI * 2)) * Math.PI * 2;

/** Yuvarlak köşeli ince levha; boyuna dilimli (bükülebilsin). `grow`: her yandan taşma, `flat`: yalnız tek yüz. */
function cardGeometry(grow = 0, flat = false) {
  const w = L.cardW / 2 + grow;
  const h = H / 2 + grow;
  const r = L.cardW * CARD_RADIUS + grow;
  const t = flat ? 0 : L.cardThick / 2;
  /** Dilimler: [z, yarım en]. */
  const rows: [number, number][] = [];
  const arc = 4;
  for (let i = 0; i <= arc; i++) {
    const a = (i / arc) * (Math.PI / 2);
    rows.push([-h + r - r * Math.cos(a), w - r + r * Math.sin(a)]);
  }
  for (let i = 1; i < 6; i++) rows.push([lerp(-h + r, h - r, i / 6), w]);
  for (let i = arc; i >= 0; i--) rows.push([-rows[i][0], rows[i][1]]);

  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  /** 0 yüz, 1 arka, 2 kenar. */
  const side: number[] = [];
  const put = (x: number, y: number, z: number, n: [number, number, number], s: number) => {
    pos.push(x, y, z);
    nor.push(...n);
    // Arka yüz çevrilince düz görünsün: eni aynalanır.
    uv.push(s === 1 ? 0.5 - x / (2 * w) : 0.5 + x / (2 * w), 0.5 + z / (2 * h));
    side.push(s);
  };
  type V = [number, number, number];
  const quad = (a: V, b: V, c: V, d: V, n: V, s: number) => [a, b, c, a, c, d].forEach((v) => put(...v, n, s));
  for (let i = 1; i < rows.length; i++) {
    const [z0, x0] = rows[i - 1];
    const [z1, x1] = rows[i];
    quad([-x0, t, z0], [-x1, t, z1], [x1, t, z1], [x0, t, z0], [0, 1, 0], 0);
    if (flat) continue;
    quad([x0, -t, z0], [x1, -t, z1], [-x1, -t, z1], [-x0, -t, z0], [0, -1, 0], 1);
    const l = Math.hypot(z1 - z0, x1 - x0);
    const nx = (z1 - z0) / l;
    const nz = -(x1 - x0) / l;
    quad([x0, t, z0], [x1, t, z1], [x1, -t, z1], [x0, -t, z0], [nx, 0, nz], 2);
    quad([-x0, -t, z0], [-x1, -t, z1], [-x1, t, z1], [-x0, t, z0], [-nx, 0, nz], 2);
  }
  if (!flat) {
    const [z, x] = rows[0];
    quad([-x, t, z], [x, t, z], [x, -t, z], [-x, -t, z], [0, 0, -1], 2);
    quad([x, t, -z], [-x, t, -z], [-x, -t, -z], [x, -t, -z], [0, 0, 1], 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1));
  return g;
}

export class Cards {
  readonly group = new THREE.Group();
  readonly slots: Slot[] = [];
  private atlas: Atlas;
  private uniforms = { uCell: { value: new THREE.Vector4() }, uBack: { value: new THREE.Vector2() }, uEdge: { value: new THREE.Vector2() }, uGlow: { value: LIGHT.cardGlow } };
  private body: THREE.InstancedMesh;
  private line: THREE.InstancedMesh;
  private blob: THREE.InstancedMesh;
  private face = new THREE.InstancedBufferAttribute(new Float32Array(DECK * 2), 2);
  private bend = new THREE.InstancedBufferAttribute(new Float32Array(DECK), 1);
  private faces = new Int8Array(DECK).fill(-1);
  private dirty = true;

  constructor(cardPx: number) {
    this.atlas = new Atlas(cardPx);
    const mat = new THREE.MeshToonMaterial({ map: this.atlas.texture, gradientMap: ramp });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = `
        attribute vec2 aFace; attribute float aBend; attribute float side;
        uniform vec4 uCell; uniform vec2 uBack; uniform vec2 uEdge;
        ${sh.vertexShader
          .replace('#include <uv_vertex>', 'vMapUv = side < 0.5 ? aFace + uv * uCell.xy : side < 1.5 ? uBack + uv * uCell.xy : uEdge;')
          .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n if (side < 1.5) objectNormal = normalize(objectNormal - vec3(0.0, 0.0, 2.0 * aBend * position.z) * objectNormal.y);')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += aBend * position.z * position.z;')}`;
      // Kart kendi rengini biraz da kendi yayar: gölgede de okunur, karedeki en parlak şey olur.
      sh.fragmentShader = `uniform float uGlow;\n${sh.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uGlow;')}`;
    };
    const geo = cardGeometry();
    geo.setAttribute('aFace', this.face);
    geo.setAttribute('aBend', this.bend);
    this.body = new THREE.InstancedMesh(geo, mat, DECK);
    this.body.castShadow = this.body.receiveShadow = true;

    // Dış çizgi kartın ortasından geçen, biraz büyük koyu levha: istifte yalnız kenarda görünür.
    const lineGeo = cardGeometry(0.03, true);
    lineGeo.setAttribute('aBend', this.bend);
    const ink = new THREE.MeshBasicMaterial({ color: COLORS.outline, side: THREE.DoubleSide });
    ink.onBeforeCompile = (sh) => {
      sh.vertexShader = `attribute float aBend;\n${sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += aBend * position.z * position.z;')}`;
    };
    this.line = new THREE.InstancedMesh(lineGeo, ink, DECK);

    const shade = new THREE.MeshBasicMaterial({ color: '#0a1f18', map: blobTexture(1), transparent: true, opacity: 0.5, depthWrite: false });
    this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(L.cardW * 1.22, H * 1.16).rotateX(-Math.PI / 2), shade, DECK);
    this.blob.renderOrder = 1;

    for (const m of [this.body, this.line, this.blob]) {
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
    }
    for (let index = 0; index < DECK; index++) {
      this.slots.push({ index, now: pose(), from: pose(), to: pose(), t: 0, move: null, base: 0, bend: 0, inked: true });
    }
    this.syncCells();
  }

  get texture() {
    return this.atlas.texture;
  }

  /** Dokuyu yeniden çiz (yazı tipi hazır ya da kalite değişti). */
  redraw(cardPx: number) {
    this.atlas.draw(cardPx);
    this.syncCells();
  }

  setQuality(outline: boolean, shadows: boolean) {
    this.line.visible = outline;
    this.blob.visible = !shadows;
    this.dirty = true;
  }

  private syncCells() {
    const u = this.uniforms;
    const v = new Float32Array(2);
    const { x: w, y: h } = this.atlas.cell;
    u.uCell.value.copy(this.atlas.cell);
    this.atlas.origin(BACK_CELL, v, 0);
    u.uBack.value.fromArray(v);
    this.atlas.origin(EDGE_CELL, v, 0);
    u.uEdge.value.set(v[0] + w / 2, v[1] + h / 2);
    for (const s of this.slots) this.writeFace(s);
  }

  private writeFace(s: Slot) {
    const f = this.faces[s.index];
    this.atlas.origin(f < 0 ? BACK_CELL : f, this.face.array as Float32Array, s.index * 2);
    this.face.needsUpdate = true;
  }

  /** Kartın yüzünü yaz; null: yüz yok (iki tarafı da arka görünür). */
  setFace(s: Slot, c: Card | null) {
    this.faces[s.index] = c ? cellOf(c) : -1;
    this.writeFace(s);
  }

  /** Kartı anında koy. */
  place(s: Slot, p: Pose) {
    copy(s.now, p);
    s.base = p.y;
    s.bend = 0;
    s.move = null;
    this.dirty = true;
  }

  /** Kartı bulunduğu yerden götür; süren hareketi bırakır. */
  fly(s: Slot, to: Pose, m: Move) {
    copy(s.from, s.now);
    copy(s.to, to);
    s.to.yaw = near(s.now.yaw, to.yaw);
    s.t = 0;
    s.move = { arc: 0, bend: 0, spin: 0, curve: ease.inOut, ...m };
  }

  /** @returns bu karede bir kart kıpırdadı mı (gölge haritası yalnız o zaman yenilenir). */
  update(dt: number) {
    if (dt > 0)
      for (const s of this.slots) {
        const m = s.move;
        if (!m) continue;
        s.t += dt;
        const k = clamp01(s.t / m.dur);
        const e = m.curve(k);
        for (const key of KEYS) s.now[key] = lerp(s.from[key], s.to[key], e);
        s.base = s.now.y;
        const hump = Math.sin(Math.PI * e);
        s.now.y += m.arc * hump;
        s.now.yaw += m.spin * hump;
        s.bend = m.bend * hump;
        if (k >= 1) s.move = null;
        this.dirty = true;
      }
    if (!this.dirty) return false;
    this.dirty = false;
    this.write();
    return true;
  }

  private write() {
    for (const s of this.slots) {
      compose(s.now);
      this.body.setMatrixAt(s.index, M);
      this.line.setMatrixAt(s.index, s.inked ? M : NONE);
      (this.bend.array as Float32Array)[s.index] = s.bend;
      if (this.blob.visible) {
        // Leke: kartın altındaki zemine düşer, kart yükseldikçe küçülüp kayar.
        const lift = Math.max(0, s.now.y - s.base);
        Q.setFromAxisAngle(UP, s.now.yaw);
        P.set(s.now.x + lift * 0.25, s.base - L.cardThick * 0.3 * s.now.scale, s.now.z - lift * 0.1);
        S.setScalar(s.now.scale * Math.max(0.3, 1 - lift * 0.12));
        this.blob.setMatrixAt(s.index, M.compose(P, Q, S));
      }
    }
    this.body.instanceMatrix.needsUpdate = this.line.instanceMatrix.needsUpdate = this.blob.instanceMatrix.needsUpdate = true;
    this.bend.needsUpdate = true;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const M = new THREE.Matrix4();
const NONE = new THREE.Matrix4().makeScale(0, 0, 0);
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const Q = new THREE.Quaternion();
const E = new THREE.Euler(0, 0, 0, 'YXZ');
function compose(p: Pose) {
  Q.setFromEuler(E.set(p.tilt, p.yaw, p.flip));
  M.compose(P.set(p.x, p.y, p.z), Q, S.setScalar(p.scale));
}
