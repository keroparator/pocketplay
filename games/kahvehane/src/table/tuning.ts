// Masanın bütün ayarları burada: ölçü, renk, ışık, kamera, süre. Birim keyfîdir (yerdeki kartın eni 2,5);
// süreler saniye, açılar derece. Bir şeyin hissini değiştirmek için başka dosyaya dokunmak gerekmez.

/** Yerleşim. "sağ" ve "sol" masaya bakan oyuncuya göredir. */
export const LAYOUT = {
  /** Çuhanın eni, derinliği ve yerden yüksekliği. */
  feltW: 12.4,
  feltD: 8.8,
  feltY: 3.2,
  /** Çuhanın çevresindeki ahşap pervaz. */
  rim: 0.62,
  /** Yerdeki kartın eni; eldeki, destedeki ve toplanan kartlar bunun oranı kadar küçük. */
  cardW: 2.5,
  cardThick: 0.05,
  handScale: 0.5,
  wonScale: 0.54,
  deckScale: 0.54,
  /** Üst üste iki kartın arası (kart kalınlığının yarısından büyük kalmalı: dış çizgi oradan geçer). */
  pileStep: 0.036,
  stackStep: 0.02,
  /** Destede dış çizgi kaç kartta bir (hepsi çizilse yan yüz simsiyah olur). */
  stackLine: 5,
  /** El yelpazesi: kenardan içeri uzaklık, iki kart arası açı, yelpazenin dönme yarıçapı. */
  fanInset: 1.28,
  fanAngle: 9.5,
  fanRadius: 3.4,
  /** Çay bardağı: oyuncunun sağında. */
  glassSide: 3.05,
  glassInset: 0.95,
  /** Toplanan kartlar: oyuncunun solunda. */
  wonSide: 2.75,
  wonInset: 1.15,
  /** Pişti kartı destenin altından ne kadar taşar; ikinci, üçüncü pişti ne kadar yana kayar. */
  crossOut: 0.52,
  crossStep: 0.46,
  /** Destenin yeri. */
  deckX: -2.72,
  deckZ: -0.15,
  /** Sandalyenin masa kenarına uzaklığı: dolu ve boş koltuk. */
  chairOut: 1.75,
  chairIn: 0.15,
  /** İsim kutusu masa kenarından ne kadar dışarıda (yanlarda, altta ve üstte). */
  anchorSide: 1.75,
  anchorFront: 0.8,
  anchorBack: 1.35,
};

/** Yerdeki kartların dağınıklığı. Üstteki kart hep okunur kalsın diye küçük tutulur. */
export const MESS = {
  shift: 0.13,
  turn: 8,
  /** Kart toplarken atılan kart alttakinin rakamını kapatmasın: sağa ve öne kayar. */
  captureShift: 0.95,
  pistiShift: 1.3,
};

export const COLORS = {
  background: '#23484f',
  felt: '#1f7a55',
  feltLine: '#2f9168',
  wood: '#c9783f',
  woodDark: '#9a5429',
  woodLight: '#de9a5c',
  floor: ['#a9673f', '#b27048', '#a2613a', '#ad6b42'],
  floorEdge: '#7c4527',
  panel: '#2e8c8c',
  panelDark: '#247474',
  wall: '#ffe9c7',
  wallEdge: '#e8c795',
  coral: '#ff5a36',
  coralDark: '#d9431f',
  cream: '#fff1d8',
  iron: '#4a4e57',
  ironDark: '#35383f',
  tea: '#a83c12',
  teaTop: '#c65a1e',
  glass: '#e4f1f0',
  cushion: '#2a7f80',
  brass: '#e6b04a',
  leaf: '#4c9a5a',
  pane: '#ffe3a0',
  sunPatch: '#ffc976',
  outline: '#2a1a16',
  turnEdge: '#fff1d8',
};

export const LIGHT = {
  /** Güneşin geldiği yön (sol duvardaki pencereden, öne doğru): yer lekesi de bundan hesaplanır. */
  sunFrom: [-0.62, 0.78, 0.3] as const,
  sun: '#ffe2b0',
  sunPower: 2.45,
  /** Gölgeyi soğutan dolgu: üstten gök, alttan yer rengi. */
  sky: '#bcd4ff',
  ground: '#8a6f8e',
  fillPower: 1.25,
  exposure: 1.0,
  shadowSize: 2048,
  /** 1 tam koyu. */
  shadowDark: 0.72,
  /** Yerdeki pencere ışığı. */
  patch: 0.3,
  /** Kartın kendi ışığı: karedeki en parlak şey kart kalsın. */
  cardGlow: 0.3,
};

