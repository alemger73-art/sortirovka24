/** Picture of a card. Covers are often posters with text: their picture without the text lies in /useful/thumb; without it the poster is shown whole. */
import { useState } from 'react';
import type { UsefulTeaser } from '@/lib/useful';

/** Posters and square drawings are narrower than this and are shown whole, not cut to the frame. */
const WHOLE_BELOW = 1.2;

export default function NewsPhoto({ item, className }: { item: Pick<UsefulTeaser, 'slug' | 'image_url'>; className: string }) {
  const [src, setSrc] = useState<string | null>(item.image_url ? `/useful/thumb/${item.slug}.webp` : null);
  const [poster, setPoster] = useState(false);
  if (!src) return null;
  return (
    <span className={`${className}${poster ? ' is-poster' : ''}`}>
      <img src={src} alt="" loading="lazy" decoding="async"
        onLoad={(e) => setPoster(e.currentTarget.naturalWidth < e.currentTarget.naturalHeight * WHOLE_BELOW)}
        onError={() => setSrc(src === item.image_url ? null : item.image_url)} />
    </span>
  );
}
