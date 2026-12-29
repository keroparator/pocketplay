// Roket Ralli mekanik sabitleri tek yerde (testte buradan ayarlanır). Kaynak: docs/arastirma/plan.md,
// sayılar plan-fazli-2026-12-08.md; "tahmin" yazanlar denenmedi, gerçek oyunda ayarlanacak.
// 15 Aralık 2026 (plan.md > Drift ve boost değişikliği, D1–D10): drift boostu kalktı (drift yalnız viraj
// aracı), boost +%30 / 2,5 sn, rüzgâr tüneli boostu daha zayıf (+%15), 4. eşya zıplatan kutu.

// ---------------------------------------------------------------- boost
/** Turbo eşyası, hız şeridi ve gruba geri dönüş bu gücü kullanır (+%30; 15 Aralık, D7). */
export const BOOST_MUL = 1.3;
/** Rüzgâr tüneli boostu daha zayıf (+%15, süre aynı; D8). Tek boost değeri kuralının tek istisnası (Kerem, 15 Aralık). */
export const DRAFT_BOOST_MUL = 1.15;
/** sn; her kaynakta aynı. Sürerken eşit ya da güçlü boost gelirse onu değiştirir ve süre baştan başlar,
 *  zayıfı (güçlünün üstüne tünel) yok sayılır; üst üste binmez. 1,2 sn kısa bulundu (CP1 geri bildirimi, 13 Aralık 2026). */
export const BOOST_TIME = 2.5;
/** Boost sırasında hedef hıza çıkış ivmesi (m/s²); önceki turbo ile aynı. */
export const BOOST_ACCEL = 28.6;

// ---------------------------------------------------------------- drift (yön + B; D1–D5)
// Yön (← ya da →) basılıyken B'ye dokunmak drifti başlatır; B bırakılınca sürer. B yönden en çok
// DRIFT_B_EARLY sn önce basılmışsa da drift başlar (o arada frenin aldığı hız geri verilir); daha uzun
// süredir basılı B'ye yön eklemek frendir. Biter: yön DRIFT_LIFT sn'den uzun bırakılınca, ters yöne
// basılınca, driftte B'ye yeniden basılınca (araç B basılı kaldıkça frenler; o basışın DRIFT_B_EARLY'si içinde
// ters yön de varsa yeni yönde drift başlar) ya da hız
// DRIFT_KEEP_SPEED'in altına inince. Drift boost vermez (D6); kazancı virajı daha hızlı dönmek.
/** Drift bu hızın üstünde başlar (m/s; 16 → 12, D5). */
export const DRIFT_MIN_SPEED = 12;
/** Hız bunun altına düşerse drift biter (9 → 5, D5). */
export const DRIFT_KEEP_SPEED = 5;
/** Direksiyon girdisi bu mutlak değerin üstündeyse "yön basılı" sayılır (kumanda ±1 yollar, bot ara değer). */
export const DRIFT_STEER_IN = 0.3;
/** B yönden bu kadar sn önce basılmışsa da drift başlar (parmaklar aynı anda inmeyebilir). */
export const DRIFT_B_EARLY = 0.15;
/** Yön bu kadar sn'ye kadar kesilirse drift bitmez (parmak kayması). */
export const DRIFT_LIFT = 0.12;
/** Driftte motor gücünün kalan oranı. */
export const DRIFT_ENGINE = 0.5;
/** Kaymadan gelen hız kaybı çarpanı; normal sürüşte 0.7. */
export const DRIFT_SLIP_LOSS = 0.12;
/** Driftte dönüş keskinliği ve tutunma (normal tutunma 9). */
export const DRIFT_TURN = 2.0;
export const DRIFT_GRIP = 6.5;
/**
 * Drift dönüşü yolun eğriliğiyle sınırlıdır (yön tutulunca iç duvara girmesin): en fazla, virajı izleyen dönüş
 * hızının `line` katı. Normal oyun DRIFT_DEFAULT'u kullanır; diğerleri yalnız deneme modunda (`?test=1`)
 * menüden seçilir.
 */
export const DRIFT_PRESETS = [
  { label: 'Yumuşak', line: 0.85 },
  { label: 'Orta', line: 1.0 },
  { label: 'Keskin', line: 1.2 },
] as const;
export const DRIFT_DEFAULT = 1;
/** Sınır bu dönüş hızının (rad/s) altına inmez (düzlükte drift hafif döner). */
export const DRIFT_TURN_FLOOR = 0.35;
/** Hız yönü viraj içine sapmışsa sınır kısılır, dışa sapmışsa açılır (rad/s, radyan başına). */
export const DRIFT_LINE_PULL = 4;

// ---------------------------------------------------------------- direksiyon
/** Yüksek hızda direksiyonun ağırlaşması: tam hızda dönüş `1 - STEER_FADE` katına iner (drift de buna çarpılır). */
export const STEER_FADE = 0.5;

// ---------------------------------------------------------------- rüzgâr tüneli
/** Rakibin bu aralıkta arkasında (pist boyunca, m) ve yanal farkı bundan azsa tünel dolar. */
export const DRAFT_MIN = 3;
export const DRAFT_MAX = 14;
export const DRAFT_LAT = 1.8;
/** Tünelde bu kadar kalınca tünel boostu (DRAFT_BOOST_MUL). */
export const DRAFT_TIME = 1.2;
/** Tünelden çıkınca dolum bu hızla boşalır (kısa kopmalar affedilir). Tahmin. */
export const DRAFT_DECAY = 2;
/** Bu hızın altında tünel dolmaz (m/s). Tahmin. */
export const DRAFT_MIN_SPEED = 17;

