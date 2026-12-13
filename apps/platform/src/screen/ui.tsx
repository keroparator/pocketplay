// Ortak küçük bileşenler: logo, avatar, taç, bağlantı rozeti, QR kâğıdı, bildirim, ağ şeridi.
import { useRef } from 'preact/hooks';
import type { LinkKind, PlayerInfo } from '@pocketplay/protocol';
import { useHost, useLive, useToast } from './hooks';

export function Logo({ small }: { small?: boolean }) {
  return (
    <div class={small ? 'logo small' : 'logo'}>
      Pocket<b>Play</b>
    </div>
  );
}

export function Crown() {
  return (
    <svg class="crown" viewBox="0 0 24 24" aria-label="Yönetici">
      <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor" />
    </svg>
  );
}

export function Avatar({ p }: { p: Pick<PlayerInfo, 'name' | 'color'> }) {
  return (
    <span class="avatar" style={{ '--c': p.color }}>
      {p.name.slice(0, 1).toLocaleUpperCase('tr')}
    </span>
  );
}

export function linkName(k: LinkKind): string {
  return k === 'p2p' ? 'P2P' : k === 'relay' ? 'Aktarım' : 'bağlanıyor';
}

/** Küçük, sessiz bağlantı rozeti; ping güncellemesinde yalnız kendisi çizilir. */
export function LinkBadge({ p }: { p: PlayerInfo }) {
  useLive(p.id);
  const kind = p.connected ? p.link : 'lost';
  let text = p.connected ? linkName(p.link) : 'koptu';
  if (p.connected && p.link !== 'connecting' && p.rtt != null) text += ` · ${p.rtt} ms`;
  return (
    <span class="badge-link" data-kind={kind}>
      <i />
      {text}
    </span>
  );
}

export function QrPaper({ mini }: { mini?: boolean }) {
  const h = useHost();
  return (
    <div class={mini ? 'qr-paper mini' : 'qr-paper'}>
      {h.qrSvg ? <div class="qr" dangerouslySetInnerHTML={{ __html: h.qrSvg }} /> : <div class="qr qr-wait" />}
    </div>
  );
}

export function Toast() {
  const t = useToast();
  // Kaybolurken metin boşalmasın.
  const last = useRef('');
  if (t) last.current = t.text;
  return (
    <div class={t ? 'toast show' : 'toast'} role="status" aria-live="polite">
      {last.current}
    </div>
  );
}

export function NetBar() {
  const h = useHost();
  if (!h.reconnecting) return null;
  return (
    <div class="netbar" role="status">
      <i />
      Sunucuya yeniden bağlanıyor…
    </div>
  );
}

/** Ses açık ama tarayıcı henüz izin vermedi: köşede küçük, sessiz gösterge. İlk tıklama/tuşta kaybolur. */
export function SoundHint() {
  const h = useHost();
  if (!h.settings.sound || h.audioUnlocked) return null;
  return (
    <div class="sound-hint" role="status">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
        <path d="M16.5 9.5l5 5m0-5l-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none" />
      </svg>
      Sesi açmak için tıkla
    </div>
  );
}
