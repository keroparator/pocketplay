// Kart dokusu: 52 yüz + arka + kenar rengi tek resimde (bütün kartlar tek çizim çağrısı).
import * as THREE from 'three';
import { CARD_COLORS, CARD_RATIO, cardPath, drawBack, drawFace, type Card, type Suit } from '@pocketplay/cards';

const COLS = 9;
const ROWS = 6;
const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
export const BACK_CELL = 52;
export const EDGE_CELL = 53;

/** Kartın dokudaki hücresi. */
export const cellOf = (c: Card) => SUITS.indexOf(c.s) * 13 + c.r - 1;

export class Atlas {
  readonly texture: THREE.CanvasTexture;
  /** Kartın hücre içindeki payı (kalanı mip taşması için boşluk) ve hücrenin dokudaki eni, boyu. */
  readonly cell = new THREE.Vector4();
  private canvas = document.createElement('canvas');

  constructor(cardPx: number) {
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.flipY = false;
    this.texture.anisotropy = 8;
    this.draw(cardPx);
  }

  /** Yazı tipi gelince ya da kalite değişince yeniden çizilir. */
  draw(cardPx: number) {
    const w = cardPx;
    const h = Math.round(cardPx / CARD_RATIO);
    const pad = 8;
    const cw = w + pad * 2;
    const ch = h + pad * 2;
    const c = this.canvas;
    if (c.width !== cw * COLS) this.texture.dispose();
    c.width = cw * COLS;
    c.height = ch * ROWS;
    const g = c.getContext('2d')!;
    // Zemin kâğıt rengi: uzaktan bakınca kenardan başka renk sızmaz.
    g.fillStyle = CARD_COLORS.paper;
    g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < COLS * ROWS; i++) {
      const x = (i % COLS) * cw + pad;
      const y = Math.floor(i / COLS) * ch + pad;
      if (i < BACK_CELL) drawFace(g, { id: i, s: SUITS[Math.floor(i / 13)], r: (i % 13) + 1 }, x, y, w);
      else if (i === BACK_CELL) drawBack(g, x, y, w);
      else {
        g.fillStyle = CARD_COLORS.edge;
        g.fillRect(x - pad, y - pad, cw, ch);
      }
      if (i > BACK_CELL) continue;
      // İnce kenar: dış çizgi kapalıyken de üst üste kartlar ayrılsın.
      g.strokeStyle = CARD_COLORS.edge;
      g.lineWidth = w * 0.022;
      cardPath(g, x, y, w, h);
      g.stroke();
    }
    this.cell.set(w / c.width, h / c.height, cw / c.width, ch / c.height);
    this.texture.needsUpdate = true;
  }

  /** Hücrenin kart başlangıcı (doku koordinatı). */
  origin(cell: number, out: Float32Array, at: number) {
    const { x: w, y: h, z: cw, w: ch } = this.cell;
    out[at] = (cell % COLS) * cw + (cw - w) / 2;
    out[at + 1] = Math.floor(cell / COLS) * ch + (ch - h) / 2;
  }
}
