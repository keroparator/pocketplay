// 3D masa: ekranın (main) konuştuğu tek sınıf. Parçaları kurar, kaliteyi uygular, kareyi çizer.
// Görünüş room/seats/marks'ta, kartlar cards'ta, olayların oynatılışı director'da, sayılar tuning'de.
import * as THREE from 'three';
import { cardFontReady } from '@pocketplay/cards';
import type { GraphicsQuality } from '@pocketplay/sdk';
import type { CaptureKind, PistiEvent } from '../pisti/types';
import { CameraRig, type Shot } from './camera';
import { Cards } from './cards';
import { Director } from './director';
import type { Place } from './layout';
import { ImpactFx, TurnMark } from './marks';
import { buildRoom, windowLight } from './room';
import { SeatProps } from './seats';
import { outlineMaterial, toonMaterial } from './toon';
import { Timeline } from './tween';
import { CAMERA, COLORS, LIGHT, OUTLINE, QUALITY } from './tuning';

/** Masadaki yer: 0 güney (kameraya yakın), 1 doğu, 2 kuzey, 3 batı. Oynama sırası da bu yöndedir. */
export type { Place } from './layout';
/** Sahnenin hazır kamera duruşları. */
export type { Shot } from './camera';

export interface SeatView {
  place: Place;
  name: string;
  color: string;
  bot: boolean;
}

export class TableView {
  /** Kart masaya çarptığı an (duyuru, ses ve titreşim buna bağlanır). */
  onImpact: (e: { seat: number; kind: 'play' | CaptureKind }) => void = () => {};
  /** Kart dağıtılırken / kayarken (ses). */
  onSlide: () => void = () => {};

  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private rig = new CameraRig();
  private time = new Timeline();
  private sun = new THREE.DirectionalLight(LIGHT.sun, LIGHT.sunPower);
  private outline = outlineMaterial();
  private roomLine: THREE.Mesh[] = [];
  private cards: Cards;
  private seatProps: SeatProps;
  private mark = new TurnMark();
  private fx = new ImpactFx();
  private director: Director;
  private seats: readonly SeatView[] = [];
  private spots = Array.from({ length: 4 }, () => ({ x: 0, y: 0 }));

  constructor(
    canvas: HTMLCanvasElement,
    private quality: GraphicsQuality,
  ) {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    r.toneMapping = THREE.LinearToneMapping;
    r.toneMappingExposure = LIGHT.exposure;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.enabled = true;
    // Sahne durağan: gölge haritası yalnız bir şey kıpırdayınca çizilir.
    r.shadowMap.autoUpdate = false;
    this.renderer = r;

    const toon = toonMaterial();
    this.scene.background = new THREE.Color(COLORS.background);
    this.addLights();
    this.addRoom(toon);
    this.seatProps = new SeatProps(toon, this.outline);
    this.cards = new Cards(QUALITY[quality].atlasCard);
    this.scene.add(this.seatProps.group, this.cards.group, this.mark.group, this.fx.group);
    this.director = new Director(this.cards, this.rig, this.fx, this.time, {
      impact: (seat, kind) => this.onImpact({ seat, kind }),
      slide: () => this.onSlide(),
    });
    this.setQuality(quality);
  }

  private addLights() {
    const s = this.sun;
    s.position.fromArray(LIGHT.sunFrom).multiplyScalar(30);
    s.castShadow = true;
    s.shadow.mapSize.setScalar(LIGHT.shadowSize);
    s.shadow.intensity = LIGHT.shadowDark;
    s.shadow.normalBias = 0.03;
    s.shadow.bias = -0.0004;
    const c = s.shadow.camera;
    c.left = -15;
    c.right = 15;
    c.top = 14;
    c.bottom = -12;
    c.near = 5;
    c.far = 60;
    this.scene.add(s, new THREE.HemisphereLight(LIGHT.sky, LIGHT.ground, LIGHT.fillPower));
  }

