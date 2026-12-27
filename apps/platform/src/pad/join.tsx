// Katılma ekranları: PIN, isim, son durum mesajları.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { NAME_MAX } from '@pocketplay/protocol';
import {
  clearNameError,
  clearPinError,
  goPin,
  join,
  submitPin,
  type Snap,
} from './session';

export const Brand = () => (
  <div class="brand">
    Pocket<b>Play</b>
  </div>
);

export function PinScreen({ s }: { s: Snap }) {
  const [code, setCode] = useState('');
  const [focused, setFocused] = useState(false);
  const [shake, setShake] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Başarısız denemede kutuları salla, sonra temizle.
  useEffect(() => {
    if (!s.pinTry) return;
    setShake(true);
    const t = setTimeout(() => {
      setShake(false);
      setCode('');
    }, 420);
    return () => clearTimeout(t);
  }, [s.pinTry]);

  useEffect(() => input.current?.focus(), []);

  const onInput = (e: Event) => {
    const el = e.currentTarget as HTMLInputElement;
    const v = el.value.replace(/\D/g, '').slice(0, 4);
    el.value = v;
    setCode(v);
    clearPinError();
    if (v.length === 4) void submitPin(v);
  };

  return (
    <main class="screen join">
      <Brand />
      <div class="join-body">
        <h1 class="join-title">Ana ekrandaki 4 haneli kodu yaz</h1>
        <label class={`pin ${shake ? 'shake' : ''} ${s.pinError ? 'bad' : ''}`}>
          <input
            ref={input}
            class="pin-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            maxLength={4}
            value={code}
            aria-label="Oda kodu"
            onInput={onInput}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              class={`pin-box ${code[i] ? 'filled' : ''} ${focused && i === Math.min(code.length, 3) ? 'active' : ''}`}
            >
              {code[i] ?? ''}
            </span>
          ))}
        </label>
        <p class={`join-msg ${s.pinError ? 'err' : ''}`} role="status">
          {s.checking ? 'Oda aranıyor…' : s.pinError || 'QR kodu okutarak da katılabilirsin'}
        </p>
      </div>
    </main>
  );
}

export function NameScreen({ s }: { s: Snap }) {
  const [name, setName] = useState(s.name);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (s.nameError) input.current?.focus();
  }, [s.nameError]);

  const submit = (e: Event) => {
    e.preventDefault();
    if (!name.trim()) {
      input.current?.focus();
      return;
    }
    void join(name);
  };

  return (
    <main class="screen join">
      <Brand />
      <form class="join-body" onSubmit={submit}>
        <div class="room-line">
          <span>
            Oda <b>{s.code}</b>
          </span>
          <button type="button" class="link-btn" onClick={() => goPin()}>
            Kodu değiştir
          </button>
        </div>
        <label class="field">
          <span class="field-label">Adın</span>
          <input
            ref={input}
            class={`text-input ${s.nameError ? 'bad' : ''}`}
            maxLength={NAME_MAX}
            autoComplete="nickname"
            enterKeyHint="go"
            placeholder="Adını yaz"
            value={name}
            onInput={(e) => {
              setName((e.currentTarget as HTMLInputElement).value);
              clearNameError();
            }}
          />
        </label>
        <p class={`join-msg ${s.nameError ? 'err' : ''}`} role="status">
          {s.nameError || ' '}
        </p>
        <button class="btn primary big" type="submit" disabled={s.checking}>
          {s.checking ? 'Bakılıyor…' : 'Katıl'}
        </button>
      </form>
    </main>
  );
}

export function MessageScreen({ title, text, children }: { title: string; text: string; children?: ComponentChildren }) {
  return (
    <main class="screen join">
      <Brand />
      <div class="join-body msg">
        <h1 class="join-title">{title}</h1>
        <p class="join-text">{text}</p>
        <div class="msg-actions">{children}</div>
      </div>
    </main>
  );
}
