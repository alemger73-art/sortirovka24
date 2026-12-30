import { Bookmark } from 'lucide-react';
import { useSay } from '@/hooks/useSay';
import { track } from '@/lib/analytics';
import { toggleNewsBookmark, useNewsBookmarks } from '@/lib/newsBookmarks';

export default function BookmarkButton({ slug, className = 'ac-icon' }: { slug: string; className?: string }) {
  const say = useSay();
  const on = useNewsBookmarks().includes(slug);
  return (
    <button type="button" className={className} aria-pressed={on} data-testid="news-bookmark"
      aria-label={on ? say('Убрать из избранного', 'Таңдаулыдан алу') : say('Сохранить новость', 'Жаңалықты сақтау')}
      onClick={() => { toggleNewsBookmark(slug); track('useful_save', { card: slug, on: !on }); }}>
      <Bookmark aria-hidden="true" />
    </button>
  );
}
