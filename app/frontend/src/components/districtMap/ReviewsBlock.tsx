import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Star } from 'lucide-react';
import { reviewsApi, type PlaceReviews, type Review } from '@/lib/directoryReviews';
import { ownersApi } from '@/lib/directoryOwners';
import { getAccountToken } from '@/lib/accountApi';

interface Props { placeId: number; kz: boolean; canReply?: boolean }

function when(at: string, kz: boolean): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(kz ? 'kk-KZ' : 'ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** The owner's answer under a review; the confirmed owner can write or change it. */
function Reply({ review, canReply, kz }: { review: Review; canReply: boolean; kz: boolean }) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const [reply, setReply] = useState(review.reply || '');
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  async function save() {
    try { const r = await ownersApi.reply(review.id, draft || ''); setReply(r.reply || ''); setDraft(null); setError(''); }
    catch (e) { setError((e as Error).message); }
  }
  return (
    <>
      {reply && draft === null && <div className="dmap-reply"><b>{say('Ответ владельца', 'Иесінің жауабы')}</b><p>{reply}</p></div>}
      {canReply && draft === null && <button type="button" className="dmap-link" onClick={() => setDraft(reply)}>{reply ? say('Изменить ответ', 'Жауапты өзгерту') : say('Ответить', 'Жауап беру')}</button>}
      {draft !== null && (
        <div className="dmap-review-form">
          <textarea rows={2} maxLength={1000} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={say('Ответ владельца', 'Иесінің жауабы')} />
          {error && <p className="dmap-error" role="alert">{error}</p>}
          <div className="dmap-review-buttons"><button type="button" className="dmap-solid" onClick={() => void save()}>{say('Ответить', 'Жауап беру')}</button>
            <button type="button" className="dmap-ghost" onClick={() => setDraft(null)}>{say('Отмена', 'Бас тарту')}</button></div>
        </div>
      )}
    </>
  );
}

function StarPicker({ value, onChange, kz }: { value: number; onChange: (v: number) => void; kz: boolean }) {
  return (
    <div className="dmap-starpick" role="radiogroup" aria-label={kz ? 'Бағаңыз' : 'Ваша оценка'}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} ${kz ? 'жұлдыз' : n === 1 ? 'звезда' : n < 5 ? 'звезды' : 'звёзд'}`} onClick={() => onChange(n)}>
          <Star size={28} aria-hidden="true" fill={n <= value ? 'currentColor' : 'none'} />
        </button>
      ))}
    </div>
  );
}

/** Reviews of one place: what residents say, and «Оставить отзыв» — it shows after the owner checks it. */
export default function ReviewsBlock({ placeId, kz, canReply = false }: Props) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const location = useLocation();
  const [data, setData] = useState<PlaceReviews | null>(null);
  const [failed, setFailed] = useState(false);
  const [writing, setWriting] = useState(false);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const signedIn = Boolean(getAccountToken());

  useEffect(() => {
    let live = true;
    setData(null); setFailed(false); setWriting(false); setSent(false); setError('');
    reviewsApi.place(placeId).then((d) => { if (live) setData(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [placeId]);

  async function send() {
    if (!rating) return setError(say('Поставьте звёзды — от 1 до 5', '1-ден 5-ке дейін жұлдыз қойыңыз'));
    setBusy(true); setError('');
    try {
      await reviewsApi.write(placeId, rating, text);
      setSent(true); setWriting(false);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }

  const login = `/account?redirect=${encodeURIComponent(location.pathname + location.search)}`;
  const pending = sent || data?.mine?.status === 'pending';
  return (
    <section className="dmap-reviews" aria-label={say('Отзывы', 'Пікірлер')}>
      <h3>{say('Отзывы', 'Пікірлер')}{data?.count ? <span> · {data.count}</span> : null}</h3>
      {failed && <p className="dmap-muted">{say('Отзывы не загрузились', 'Пікірлер жүктелмеді')}</p>}
      {data && !data.count && !pending && <p className="dmap-muted">{say('Отзывов пока нет — будьте первым', 'Әзірге пікір жоқ — бірінші болыңыз')}</p>}
      {data?.items.map((r, i) => (
        <article key={i} className="dmap-review">
          <header><b>{r.author}</b><span className="dmap-review-stars" aria-label={`${r.rating} ${say('из 5', '5-тен')}`}>{'★'.repeat(r.rating)}<i>{'★'.repeat(5 - r.rating)}</i></span></header>
          {r.text && <p>{r.text}</p>}
          <small>{when(r.at, kz)}</small>
          <Reply review={r} canReply={canReply} kz={kz} />
        </article>
      ))}
      {pending && <p className="dmap-note">{say('Спасибо! Ваш отзыв на проверке — появится после модерации.', 'Рақмет! Пікіріңіз тексерілуде — модерациядан кейін шығады.')}</p>}
      {!writing && !sent && (signedIn
        ? <button type="button" className="dmap-ghost" onClick={() => { setWriting(true); setRating(data?.mine?.rating || 0); setText(data?.mine?.text || ''); }}>
            {data?.mine ? say('Изменить свой отзыв', 'Пікіріңізді өзгерту') : say('Оставить отзыв', 'Пікір қалдыру')}</button>
        : <Link className="dmap-ghost" to={login}>{say('Войдите, чтобы оставить отзыв', 'Пікір қалдыру үшін кіріңіз')}</Link>)}
      {writing && (
        <div className="dmap-review-form">
          <StarPicker value={rating} onChange={setRating} kz={kz} />
          <textarea value={text} maxLength={1000} rows={3} onChange={(e) => setText(e.target.value)}
            aria-label={say('Текст отзыва', 'Пікір мәтіні')} placeholder={say('Что понравилось или нет? Без телефонов и ссылок.', 'Не ұнады, не ұнамады? Телефонсыз және сілтемесіз.')} />
          {error && <p className="dmap-error" role="alert">{error}{/телефон/i.test(error) && <> <Link to="/cabinet">{say('Открыть кабинет', 'Кабинетті ашу')}</Link></>}</p>}
          <div className="dmap-review-buttons">
            <button type="button" className="dmap-solid" disabled={busy} onClick={() => void send()}>{say('Отправить', 'Жіберу')}</button>
            <button type="button" className="dmap-ghost" onClick={() => { setWriting(false); setError(''); }}>{say('Отмена', 'Бас тарту')}</button>
          </div>
        </div>
      )}
    </section>
  );
}
