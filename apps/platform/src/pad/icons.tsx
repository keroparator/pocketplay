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
export const IconLeft = () => (
  <svg {...base} class="ic">
    <path d="M15 5l-7 7 7 7" />
  </svg>
);
export const IconRight = () => (
  <svg {...base} class="ic">
    <path d="M9 5l7 7-7 7" />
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
