import type { JSX } from 'preact';
import type { PadIcon } from '@pocketplay/protocol';
// Düz, tek renk SVG ikonlar (currentColor).
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2.6,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'aria-hidden': true,
} as const;

export const IconCrown = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" class="ic">
    <path fill="currentColor" d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5L3 7z" />
  </svg>
);
export const IconClose = () => (
  <svg {...base} class="ic">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const IconCheck = () => (
  <svg {...base} class="ic">
    <path d="M5 12.5l4.5 4.5L19 7" />
  </svg>
);
export const IconUsers = () => (
  <svg {...base} class="ic">
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
    <path d="M16 4.8a3.5 3.5 0 010 6.4M18.5 14.8c1.5.8 2.6 2.5 3 5.2" />
  </svg>
);
export const IconPause = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" class="ic">
    <rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" />
    <rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" />
  </svg>
);
export const IconRotate = () => (
  <svg {...base} class="ic">
    <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
    <path d="M20.5 9.5a9 9 0 01-2 10.5M18.5 20h-3v-3" />
  </svg>
);

// Ortak kumandanın A/B ikonları (oyun PadIcon adıyla seçer). Düz, tek renk dolgu.
export const PAD_ICONS: Record<PadIcon, () => JSX.Element> = {
  rocket: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="ic">
      <path
        fill="currentColor"
        fill-rule="evenodd"
        d="M12 1.5c3.3 2.4 4.8 6 4.8 10.2V16H7.2v-4.3C7.2 7.5 8.7 3.9 12 1.5zM12 6.6a2 2 0 100 4 2 2 0 000-4z"
      />
      <path fill="currentColor" d="M7 11.8L3.8 15.4v3.4l3.4-1.6zM17 11.8l3.2 3.6v3.4l-3.4-1.6zM9.6 17.4h4.8L12 22.5z" />
    </svg>
  ),
  shield: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="ic">
      <path fill="currentColor" d="M12 1.8l8.5 3.2v6.2c0 5.3-3.7 9.4-8.5 11.3-4.8-1.9-8.5-6-8.5-11.3V5z" />
    </svg>
  ),
  turbo: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="ic">
      <path fill="currentColor" d="M13.6 1.5L3.8 14h6.4l-1.4 8.5L19.2 9.6h-6.6z" />
    </svg>
  ),
  brake: () => (
    <svg {...base} class="ic">
      <circle cx="12" cy="12" r="6" />
      <path d="M4.8 5.8a9.6 9.6 0 000 12.4M19.2 5.8a9.6 9.6 0 010 12.4" />
      <path d="M12 9v3.2" />
      <circle cx="12" cy="15" r="0.4" fill="currentColor" />
    </svg>
  ),
};
