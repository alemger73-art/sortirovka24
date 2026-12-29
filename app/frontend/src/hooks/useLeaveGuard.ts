/** Unsaved changes: links, the phone's «назад» and closing the tab ask first. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export function useLeaveGuard(dirty: boolean) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  /** Where the person was going; `null` — nobody is leaving. */
  const [target, setTarget] = useState<string | null>(null);
  const armed = useRef(false);
  const here = `${pathname}${search}`;

  useEffect(() => {
    if (!dirty) {
      if (armed.current) { armed.current = false; navigate(-1); } // saved: the extra entry is not needed any more
      return;
    }
    // One extra entry of the same page: «назад» lands on it, and the form is still here to ask.
    if (!armed.current) { armed.current = true; navigate(here, { state: { guard: true } }); }
    const back = () => { navigate(here, { state: { guard: true } }); setTarget('back'); };
    const link = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href], [data-leads-to]');
      const href = a?.getAttribute('href') ?? a?.getAttribute('data-leads-to');
      if (!href?.startsWith('/') || a?.getAttribute('target') === '_blank') return;
      e.preventDefault(); e.stopPropagation(); setTarget(href);
    };
    const close = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('popstate', back);
    document.addEventListener('click', link, true);
    window.addEventListener('beforeunload', close);
    return () => { window.removeEventListener('popstate', back); document.removeEventListener('click', link, true); window.removeEventListener('beforeunload', close); };
  }, [dirty, here, navigate]);

  /** Really go: past the extra entry when the person pressed «назад». */
  const leave = useCallback(() => {
    const to = target;
    setTarget(null);
    if (to && to !== 'back') navigate(to);
    else if ((window.history.state?.idx ?? 0) > 1) navigate(armed.current ? -2 : -1);
    else navigate('/cabinet', { replace: true });
  }, [navigate, target]);

  return { asking: target !== null, ask: () => setTarget('back'), stay: () => setTarget(null), leave };
}
