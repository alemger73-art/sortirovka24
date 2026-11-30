import { Star } from 'lucide-react';
import type { Stars } from '@/lib/directoryReviews';

/** «★ 4,6 · 12 отзывов» — published reviews only; nothing at all when nobody rated yet. */
export default function StarsLine({ stars, kz }: { stars?: Stars | null; kz: boolean }) {
  if (!stars?.count) return null;
  const word = kz ? 'пікір' : stars.count % 10 === 1 && stars.count % 100 !== 11 ? 'отзыв'
    : [2, 3, 4].includes(stars.count % 10) && ![12, 13, 14].includes(stars.count % 100) ? 'отзыва' : 'отзывов';
  return (
    <span className="dmap-stars" aria-label={`${kz ? 'Бағасы' : 'Оценка'} ${stars.rating} ${kz ? '5-тен' : 'из 5'}, ${stars.count} ${word}`}>
      <Star size={14} aria-hidden="true" fill="currentColor" />
      <b>{String(stars.rating).replace('.', ',')}</b>
      <span>· {stars.count} {word}</span>
    </span>
  );
}
