// Ortak küçük bileşenler: logo, avatar, taç, bağlantı rozeti, QR kâğıdı, konsol ikonları, tuş rehberi.
import type { ComponentChildren } from 'preact';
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

export function IconQr() {
  return (
    <svg class="sys-ic" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M3 3h7v7H3V3zm2 2v3h3V5H5zm9-2h7v7h-7V3zm2 2v3h3V5h-3zM3 14h7v7H3v-7zm2 2v3h3v-3H5zm11-2h2v2h-2v-2zm-2 2h2v2h-2v-2zm4 0h3v2h-3v-2zm-4 3h2v2h-2v-2zm3 0h4v2h-4v-2z"
        fill="currentColor"
      />
    </svg>
  );
}

export function IconWifi() {
  return (
    <svg class="sys-ic" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M2.5 8.8a15 15 0 0 1 19 0M6 12.5a10 10 0 0 1 12 0M9.5 16.2a5 5 0 0 1 5 0"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        fill="none"
      />
      <circle cx="12" cy="19.5" r="1.6" fill="currentColor" />
    </svg>
  );
}

export function IconGear() {
  return (
    <svg class="sys-ic" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="2.1" fill="none" />
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
        fill="none"
      />
    </svg>
  );
}

export function IconDpad() {
  return (
    <svg class="hint-ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z" fill="currentColor" />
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

export interface KeyHintItem {
  glyph: 'dpad' | 'a' | 'b' | 'up' | 'down' | 'lr' | 'gear';
  label: string;
}

/** Konsol tarzı alt tuş rehberi: solda görsel tuşlar, sağda isteğe bağlı durum. */
export function KeyHints({ items, right }: { items: KeyHintItem[]; right?: ComponentChildren }) {
  return (
    <footer class="legend">
      <div class="legend-keys">
        {items.map((it) => (
          <span class="kitem" key={it.glyph + it.label}>
            {it.glyph === 'dpad' ? (
              <IconDpad />
            ) : it.glyph === 'gear' ? (
              <IconGear />
            ) : (
              <kbd class={`kglyph ${it.glyph}`}>
                {it.glyph === 'a'
                  ? 'A'
                  : it.glyph === 'b'
                    ? 'B'
                    : it.glyph === 'up'
                      ? '↑'
                      : it.glyph === 'down'
                        ? '↓'
                        : '←→'}
              </kbd>
            )}
            <span>{it.label}</span>
          </span>
        ))}
      </div>
      {right && <div class="legend-right">{right}</div>}
    </footer>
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
