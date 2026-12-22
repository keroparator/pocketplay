// Düz, tek renk SVG ikonlar (currentColor).
import type { PadIcon } from '@pocketplay/protocol';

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

/** Oyunların düğmelere koyabildiği simgeler (protocol PAD_ICONS). */
export const PAD_ICON: Record<PadIcon, () => preact.JSX.Element> = {
  drop: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="ic">
      <path fill="currentColor" d="M12 2.5c3.6 4.6 6.4 8 6.4 11.8a6.4 6.4 0 01-12.8 0C5.6 10.5 8.4 7.1 12 2.5z" />
    </svg>
  ),
  roll: () => (
    <svg {...base} class="ic">
      <path d="M19.5 12a7.5 7.5 0 11-2.7-5.800M17.6 2.5v4.200h-4.200" />
    </svg>
  ),
};
