# PocketPlay tasarım dili

Kısa kural kitabı. Token'lar `apps/platform/src/tokens.css` içinde; arayüzde yeni renk, ölçü veya
gölge doğrudan yazılmaz, önce token olarak eklenir. Logo isim kesinleşince gelecek; şimdilik
yazı logosu: **Pocket** (beyaz) + **Play** (mercan), Lexend 800.

## Karakter
Sıcak, enerjik, parti. Ama gösterişli değil: düz yüzeyler, net hiyerarşi, büyük yazı.
Ekran uzaktan (3–4 m, TV) okunur; telefon tek elle, bakmadan kullanılır.

## Renk
- Zemin `--bg` #121214, kart/panel `--surface`, üst katman `--raised`, ayraç `--line`.
- **Tek vurgu: mercan `--accent` #FF5A36.** Birincil buton, seçili öğe, PIN, odak.
  Vurgu zemininde yazı `--accent-ink` (koyu), beyaz değil.
- Durum renkleri yalnız durum için: `--ok` hazır/P2P, `--warn` aktarım/yavaş, `--danger` çıkar/koptu.
- Oyuncu renkleri (`PLAYER_COLORS`) yalnız oyuncuyu tanıtmak için: avatar, isim çizgisi, kumanda.
- Oyun kartının kendi `accent` rengi yalnız o kartın görselinde.

## Gradyan ve parlama
- Arka planda, yüzeyde, butonda, yazıda **gradyan yok.**
- Işık/parlama yalnız vurgulanan tek öğede: seçili oyun kartı, "hazır" anı, odaktaki buton.
  `--glow` / `--glow-soft` kullanılır.

## Yazı
- Lexend, tek aile. 400 gövde, 500 etiket, 700 başlık, 800 logo/PIN/büyük sayı.
- Ana ekranda kök yazı boyutu ekran genişliğiyle büyür; ölçüler `rem`.
  Ana ekranda en küçük yazı `--fs-md`; oyuncu adları en az `--fs-xl`.
- Telefonda en küçük yazı 14px; dokunulan her öğe en az 48px.
- Büyük harf yalnız kısa etiketlerde (HAZIR, SEÇ). Cümle düzeni normal.

## Boşluk ve köşe
- Boşluk 4'ün katları (`--s1`…`--s8`). Kenar boşlukları cömert.
- Köşe: küçük öğe `--r-sm`, kart/buton `--r-md`, büyük panel `--r-lg`, rozet `--r-pill`.

## Bileşenler
- **Buton:** birincil = mercan dolgu + koyu yazı; ikincil = `--raised` dolgu; tehlike = `--danger` çerçeve.
- **Kart (oyun):** `--surface` dolgu, `--line` çerçeve; seçiliyken 1.06 ölçek + `--glow`.
- **Oyuncu etiketi:** renkli avatar (baş harf) + ad; yönetici için sarı taç; bağlantı rozeti küçük ve sessiz.
- **QR paneli:** beyaz kâğıt üstünde siyah QR (okunurluk için tek beyaz yüzey), altında PIN ve kısa adres.
- **Bildirim (toast):** `--raised` dolgu, alttan çıkar, 2–3 sn.
- **İkon:** düz, tek renk, kalın çizgi/dolgu SVG. Emoji arayüz ikonu olarak kullanılmaz.

## Hareket
- Kısa ve amaca yönelik: `--t-fast` (basış), `--t-med` (seçim, panel). `--ease`.
- Zıplama yalnız oyuncu katıldığında, bir kez. Sürekli dönen/titreşen süs yok.
- `prefers-reduced-motion` açıkken hareket kapanır.

## Kumanda (telefon) düzeni
- Ana eylem ekranın alt yarısında, başparmak bölgesinde.
- Yön tuşları solda/ortada, onay sağda veya ortada; basışta kısa titreşim (12 ms).
- Üst şerit: kendi adın/rengin solda, bağlantı rozeti sağda.
- Oyun kumandaları birbirine benzer: yön solda, eylem sağda, sistem tuşu üst ortada; ana düğme oyuncu
  renginde dolgulu, ikinci düğme çerçeveli.
- Sağda her oyunda aynı iki düğme var: A ve B. Harf yazar; yeri, boyu ve görünüşü değişmez. Oyun yalnız
  sol tarafın yönlendirme tarzını seçer: sağ-sol, D-pad ya da joystick.

## Kaçınılacaklar ("AI slop")
Mor-pembe gradyanlar, cam/blur paneller, her yerde gölge, emoji başlıklar, gereksiz rozetler,
"✨" süsleri, ortalanmış tek sütun açılış sayfaları.
