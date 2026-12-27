// 3D masa (geçici iskelet: sözleşmeyi gösterir, bir şey çizmez).
import type { GraphicsQuality } from '@pocketplay/sdk';
import type { CaptureKind, PistiEvent } from '../pisti/types';

/** Masadaki yer: 0 güney (kameraya yakın), 1 doğu, 2 kuzey, 3 batı. Oynama sırası da bu yöndedir. */
export type Place = 0 | 1 | 2 | 3;

export interface SeatView {
  place: Place;
  name: string;
  color: string;
  bot: boolean;
}

/** Sahnenin hazır kamera duruşları. */
export type Shot = 'menu' | 'table' | 'score';

export class TableView {
  /** Kart masaya çarptığı an (duyuru, ses ve titreşim buna bağlanır). */
  onImpact: (e: { seat: number; kind: 'play' | CaptureKind }) => void = () => {};
  /** Kart dağıtılırken / kayarken (ses). */
  onSlide: () => void = () => {};

  constructor(_canvas: HTMLCanvasElement, _quality: GraphicsQuality) {}
  /** Kart dokuları ve yazı tipi hazır. */
  ready(): Promise<void> {
    return Promise.resolve();
  }
  /** Sıra: koltuk numarası. Sandalye, çay tabağı ve el arkası bunlara göre dizilir. */
  setSeats(_seats: readonly SeatView[]) {}
  setShot(_s: Shot) {}
  /** Sırası gelen koltuğu belirt (null: hiçbiri). */
  setTurn(_seat: number | null) {}
  /** Bir olayı oynat; sonraki adıma geçilebilince çözülür. `turn` hemen çözülür. */
  show(_e: PistiEvent): Promise<void> {
    return Promise.resolve();
  }
  /** Masadaki bütün kartları kaldır, süren oynatmayı bitir. */
  clear() {}
  /** Koltuğun isim kutusu için ekran konumu (px, kutunun merkezi). */
  anchor(_seat: number): { x: number; y: number } {
    return { x: innerWidth / 2, y: innerHeight / 2 };
  }
  setQuality(_q: GraphicsQuality) {}
  resize() {}
  /** Her karede; dt sn. Duraklatmada 0 gelir, bütün hareket durur. */
  frame(_dt: number) {}
}
