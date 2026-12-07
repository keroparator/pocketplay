// Mağazaya abonelik: yapısal değişiklikte tüm görünüm, canlı veride yalnız ilgili bileşen çizilir.
import { useEffect, useReducer } from 'preact/hooks';
import { host, liveOf, onLive, structure, toastChannel } from './host-state';

const bump = (n: number) => n + 1;

export function useHost() {
  const [, force] = useReducer(bump, 0);
  useEffect(() => structure.on(() => force(0)), []);
  return host;
}

export function useToast() {
  const [, force] = useReducer(bump, 0);
  useEffect(() => toastChannel.on(() => force(0)), []);
  return host.toast;
}

/** Bir oyuncunun sık değişen verisi (ping örnekleri, dokunuşlar, cihaz). */
export function useLive(pid: string) {
  const [, force] = useReducer(bump, 0);
  useEffect(() => onLive(pid, () => force(0)), [pid]);
  return liveOf(pid);
}