/** Eşyanın dış çizgi kalınlığı (1080 satırlık ekranda px). */
export const OUTLINE = { props: 2.2 };

export const CAMERA = {
  fov: 24,
  /** Masa çekimi: bakış eğimi ve masanın ekranda kaplayacağı dikey aralık (0 üst, 1 alt). */
  table: { pitch: 53, top: 0.175, bottom: 0.875, side: 0.04 },
  /** Sayım: aynı açı, daha geniş ve sakin. */
  score: { pitch: 47, top: 0.3, bottom: 0.8, side: 0.1 },
  /** Menü: alçak, odanın tamamı; `shift` görüntüyü sağa iter (solda menüye yer). */
  menu: { yaw: 27, pitch: 25, distance: 67, look: [-0.4, 3.4, -0.4] as const, shift: 0.165 },
  /** Menü ve sayımda yavaş salınım: açı ve tur süresi. */
  drift: { angle: 3, period: 26 },
  /** Çekimden çekime geçiş. */
  blend: 1.3,
  /** Yaklaşma: 0 hiç, 1 kartın içine. Küçükten büyüğe: atış, toplama, pişti, vale. */
  push: { play: 0.045, normal: 0.11, pisti: 0.47, vale: 0.51 },
  /** Bakışın karta dönme payı (yaklaşmanın katı). */
  aim: 1.7,
  pushIn: 0.3,
  pushOut: 0.55,
  /** Sarsıntı: genlik ve sönme süresi. */
  shake: { pisti: 0.2, vale: 0.32, time: 0.42 },
};

export const TIME = {
  // --- açılış ve dağıtım
  openStep: 0.13,
  openFly: 0.36,
  dealStep: 0.05,
  dealFly: 0.32,
  // --- atış
  playFly: 0.34,
  /** Kart yere değdikten sonra sıradaki olaya kadar. */
  playRest: 0.1,
  /** Toplayan kart yere değdikten sonra okunsun diye. */
  normalRest: 0.3,
  // --- toplama
  gather: 0.17,
  collect: 0.34,
  /** Toplanan kartlar arka arkaya: iki kart arası ve hepsinin en çok yayılması. */
  collectStep: 0.025,
  collectSpread: 0.14,
  /** Pişti kartı destenin ardından gelir (yolda birbirinin içinden geçmesinler). */
  crossLag: 0.1,
  // --- pişti ve vale: havaya kalk, asılı kal, çarp, beklet
  pisti: { rise: 0.36, hang: 0.17, slam: 0.1, hold: 0.6 },
  vale: { rise: 0.4, hang: 0.26, slam: 0.09, hold: 0.9 },
  // --- deste sonu
  rest: 0.5,
  /** Sıra işaretinin belirme süresi ve soluk alma turu. */
  turnFade: 0.25,
  turnPulse: 2.4,
};

/** Kartın uçuşu. */
export const FLIGHT = {
  /** Yol ortasında yükselme. */
  playArc: 1.5,
  dealArc: 0.7,
  collectArc: 0.8,
  /** Bükülme (uçlar yukarı) ve yolda savrulma. */
  bend: 0.09,
  spin: 16,
  /** Pişti: asılı kalma yüksekliği, öne kayma, büyüme ve kameraya dönme açısı. */
  hangY: 1.9,
  hangZ: 1.05,
  hangScale: 1.06,
  hangTilt: 32,
};

export const IMPACT = {
  /** Halkanın son yarıçapı ve süresi. */
  ring: { play: 0, normal: 0, pisti: 4.6, vale: 5.6 },
  ringTime: 0.5,
  /** Toz topu sayısı, hızı, ömrü. */
  dust: { play: 0, normal: 0, pisti: 14, vale: 20 },
  dustSpeed: 6.5,
  dustTime: 0.6,
  dustSize: 0.2,
  /** Halka ve tozun başladığı yarıçap (kartların kenarı). */
  start: 1.9,
};

/** Grafik kalitesi: düşükte gölge haritası ve dış çizgi yok. */
export const QUALITY = {
  high: { maxDpr: 1.5, maxHeight: 1080, shadows: true, outline: true, atlasCard: 360 },
  low: { maxDpr: 1, maxHeight: 720, shadows: false, outline: false, atlasCard: 220 },
};
