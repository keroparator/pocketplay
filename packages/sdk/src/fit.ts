// Tek satırlık yazı (oyuncu adı) kutusuna sığmazsa kırpılmaz, sığana kadar küçülür.
// Öğeye `data-fit` yazmak yeter; sayfa başına bir kez `autoFit()` çağrılır. Kutunun eni yazıdan değil
// yerleşimden gelmeli (grid sütunu, `flex: 1`) ve öğede `overflow: hidden; white-space: nowrap` olmalı.

export function autoFit(root: HTMLElement = document.body) {
  const live = new Set<HTMLElement>();

  const fit = (e: HTMLElement) => {
    e.style.fontSize = '';
    const have = e.clientWidth;
    const need = e.scrollWidth;
    // Gizliyken en 0'dır; görününce ResizeObserver yeniden çağırır.
    if (!have || need <= have) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    let size = ((parseFloat(getComputedStyle(e).fontSize) / rem) * have) / need;
    // Harf enleri tam piksele yuvarlanabilir: oranla bulunan boy yetmezse azar azar küçült.
    for (let i = 0; i < 12; i++, size *= 0.97) {
      e.style.fontSize = `${size.toFixed(3)}rem`;
      if (e.scrollWidth <= e.clientWidth) break;
    }
  };
  const fitAll = () => live.forEach(fit);

  const resized = new Set<HTMLElement>();
  const sizes = new ResizeObserver((list) => {
    if (!resized.size) requestAnimationFrame(() => (resized.forEach(fit), resized.clear()));
    for (const r of list) resized.add(r.target as HTMLElement);
  });
  const add = (e: HTMLElement) => {
    if (live.has(e)) return;
    live.add(e);
    sizes.observe(e);
    fit(e);
  };
  const drop = (e: HTMLElement) => {
    if (e.isConnected || !live.delete(e)) return;
    sizes.unobserve(e);
  };
  const each = (n: Node, fn: (e: HTMLElement) => void) => {
    if (!(n instanceof HTMLElement)) return;
    if (n.dataset.fit != null) fn(n);
    if (n.childElementCount) n.querySelectorAll<HTMLElement>('[data-fit]').forEach(fn);
  };

  new MutationObserver((list) => {
    for (const m of list) {
      m.removedNodes.forEach((n) => each(n, drop));
      m.addedNodes.forEach((n) => each(n, add));
      // Yazı değişti (textContent ya da metin düğümü).
      const box = (m.target instanceof HTMLElement ? m.target : m.target.parentElement)?.closest<HTMLElement>('[data-fit]');
      if (box && live.has(box)) fit(box);
    }
  }).observe(root, { childList: true, characterData: true, subtree: true });
  each(root, add);
  // Yazı tipi sonradan gelirse en değişir.
  void document.fonts.ready.then(fitAll);
  addEventListener('resize', fitAll);
}
