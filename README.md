# PocketPlay

Telefonu kumandaya çeviren, tarayıcıda çalışan çok oyunculu platform. Büyük ekranda oda açılır, oyuncular QR okutup telefonlarıyla katılır.

## Çalıştırma
```sh
npm install
npm run dev        # http://localhost:5173 (telefon aynı ağdaysa QR doğrudan çalışır)
npm run deploy     # Cloudflare'e yayın (wrangler girişi gerekir)
```
Oyunu tek başına denemek: `npm run dev` açıkken `http://localhost:5173/games/racer/screen.html` (oklar + K roket, L kalkan; `?bots=3`, `?iki` ikinci klavye oyuncusu).

## Yapı
| Yer | Ne |
| --- | --- |
| `packages/protocol` | Mesaj tipleri (host ↔ kumanda, platform ↔ oyun) |
| `packages/net` | Bağlantı: WebRTC P2P, olmazsa WebSocket aktarımı |
| `packages/sdk` | Oyunların kullandığı API (iframe + postMessage) |
| `apps/platform` | Ana ekran (`index.html`) ve kumanda (`play.html`) |
| `games/racer` | Roket Ralli — ayrı derlenen oyun |
| `services/signal` | Cloudflare Worker + Durable Object: eşleştirme, aktarım, statik dosyalar |

Kararlar ve notlar: `notes.md`.
