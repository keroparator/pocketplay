# PocketPlay

Telefonu kumandaya çeviren, tarayıcıda çalışan çok oyunculu bir platform. Büyük ekranda (TV, laptop, projeksiyon) bir oda açılır, oyuncular QR okutup telefonlarıyla katılır, ekrandaki oyunu/etkinliği telefonlarından kontrol eder. Uygulama indirmek yok.

**Bu bir oyun değil, platform.** Oyunlar ve ileride oyun dışı deneyimler (yarışma, etkinlik, sunum) platformun üstüne eklenen modüllerdir. Platform kodu oyunlardan bağımsız kalmalı.

## İlkeler
- **Sade başla, ihtiyaç oldukça büyüt.** Önceki deneme (PartyHub, Ekim 2026) React + TS + WebRTC + 3 bağlantı moduyla fazla karmaşıklaştı ve bırakıldı. Aynı hataya düşme: önce küçük, çalışan, gerçek telefonda denenmiş bir çekirdek.
- **Gerçek telefonda deneme kabul ölçütüdür.** Masaüstü sekme testi yeterli değil.
- **Kendi sunucumuz yok (şimdilik).** Statik dosyalar + hazır bir mesajlaşma katmanı.
- Kerem'le Türkçe konuş. Kod, değişken ve dosya adları İngilizce.

## Başlangıç bilgisi (önceki denemelerden)
- **Telefon Yarış** (`~/Projeler/telefon-yaris`, 30 Kasım 2026): herkese açık MQTT aracıları üzerinden WebSocket (EMQX → HiveMQ → Mosquitto yedekli) çalıştı; mobil veride de çalışmalı, aynı Wi-Fi gerekmez. Build adımı yok, ~850 satır. İyi bir referans.
- **WebRTC**: mobil operatör NAT'ında TURN olmadan sık kopuyor; PartyHub'da QR ile SDP alışverişi kullanıcı deneyimini boğdu.

## Yapı
Henüz kod yok. Kararlar ve ilerleme `notes.md` içinde.

## Çalışma
- Her anlamlı adımda yerel commit. Push Kerem onaylayınca.
- Uzun vadeli hafıza Jarvis'te: `/home/kerem/Jarvis/notes/pocketplay.md`.
