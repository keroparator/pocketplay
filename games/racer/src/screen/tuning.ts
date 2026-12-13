// Roket Ralli mekanik sabitleri tek yerde (testte buradan ayarlanır). Kaynak: docs/arastirma/plan.md,
// sayılar plan-fazli-2026-12-08.md; "tahmin" yazanlar denenmedi, gerçek oyunda ayarlanacak.

// ---------------------------------------------------------------- tek boost
/** Bütün hızlanmalar (drift, rüzgâr tüneli, hız şeridi, turbo eşyası, gruba geri dönüş) bu değeri kullanır. */
export const BOOST_MUL = 1.25; // +%25 hız (plan.md)
/** sn; boost sürerken yenisi gelirse süre baştan başlar. 1,2 sn kısa bulundu (CP1 geri bildirimi, 13 Aralık 2026);
 *  2,5'te botlar zamanın ~%43–57'sinde boostlu (1,2'de ~%47), bot drift sıklığı BOT_DRIFT_EVERY ile sınırlı. */
export const BOOST_TIME = 2.5;
/** Boost sırasında hedef hıza çıkış ivmesi (m/s²); önceki turbo ile aynı. */
export const BOOST_ACCEL = 28.6;

// ---------------------------------------------------------------- drift (fren + yön)
/** Drift bu hızın üstünde başlar (m/s; MAX_SPEED 27 iken 14). */
export const DRIFT_MIN_SPEED = 16;
/** Hız bunun altına düşerse drift biter. Tahmin. */
export const DRIFT_KEEP_SPEED = 9;
/** Direksiyon girdisi bu mutlak değerin üstündeyse fren drifte döner (kumanda ±1 yollar, bot ara değer). */
export const DRIFT_STEER_IN = 0.3;
/** Drift sırasında hafif yavaşlama (m/s²; eski plan 3–4). Tam fren 30. */
export const DRIFT_DECEL = 3.5;
/** Kaymadan gelen hız kaybı çarpanı; normal sürüşte 0.7. Tahmin. */
export const DRIFT_SLIP_LOSS = 0.25;
/** Driftte dönüş keskinliği ve tutunma (eski kodla aynı). */
export const DRIFT_TURN = 1.45;
export const DRIFT_GRIP = 2.6;
/** Bu kadar süren drift bırakılınca standart boost. Kademe yok. */
export const DRIFT_CHARGE = 0.7;

// ---------------------------------------------------------------- rüzgâr tüneli
/** Rakibin bu aralıkta arkasında (pist boyunca, m) ve yanal farkı bundan azsa tünel dolar. */
export const DRAFT_MIN = 3;
export const DRAFT_MAX = 14;
export const DRAFT_LAT = 1.8;
/** Tünelde bu kadar kalınca standart boost. */
export const DRAFT_TIME = 1.2;
/** Tünelden çıkınca dolum bu hızla boşalır (kısa kopmalar affedilir). Tahmin. */
export const DRAFT_DECAY = 2;
/** Bu hızın altında tünel dolmaz (m/s). Tahmin. */
export const DRAFT_MIN_SPEED = 17;

// ---------------------------------------------------------------- mesafeye göre eşya
/** Lidere mesafe bantlarının üst sınırları (m): 0–20, 20–50, 50–100, 100+. */
export const ITEM_BANDS = [20, 50, 100];
/** Bant başına ağırlıklar (lider bandı kalkan ağırlıklı, arkalar turbo/roket). Oranlar tahmin. */
export const ITEM_WEIGHTS = [
  { rocket: 0.2, turbo: 0.15, shield: 0.65 },
  { rocket: 0.35, turbo: 0.35, shield: 0.3 },
  { rocket: 0.4, turbo: 0.45, shield: 0.15 },
  { rocket: 0.4, turbo: 0.55, shield: 0.05 },
] as const;
/** Yarışın ilk bu kadar saniyesinde güçlü eşya (roket) çıkmaz. */
export const ITEM_NO_ROCKET_TIME = 20;

// ---------------------------------------------------------------- botlar
/** Bu eğriliğin (1/m) üstündeki virajda bot drift eder. Tahmin. */
export const BOT_DRIFT_K = 0.02;
/** Bot drifte ancak bu hızın üstünde ve boost sürmüyorken başlar; geri konduktan sonra yavaş drift döngüsünü (art arda geri getirme) önler. */
export const BOT_DRIFT_START_V = 20;
/** Bot viraj güvenli hızı √(BOT_LAT_ACC / k) + 4 (m/s); MAX_SPEED 27 iken 16. */
export const BOT_LAT_ACC = 20;
/** Bot iki drift başlangıcı arasında en az bu kadar bekler (sn). Sınırsızken botlar her virajda drift ediyordu
 *  (turda ~11 drift boostu; boost 2,2 sn'de zamanın ~%68'i boostlu); şimdi turda ~4. */
export const BOT_DRIFT_EVERY = 5;

// ---------------------------------------------------------------- zemin bölgeleri (Paket 9; track.ts `Zone`)
// Hız şeridi ayrı sabit almaz: girişte bir kez standart boost (`giveBoost(c, 'pad')`).
/** Çamurda hız sınırı çarpanı (boost dahil). Tahmin: ~%40 yavaş, kısa çamur ~0,5 sn kaybettirir. */
export const MUD_SPEED = 0.6;
/** Çamurda hız sınırının üstündeyken yavaşlama (m/s²; normal yolda 14). Tahmin. */
export const MUD_DECEL = 24;
/** Buzda tutunma (normal 9, drift 2.6): düşük → direksiyon verince arka kendiliğinden kayar. 1.7'de kayma
 *  ~0,6–0,7 rad (35°+) ve duvara sürtme çoktu; 3.0'da keskin buzlu virajda ~0,4 rad, frensiz sürüş duvarsız (Paket 9b ölçümü). */
export const ICE_GRIP = 3.0;
/** Buzda dönüş keskinliği çarpanı (kayarken burun daha çok döner). Tahmin. */
export const ICE_TURN = 1.2;
/** Buzda kaymadan gelen hız kaybı (normal 0.7): buz hızı korur. Tahmin. */
export const ICE_SLIP_LOSS = 0.15;
/** Buzda hızlanma çarpanı (teker patinaj yapar). Tahmin. */
export const ICE_ACCEL = 0.7;

// ---------------------------------------------------------------- botlar ve kestirme
/** Bot bir turda kestirmeye bu olasılıkla girer (tur başına yeniden seçilir). Tahmin. */
export const BOT_SHORTCUT_P = 0.5;
/** Bot hız şeridine bu kadar ileriden (m) yönelir. */
export const BOT_PAD_LOOK = 45;
