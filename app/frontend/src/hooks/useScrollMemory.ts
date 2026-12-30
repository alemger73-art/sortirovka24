/** Every tab remembers where it was scrolled: «назад» and a tab press bring the reader back, a plain link opens the top. */
import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const positions = new Map<string, number>();
const RESTORE_MS = 1500;

export function useScrollMemory(key: string): void {
  const type = useNavigationType();
  const { state } = useLocation();
  const returning = type === 'POP' || (state as { tab?: boolean } | null)?.tab === true;

  useLayoutEffect(() => {
    const target = returning ? positions.get(key) ?? 0 : 0;
    window.scrollTo(0, target);
    if (!target) return;
    // Lists are still loading: keep trying until the page is long enough or the reader takes over.
    const until = performance.now() + RESTORE_MS;
    let raf = 0;
    const settle = () => {
      if (Math.abs(window.scrollY - target) < 2 || performance.now() > until) return;
      window.scrollTo(0, target);
      raf = requestAnimationFrame(settle);
    };
    raf = requestAnimationFrame(settle);
    const stop = () => cancelAnimationFrame(raf);
    window.addEventListener('touchstart', stop, { passive: true, once: true });
    window.addEventListener('wheel', stop, { passive: true, once: true });
    return () => { stop(); window.removeEventListener('touchstart', stop); window.removeEventListener('wheel', stop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the page opens
  }, [key]);

  // Layout effect: the next page scrolls itself up as it opens, and that must not be remembered as the place of this one.
  useLayoutEffect(() => {
    const remember = () => positions.set(key, window.scrollY);
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [key]);
}