// ---------------------------------------------------------------- mesafeye göre eşya
/** Lidere mesafe bantlarının üst sınırları (m): 0–20, 20–50, 50–100, 100+. */
export const ITEM_BANDS = [20, 50, 100];
/**
 * Bant başına ağırlıklar (15 Aralık 2026, zıplatan kutuyla yeniden dağıtıldı; oranlar tahmin, Kerem bakacak).
 * - Lider bandı (0–20 m): savunma ağırlıklı ama kalkan baskın değil. Zıplatan kutu en sık (%40): öndeki
 *   onu arkasına bırakıp takipçiyi durdurur, kalkan %25 (önceden %65; liderin her kutudan kalkan alması
 *   sıkıcıydı), roket ve turbo %15–20 (öndeki de saldırabilsin).
 * - 20–50 m: karışık; kutu %30 (öndekine yakın grupta hâlâ işe yarar), roket/turbo %25–30, kalkan %15.
 * - 50–100 m: yetişme; roket ve turbo %40, kutu ve kalkan %10.
 * - 100+ m: en arkadaki yalnız yetişme eşyası; kutu yok (arkasında kimse yok), kalkan %5.
 */
export const ITEM_WEIGHTS = [
  { rocket: 0.15, turbo: 0.2, shield: 0.25, spring: 0.4 },
  { rocket: 0.3, turbo: 0.25, shield: 0.15, spring: 0.3 },
  { rocket: 0.4, turbo: 0.4, shield: 0.1, spring: 0.1 },
  { rocket: 0.4, turbo: 0.55, shield: 0.05, spring: 0 },
] as const;
/** Yarışın ilk bu kadar saniyesinde roket çıkmaz (kaçılmaz saldırı, kalabalık start grubunu dağıtmasın).
 *  Zıplatan kutu serbest: görülüp kaçılabilir ve yalnız arkadakini etkiler (15 Aralık gözden geçirildi). */
export const ITEM_NO_ROCKET_TIME = 20;

// ---------------------------------------------------------------- zıplatan kutu (4. eşya, D10)
/** Yerde kalma süresi (sn); bir araç çarpınca da yok olur. Tahmin. */
export const SPRING_LIFE = 22;
/** Bırakan kendi kutusuna bu kadar sn çarpmaz. */
export const SPRING_ARM = 1;
/** İsabette yukarı hız (m/s): ~2,3 m tepe, ~0,85 sn havada. Tahmin. */
export const SPRING_VY = 11;
/** İsabette hızın kalan oranı. Tahmin. */
export const SPRING_KEEP_V = 0.5;
/** Havadaki takla (burun ekseninde bir tur) süresi (sn); havada kalma süresine yakın. */
export const SPRING_FLIP = 0.85;
/** Sersemlemedeki yatay dönüş, roketinkine göre (hafif dönme). Tahmin. */
export const SPRING_SPIN = 0.3;
/** Kontrol kaybı (sn; plan genel kuralı ≤1,5), ardından IMMUNE_TIME dokunulmazlık. */
export const SPRING_STUN = 1.3;
/** Sersemleme bitince bu kadar sn roket/kutu isabet etmez (plan.md genel kural: 1 sn). */
export const IMMUNE_TIME = 1;

// ---------------------------------------------------------------- botlar
/** Bu eğriliğin (1/m; yarıçap < 33 m) üstündeki keskin virajda bot drift eder (drift boost vermez; yalnız viraj
 *  aracı). 0,02'de botlar zamanın ~%20'sinde drift ediyordu, bu yüzden yalnız en keskin virajlarda. Tahmin. */
export const BOT_DRIFT_K = 0.03;
/** Bot drifte ancak bu hızın üstünde başlar; driftte hız BOT_DRIFT_END_V'nin altına inince yönü bırakıp çıkar
 *  (eski driftte uzun viraj botu yavaşlatıp gruptan koparıyordu; art arda geri getirme). Tahmin. */
export const BOT_DRIFT_START_V = 20;
export const BOT_DRIFT_END_V = 15;
/** Bot viraj güvenli hızı √(BOT_LAT_ACC / k) + 4 (m/s); MAX_SPEED 27 iken 16. 20'den 19'a: viraj
 *  sınırlı driftle botların duvarda süresi artmasın (BOT_DRIFT_MAX ile birlikte ölçüldü, 30 Aralık). */
export const BOT_LAT_ACC = 19;
/** Bot drifti en fazla bu kadar sürer (sn), sonra yönü bırakıp çıkar. Eski driftte sınırsızken botlar
 *  zamanın ~%25'inde drift edip duvara sürtüyordu (tur ~3 sn yavaş). Viraj sınırlı driftte 0,8 (30 Aralık ölçümü:
 *  0,7'de orman, 0,9'da kar pistinde duvarda süre artıyordu). */
export const BOT_DRIFT_MAX = 0.8;
/** Drift bittikten sonra yenisine bu kadar sn başlamaz (S virajda aç-kapa olmasın, drift sesi sürekli çalmasın).
 *  Ölçüm (8 bot, üç pist, 15 Aralık): botlar zamanın ~%7–12'sinde drift ediyor (önceki boostlu düzende ~%10). Tahmin. */
export const BOT_DRIFT_EVERY = 3;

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
/** Bot bu kadar ilerideki (m) zıplatan kutunun hattındaysa yanından geçer (yakın takipçi göremez). Tahmin. */
export const BOT_SPRING_LOOK = 35;
/** Bot hız şeridine bu kadar ileriden (m) yönelir. */
export const BOT_PAD_LOOK = 45;
