// Mağazaya abonelik: yapısal değişiklikte tüm görünüm, canlı veride yalnız ilgili bileşen çizilir.
// useLayoutEffect: abonelik çizimle aynı anda kurulur. useEffect bir kare geç kalıyor, o arada gelen
// değişiklik (ör. oda kodu) kaçıyordu.
import { useLayoutEffect, useReducer } from 'preact/hooks';
import { host, liveOf, onLive, structure, toastChannel } from './host-state';

const bump = (n: number) => n + 1;

export function useHost() {
  const [, force] = useReducer(bump, 0);
  useLayoutEffect(() => structure.on(() => force(0)), []);
  return host;
}

export function useToast() {
  const [, force] = useReducer(bump, 0);
  useLayoutEffect(() => toastChannel.on(() => force(0)), []);
  return host.toast;
}

/** Bir oyuncunun sık değişen verisi (ping örnekleri, dokunuşlar, cihaz). */
export function useLive(pid: string) {
  const [, force] = useReducer(bump, 0);
  useLayoutEffect(() => onLive(pid, () => force(0)), [pid]);
  return liveOf(pid);
}
