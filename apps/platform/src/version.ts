// Sürüm kontrolü: yeni yayından sonra önbellekten eski dosyayla açılan sayfa,
// sunucudaki version.json farklıysa kendini yeniler. Geliştirmede (dev) kapalı.

export const BUILD = __BUILD__;

/** Sunucudaki sürüm farklıysa true. Ağ hatasında false. */
export async function isOutdated(): Promise<boolean> {
  if (BUILD === 'dev') return false;
  try {
    const res = await fetch('/version.json', { cache: 'no-store' });
    if (!res.ok) return false;
    const v = (await res.json()) as { build?: string };
    return !!v.build && v.build !== BUILD;
  } catch {
    return false;
  }
}

/**
 * Periyodik ve sayfa görünür olunca kontrol eder. Eski sürümse canReload() true olduğu
 * ilk anda sayfayı yeniler (ör. ana ekran yalnız lobideyken, telefon oyun dışındayken).
 */
export function watchVersion(canReload: () => boolean, everyMs = 5 * 60_000) {
  if (BUILD === 'dev') return;
  let outdated = false;
  const check = async () => {
    if (!outdated) outdated = await isOutdated();
    if (outdated && canReload()) location.reload();
  };
  setInterval(check, everyMs);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
  // Faz değişimlerinde çağrılsın diye dışarı açılır.
  return () => {
    if (outdated && canReload()) location.reload();
  };
}
