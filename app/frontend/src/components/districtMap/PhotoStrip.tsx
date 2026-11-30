import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Camera, X } from 'lucide-react';
import { photosApi } from '@/lib/directoryExtras';
import { httpsLink } from '@/lib/directoryContent';
import { getAccountToken } from '@/lib/accountApi';
import { shrinkPhoto } from '@/lib/imageShrink';

/** Photos of a place in a row; a tap opens one big; a resident can add a photo — it shows after the owner checks it. */
export default function PhotoStrip({ placeId, mainPhoto, kz }: { placeId: number; mainPhoto?: string; kz: boolean }) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const location = useLocation();
  const [photos, setPhotos] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true; setNote('');
    const main = httpsLink(mainPhoto);
    setPhotos(main ? [main] : []);
    photosApi.ofPlace(placeId).then((r) => { if (live) setPhotos([...new Set([...(main ? [main] : []), ...r.items])]); }).catch(() => { /* photos are a bonus */ });
    return () => { live = false; };
  }, [placeId, mainPhoto]);

  async function add(file?: File) {
    if (!file) return;
    setBusy(true); setNote('');
    try { await photosApi.add(placeId, await shrinkPhoto(file)); setNote(say('Спасибо! Фото появится после проверки.', 'Рақмет! Фото тексерілген соң шығады.')); }
    catch (e) { setNote((e as Error).message); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  }
  const signedIn = Boolean(getAccountToken());
  return (
    <section className="dmap-photos" aria-label={say('Фото', 'Фото')}>
      <div className="dmap-photo-row">
        {photos.map((src) => (
          <button key={src} type="button" onClick={() => setOpen(src)} aria-label={say('Открыть фото', 'Фотоны ашу')}>
            <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.parentElement!.style.display = 'none'; }} />
          </button>
        ))}
        {signedIn
          ? <button type="button" className="dmap-photo-add" disabled={busy} onClick={() => input.current?.click()}><Camera size={20} aria-hidden="true" /><span>{busy ? say('Отправляем…', 'Жіберілуде…') : say('Добавить фото', 'Фото қосу')}</span></button>
          : <Link className="dmap-photo-add" to={`/account?redirect=${encodeURIComponent(location.pathname + location.search)}`}><Camera size={20} aria-hidden="true" /><span>{say('Добавить фото', 'Фото қосу')}</span></Link>}
      </div>
      <input ref={input} type="file" accept="image/*" hidden aria-label={say('Фото места', 'Орын фотосы')} onChange={(e) => void add(e.target.files?.[0])} />
      {note && <p className="dmap-note">{note}</p>}
      {open && (
        <div className="dmap-lightbox" role="dialog" aria-label={say('Фото', 'Фото')} onClick={() => setOpen(null)}>
          <button type="button" className="dmap-icon" aria-label={say('Закрыть фото', 'Фотоны жабу')}><X size={20} /></button>
          <img src={open} alt="" referrerPolicy="no-referrer" />
        </div>
      )}
    </section>
  );
}
