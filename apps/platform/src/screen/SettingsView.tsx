// Ayarlar (üst bardaki Ayarlar ikonu): yönetici ortak kumandayla gezer.
// ↑↓ satır, ← → değer, A değiştir, B menüye dön. Değerler bu tarayıcıda saklanır (host-state).
import type { Settings } from '@pocketplay/protocol';
import { connected, host, SETTING_ROWS, SETTING_VALUES, type SettingKey } from './host-state';
import { useHost } from './hooks';
import { Crown, KeyHints, Logo } from './ui';

const ROWS: Record<SettingKey, { title: string; desc: string; labels: [string, string] }> = {
  quality: {
    title: 'Grafik kalitesi',
    desc: 'Düşük, zayıf bilgisayar ve TV’de oyunu akıcı tutar',
    labels: ['Yüksek', 'Düşük'],
  },
  sound: { title: 'Ses', desc: 'Oyun sesleri ve müzik ana ekrandan çalar', labels: ['Açık', 'Kapalı'] },
  vibration: { title: 'Titreşim', desc: 'Telefonlarda tuş ve oyun titreşimi', labels: ['Açık', 'Kapalı'] },
};

export function SettingsView() {
  const h = useHost();
  const admin = connected().find((p) => p.admin);
  return (
    <div class="settings">
      <div class="lobby-glow" aria-hidden="true" />
      <header class="settings-head">
        <Logo small />
        <h1>Ayarlar</h1>
      </header>

      <ul class="setting-list" role="listbox" aria-label="Ayarlar">
        {SETTING_ROWS.map((key, i) => {
          const row = ROWS[key];
          const values = SETTING_VALUES[key] as readonly Settings[SettingKey][];
          const sel = i === h.settingsRow;
          return (
            <li key={key} class={sel ? 'setting sel' : 'setting'} data-key={key} aria-selected={sel}>
              <div class="setting-text">
                <h2>{row.title}</h2>
                <p>{row.desc}</p>
              </div>
              <div class="seg">
                {values.map((v, j) => (
                  <span key={j} class={host.settings[key] === v ? 'seg-opt on' : 'seg-opt'}>
                    {row.labels[j]}
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      <KeyHints
        items={[
          { glyph: 'dpad', label: 'Seç' },
          { glyph: 'a', label: 'Değiştir' },
          { glyph: 'b', label: 'Menüye dön' },
        ]}
        right={
          admin ? (
            <span class="status-admin">
              <Crown /> <b>{admin.name}</b> değiştiriyor
            </span>
          ) : (
            <span class="status-admin">Yönetici bekleniyor</span>
          )
        }
      />
    </div>
  );
}
