# PocketPlay

Telefonu kumandaya çeviren, tarayıcıda çalışan çok oyunculu platform. Büyük ekranda oda açılır, oyuncular QR okutup telefonlarıyla katılır.

## Çalıştırma
```sh
npm install
npm run dev        # http://localhost:5173 (telefon aynı ağdaysa QR doğrudan çalışır)
npm run deploy     # Cloudflare'e yayın (wrangler girişi gerekir)
```
Oyunu tek başına denemek: `npm run dev` açıkken `http://localhost:5173/games/racer/screen.html` (oklar + K roket, L kalkan; `?bots=3`, `?iki` ikinci klavye oyuncusu).

Su Savaşı: `/games/water/screen.html?auto=1` (oklar, Boşluk ateş, Shift yuvarlan; `&humans=4`, `&bots=0`).

Testler (headless): `npm run e2e`; seçerek `npm run e2e -- --only water,rules`.

## Yapı
| Yer | Ne |
| --- | --- |
| `packages/protocol` | Mesaj tipleri (host ↔ kumanda, platform ↔ oyun) |
| `packages/net` | Bağlantı: WebRTC P2P, olmazsa WebSocket aktarımı |
| `packages/sdk` | Oyunların kullandığı API (iframe + postMessage) |
| `apps/platform` | Ana ekran (`index.html`) ve kumanda (`play.html`) |
| `packages/arena` | Tek ekranlık takım oyunlarının ortak çekirdeği (hareket, çarpışma, takım seçme, skor, bot yol bulma) |
| `games/racer` | Roket Ralli — ayrı derlenen oyun |
| `games/water` | Su Savaşı (prototip) — ayrı derlenen oyun |
| `services/signal` | Cloudflare Worker + Durable Object: eşleştirme, aktarım, statik dosyalar |
