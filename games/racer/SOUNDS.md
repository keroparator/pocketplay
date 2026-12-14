# Roket Ralli sesleri: kaynak ve lisans

**Kaynak:** Bütün sesler bu depoda yazılmış koddan, çalışma anında üretilir. Ses dosyası, örnek
(sample) ya da dışarıdan indirilmiş içerik yok; üçüncü taraf lisansı yok. Sesler projenin kendi
eseridir (Paket 7, 13 Aralık 2026).

- Tarifler: `src/screen/sounds.ts` (Roket Ralli), `apps/platform/src/screen/sound.ts` (platform menüsü).
- Motor: `packages/sdk/src/audio.ts` (`@pocketplay/sdk/audio`): `SoundBank`, `renderSound`, `tone`, `noise`, `kick/hat/snare`.
- Yöntem: her ses osilatör + süzülmüş gürültü + zarf ile `OfflineAudioContext`'te bir kez
  çizilir (mono, 32 kHz), tepe 0,9'a normalleştirilir ve buffer olarak önbellekte kalır. Döngüler
  dikişsiz çizilir (müzikte kuyruk başa katlanır, sürekli seslerde kısa çapraz geçiş).
- Neden dosya değil: indirilecek bayt yok (kod ~6 KB gzip), ses kapalıyken hiçbir şey üretilmez,
  tek değişken değiştirip yeniden derlemek yeter. Çizim tek seferlik ~0,5 sn (arka planda, önce
  kısa olay sesleri, en son müzik). Bellekte ~2,8 MB (float32).

## Olay → ses

| Olay | Ses | Kaynak |
| --- | --- | --- |
| Geri sayım 3-2-1 | `count` kısa bip (880 Hz, hepsi aynı) | `events` `countdown` |
| BAŞLA | `go` bir oktav yukarı, uzun | `events` `go` |
| Boost (her kaynak: rüzgâr tüneli, hız şeridi, turbo, gruba dönüş) | `boost` yükselen hışırtı, **tek ses** | araçta `boostSeq` değişimi |
| Hız şeridine giriş | `pad` elektrikli vızıltı (boostun üstüne) | `boostSeq` + `onPad` |
| Drift sürüyor | `skid` döngüsü; düzey drift eden araç sayısıyla | `car.drift` |
| Eşya kutusu | `itemGot` arpej | `events` `item got` |
| Roket atış | `rocketFire` | `events` `item use rocket` |
| Roket isabeti | `rocketHit` patlama | `events` `rocket hit` |
| Kalkan açıldı | `shield` | `events` `item use shield` |
| Kalkan roketi durdurdu | `shieldBlock` metalik çınlama | `events` `rocket block` |
| Zıplatan kutu bırakıldı | `springDrop` tok düşüş + yay gıcırtısı | `events` `item use spring` |
| Zıplatan kutu isabeti | `springHit` titreyen "boing" + vuruş | `events` `spring hit` |
| Kalkan zıplatan kutuyu durdurdu | `shieldBlock` | `events` `spring block` |
| SON TUR | `lastLap` boru çağrısı | `events` `lastLap` |
| Kazanan bitirdi | `win` | `events` `finish` (place 1) |
| Diğerleri bitirdi | `finish` çan | `events` `finish` |
| Kürsü | `podium` cıngıl | `events` `podium` |
| Oyun menüsünde seçim | `tick` | pist/bot/satır değişimi |
| Motor | `engine` döngüsü; grubun ortalama hızıyla perde ve düzey | her kare |
| Zemin: çamur / buz | `mud` / `ice` döngüsü (Paket 9 haritaları besler) | `audio.surface('mud'\|'ice', 0..1)` |
| Müzik | `raceMusic` 132 BPM, 7,3 sn döngü; yarışta efektlerin ~18 dB altında | menü + açılış + yarış |

Botların olay sesleri aynı ses, %55 düzeyde. Aynı ses 60–100 ms içinde tekrar istenirse yeni ses
açılmaz, çalan en fazla 1,6 katına yükselir (8 araç aynı anda boost → tek, biraz güçlü boost).