  private addRoom(toon: THREE.Material) {
    const { shell, props } = buildRoom();
    const walls = new THREE.Mesh(shell, toon);
    const things = new THREE.Mesh(props, toon);
    // Duvarlar gölge vermez: güneş pencereden giriyormuş gibi masaya ulaşır.
    walls.receiveShadow = things.receiveShadow = things.castShadow = true;
    this.roomLine = [walls, things].map((m) => new THREE.Mesh(m.geometry, this.outline));
    this.scene.add(walls, things, ...this.roomLine, ...windowLight());
  }

  /** Kart dokuları ve yazı tipi hazır. */
  async ready(): Promise<void> {
    await cardFontReady();
    this.cards.redraw(QUALITY[this.quality].atlasCard);
    this.renderer.initTexture(this.cards.texture);
    this.warmUp();
  }

  /** Gizli işaret ve efektleri de bir kez çiz: ilk piştide gölgelendirici derlemesi takılma yapmasın. */
  private warmUp() {
    const r = this.renderer;
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) hidden.push(o);
    });
    for (const o of hidden) o.visible = true;
    r.compile(this.scene, this.rig.cam);
    r.shadowMap.needsUpdate = true;
    r.render(this.scene, this.rig.cam);
    for (const o of hidden) o.visible = false;
    r.shadowMap.needsUpdate = true;
    r.clear();
  }

  /** Sıra: koltuk numarası. Sandalye, çay tabağı ve el arkası bunlara göre dizilir. */
  setSeats(seats: readonly SeatView[]) {
    this.seats = seats;
    this.director.places = seats.map((s) => s.place);
    this.seatProps.set(seats);
    this.renderer.shadowMap.needsUpdate = true;
  }

  setShot(s: Shot) {
    this.rig.setShot(s);
  }

  /** Sırası gelen koltuğu belirt (null: hiçbiri). */
  setTurn(seat: number | null) {
    this.mark.set(seat === null ? null : (this.seats[seat] ?? null));
  }

  /**
   * Bir olayı oynat; sonraki adıma geçilebilince çözülür. `turn` hemen çözülür.
   * `next`: sıradaki olay. `play`den sonra `capture` geliyorsa verilmeli; pişti çarpması atışın içindedir.
   */
  show(e: PistiEvent, next?: PistiEvent): Promise<void> {
    if (e.type === 'turn') this.setTurn(e.seat);
    return this.director.show(e, next);
  }

  /** Süren oynatmayı bitir, bütün kartları destede topla. Bekleyen show() sözleri çözülür. */
  clear() {
    this.time.clear();
    this.director.reset();
    this.setTurn(null);
  }

  /** Koltuğun isim kutusu için ekran konumu (px, kutunun merkezi). Kamera yaklaşınca kıpırdamaz. */
  anchor(seat: number): { x: number; y: number } {
    return this.spots[this.seats[seat]?.place ?? 0];
  }

  setQuality(q: GraphicsQuality) {
    const redraw = this.quality !== q;
    this.quality = q;
    const p = QUALITY[q];
    this.sun.castShadow = p.shadows;
    this.renderer.shadowMap.needsUpdate = true;
    for (const l of this.roomLine) l.visible = p.outline;
    this.seatProps.setOutline(p.outline);
    this.cards.setQuality(p.outline, p.shadows);
    if (redraw) this.cards.redraw(p.atlasCard);
    this.resize();
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    const p = QUALITY[this.quality];
    // İç çözünürlük sınırlı; tuval CSS ile ekrana büyür.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, p.maxDpr, p.maxHeight / h));
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h);
    this.rig.anchors(this.spots);
    // px kalınlığı → bir birim uzaklıkta kaç birim.
    this.outline.uniforms.uWidth.value = (OUTLINE.props / 1080) * 2 * Math.tan(THREE.MathUtils.degToRad(CAMERA.fov / 2));
  }

  /** Her karede; dt sn. Duraklatmada 0 gelir, bütün hareket durur. */
  frame(dt: number) {
    this.time.update(dt);
    if (this.cards.update(dt)) this.renderer.shadowMap.needsUpdate = true;
    this.mark.update(dt);
    this.fx.update(dt);
    this.rig.update(dt);
    this.renderer.render(this.scene, this.rig.cam);
  }
}
