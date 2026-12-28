/**
 * A contest entry opened to the full screen: whole photos (swipe, arrows, dots), title, street, story, place and voting.
 * A tap on the photo hides everything else, so it can be looked at and pinch-zoomed.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Trophy, X } from 'lucide-react';
import { photoUrl, type PublicEntry } from '@/lib/contest';

type Props = {
  entry: PublicEntry;
  nomination: string;
  startAt: number;
  say: (ru: string, kz: string) => string;
  onClose: () => void;
  /** Votes, sharing and the vote button — the same as on the card. */
  children: React.ReactNode;
};

export default function ContestEntryView({ entry, nomination, startAt, say, onClose, children }: Props) {
  const [at, setAt] = useState(Math.min(startAt, entry.photos.length - 1));
  const [bare, setBare] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const last = entry.photos.length - 1;

  const show = useCallback((index: number, behavior: ScrollBehavior = 'smooth') => {
    const strip = stripRef.current;
    strip?.scrollTo({ left: Math.max(0, Math.min(index, last)) * strip.clientWidth, behavior });
  }, [last]);

  // Opens on the tapped photo; the page behind stays where it was and gets the focus back.
  const first = useRef(at);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    show(first.current, 'instant');
    rootRef.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = overflow; opener?.focus({ preventScroll: true }); };
  }, [show]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') onClose();
    if (e.key === 'ArrowRight') show(at + 1);
    if (e.key === 'ArrowLeft') show(at - 1);
    if (e.key !== 'Tab') return;
    const buttons = rootRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled)');
    const edge = e.shiftKey ? buttons?.[0] : buttons?.[buttons.length - 1];
    if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? buttons?.[buttons.length - 1] : buttons?.[0])?.focus(); }
  }

  return createPortal(
    <div ref={rootRef} className={`kn-view${bare ? ' is-bare' : ''}`} role="dialog" aria-modal="true" aria-label={entry.title} tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="kn-view-stage">
        <div className="kn-view-strip" ref={stripRef} onClick={() => setBare((b) => !b)}
          onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
          {entry.photos.map((p, i) => (
            <img key={p} src={photoUrl(p)} decoding="async" alt={say(`${entry.title}, фото ${i + 1}`, `${entry.title}, ${i + 1}-фото`)} />
          ))}
        </div>
        {at > 0 && <button type="button" className="kn-view-arrow is-prev" onClick={() => show(at - 1)} aria-label={say('Предыдущее фото', 'Алдыңғы фото')}><ChevronLeft size={26} /></button>}
        {at < last && <button type="button" className="kn-view-arrow is-next" onClick={() => show(at + 1)} aria-label={say('Следующее фото', 'Келесі фото')}><ChevronRight size={26} /></button>}
        {last > 0 && <span className="kn-view-count">{at + 1} / {last + 1}</span>}
      </div>
      <button type="button" className="kn-view-close" onClick={onClose} aria-label={say('Закрыть', 'Жабу')}><X size={24} /></button>
      <div className="kn-view-info">
        <p className="kn-view-meta">
          {entry.place && <span className={`kn-medal is-${Math.min(entry.place, 4)}`}><Trophy size={14} />{say(`${entry.place} место`, `${entry.place} орын`)}</span>}
          <span>{nomination}</span>
        </p>
        <h3>{entry.title}</h3>
        <p className="kn-street">{entry.street}</p>
        {entry.about && <p className="kn-about">{entry.about}</p>}
        <div className="kn-card-foot">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
