import { useEffect, useState } from 'react';

const query = () => window.matchMedia('(min-width: 1024px)');

/** A computer screen: from this width the pages of styles/desktop.css spread out and lists show more. */
export function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => query().matches);
  useEffect(() => {
    const media = query();
    const change = () => setWide(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return wide;
}
