/** /zhelaniya — «Карта желаний 2027»: pick wishes, they fly together into one big picture to keep and share. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, Loader2, Pencil, Share2, Sparkles, Trash2, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { useLanguage } from '@/contexts/LanguageContext';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { getAccountToken } from '@/lib/accountApi';
import { track } from '@/lib/analytics';
import { openAuthPrompt } from '@/lib/localAuth';
import { KINDS, MAX_WISHES, readDraft, THEMES, themeImage, wishesApi, wishIcon, writeDraft, type Wish, type WishMap } from '@/lib/wishes';
import { PICTURE, preparePicture } from '@/lib/wishPicture';
import '@/styles/wishes.css';

const EMPTY: WishMap = { name: '', theme: 'rails', wishes: [] };
const FILE = 'karta-zhelaniy-2027.jpg';

function Editor({ start, onReady }: { start: WishMap; onReady: (map: WishMap) => void }) {
  const say = useSay();
  const { lang } = useLanguage();
  const [map, setMap] = useState(start);
  const { wishes } = map;
  const setWishes = (next: Wish[]) => setMap({ ...map, wishes: next });
  const toggle = (kind: string) => {
    if (wishes.some((w) => w.kind === kind)) setWishes(wishes.filter((w) => w.kind !== kind));
    else if (wishes.length >= MAX_WISHES) toast.error(say(`Можно выбрать до ${MAX_WISHES} желаний`, `${MAX_WISHES} тілекке дейін таңдауға болады`));
    else setWishes([...wishes, { kind, text: KINDS[kind][lang === 'kz' ? 1 : 0] }]);
  };
  const ready = wishes.length > 0 && wishes.every((w) => w.text.trim().length > 1);
  return (
    <form className="ws-edit" onSubmit={(e) => { e.preventDefault(); if (ready) onReady({ ...map, name: map.name.trim(), wishes: wishes.map((w) => ({ ...w, text: w.text.trim() })) }); }}>
      <fieldset>
        <legend>{say('Чего вы хотите в 2027 году?', '2027 жылы не қалайсыз?')}</legend>
        <div className="ws-kinds">
          {Object.entries(KINDS).map(([kind, [ru, kz, light, dark]]) => {
            const on = wishes.some((w) => w.kind === kind);
            return (
              <button key={kind} type="button" className="ws-kind" aria-pressed={on} onClick={() => toggle(kind)} style={{ background: `linear-gradient(160deg, ${light}, ${dark})` }}>
                <img src={wishIcon(kind)} alt="" width={64} height={64} /><span>{say(ru, kz)}</span>
                {on && <i aria-hidden="true"><Check /></i>}
              </button>
            );
          })}
        </div>
      </fieldset>
      {wishes.length > 0 && (
        <fieldset>
          <legend>{say('Напишите своими словами', 'Өз сөзіңізбен жазыңыз')}</legend>
          <ul className="ws-words">
            {wishes.map((w) => (
              <li key={w.kind}>
                <img src={wishIcon(w.kind)} alt="" width={36} height={36} />
                <input value={w.text} maxLength={48} aria-label={say(KINDS[w.kind][0], KINDS[w.kind][1])} onChange={(e) => setWishes(wishes.map((x) => (x === w ? { ...w, text: e.target.value } : x)))} />
                <button type="button" onClick={() => toggle(w.kind)} aria-label={say(`Убрать: ${w.text}`, `Алып тастау: ${w.text}`)}><X aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <label className="ws-name">{say('Ваше имя на карте (можно не писать)', 'Картадағы атыңыз (жазбауға да болады)')}
        <input value={map.name} maxLength={24} autoComplete="given-name" onChange={(e) => setMap({ ...map, name: e.target.value })} />
      </label>
      <fieldset>
        <legend>{say('Фон', 'Фон')}</legend>
        <div className="ws-themes">
          {THEMES.map(([id, ru, kz]) => (
            <button key={id} type="button" aria-pressed={map.theme === id} onClick={() => setMap({ ...map, theme: id })}><img src={themeImage(id)} alt="" loading="lazy" /><span>{say(ru, kz)}</span></button>
          ))}
        </div>
      </fieldset>
      <div className="ws-go"><button type="submit" className="ws-main" disabled={!ready}><Sparkles aria-hidden="true" />{wishes.length ? say(`Собрать карту: ${wishes.length}`, `Картаны жинау: ${wishes.length}`) : say('Выберите желания', 'Тілектерді таңдаңыз')}</button></div>
    </form>
  );
}

function BigMap({ map, saved, onMark, onEdit, onRemove, onSignIn }: {
  map: WishMap; /** Kept in the account, not only on this phone. */ saved: boolean; onMark: (wish: Wish) => void; onEdit: () => void; onRemove: () => void; onSignIn: () => void;
}) {
  const say = useSay();
  const { lang } = useLanguage();
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef(false);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let live = true;
    void preparePicture(canvas.current!, map, lang === 'kz').then(({ draw, duration }) => {
      if (!live) return;
      setDrawn(true);
      if (shown.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { draw(); return; }
      shown.current = true;
      const from = performance.now();
      const step = () => { if (!live) return; const seconds = (performance.now() - from) / 1000; draw(Math.min(seconds, duration)); if (seconds < duration) requestAnimationFrame(step); };
      step();
    }, (e: Error) => { if (live) toast.error(e.message); });
    return () => { live = false; };
  }, [map, lang]);

  const file = async () => {
    const { draw } = await preparePicture(canvas.current!, map, lang === 'kz');
    draw();
    const blob = await new Promise<Blob | null>((resolve) => canvas.current!.toBlob(resolve, 'image/jpeg', .92));
    if (!blob) throw new Error(say('Не получилось сохранить картинку', 'Суретті сақтау мүмкін болмады'));
    return new File([blob], FILE, { type: 'image/jpeg' });
  };
  const download = async () => {
    try {
      const url = URL.createObjectURL(await file());
      const link = Object.assign(document.createElement('a'), { href: url, download: FILE });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      track('wishes_download');
    } catch (e) { toast.error((e as Error).message); }
  };
  const share = async () => {
    try {
      const files = [await file()];
      if (!navigator.canShare?.({ files })) { await download(); return; }
      track('wishes_share');
      await navigator.share({ files, text: say('Моя карта желаний на 2027 год. Соберите свою: https://www.sortirovka24.kz/zhelaniya', '2027 жылға арналған тілек картам. Өзіңіздікін жинаңыз: https://www.sortirovka24.kz/zhelaniya') });
    } catch (e) { if ((e as Error).name !== 'AbortError') toast.error((e as Error).message); }
  };
  return (
    <section className="ws-result">
      <div className="ws-picture">
        <canvas ref={canvas} width={PICTURE.width} height={PICTURE.height} role="img" aria-label={`${say('Карта желаний 2027', 'Тілек картасы 2027')}: ${map.wishes.map((w) => w.text).join(', ')}`} data-ready={drawn} />
        {!drawn && <Loader2 className="ws-wait" aria-hidden="true" />}
      </div>
      <div className="ws-side">
        <div className="ws-actions">
          <button type="button" className="ws-main" disabled={!drawn} onClick={() => void share()}><Share2 aria-hidden="true" />{say('Поделиться', 'Бөлісу')}</button>
          <button type="button" disabled={!drawn} onClick={() => void download()}><Download aria-hidden="true" />{say('Скачать', 'Жүктеу')}</button>
          <button type="button" onClick={onEdit}><Pencil aria-hidden="true" />{say('Изменить', 'Өзгерту')}</button>
        </div>
        {!saved && (
          <div className="ws-keep">
            <b>{say('Сохраните карту на весь год', 'Картаны жыл бойы сақтаңыз')}</b>
            <p>{say('Войдите, и она останется в личном кабинете. Весь год отмечайте, что сбылось.', 'Кіріңіз, сонда ол жеке кабинетте қалады. Жыл бойы не орындалғанын белгілеңіз.')}</p>
            <button type="button" className="ws-main" onClick={onSignIn}>{say('Войти и сохранить', 'Кіру және сақтау')}</button>
          </div>
        )}
        {saved && (
          <div className="ws-done">
            <h2>{say('Что уже сбылось?', 'Не орындалды?')}</h2>
            <ul>{map.wishes.map((w) => (
              <li key={w.id}><button type="button" aria-pressed={!!w.done_at} onClick={() => onMark(w)}><i aria-hidden="true">{w.done_at && <Check />}</i><span>{w.text}</span></button></li>
            ))}</ul>
            <p>{say('Карту видите только вы.', 'Картаны тек сіз көресіз.')}</p>
            <button type="button" className="ws-remove" onClick={onRemove}><Trash2 aria-hidden="true" />{say('Удалить карту', 'Картаны жою')}</button>
          </div>
        )}
      </div>
    </section>
  );
}

export default function WishesPage() {
  const say = useSay();
  const [params] = useSearchParams();
  const preview = params.get('preview') || '';
  const [open, setOpen] = useState<boolean | null>(null);
  const [map, setMap] = useState<WishMap | null>(null);
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  usePageSeo({ title: say('Карта желаний 2027', 'Тілек картасы 2027'), description: say('Выберите, чего хотите в 2027 году, и получите свою большую карту желаний.', '2027 жылы не қалайтыныңызды таңдап, үлкен тілек картаңызды алыңыз.') });

  /** The map goes to the account; without one it stays on this phone. */
  const keep = useCallback(async (next: WishMap) => {
    if (!getAccountToken()) { writeDraft(next); setSaved(false); setMap(next); return; }
    const stored = await wishesApi.save(preview, next);
    writeDraft(null); setSaved(true); setMap(stored);
  }, [preview]);

  useEffect(() => {
    let live = true;
    wishesApi.view(preview).then(async (view) => {
      const draft = readDraft();
      if (!live) return;
      if (view.open && view.map) { setMap(view.map); setSaved(true); }
      else if (view.open && draft) await keep(draft);
      if (live) setOpen(view.open);
    }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [preview, keep]);

  const attempt = async (action: () => Promise<void>) => { try { await action(); } catch (e) { toast.error((e as Error).message); } };
  const top = () => window.scrollTo({ top: 0 });
  const show = (next: WishMap) => attempt(async () => { await keep(next); setEditing(false); top(); track('wishes_made', { count: next.wishes.length, theme: next.theme }); });
  const remove = () => attempt(async () => {
    if (!window.confirm(say('Удалить карту желаний?', 'Тілек картасын жоясыз ба?'))) return;
    await wishesApi.remove(preview); setMap(null); setSaved(false);
  });
  const signIn = () => openAuthPrompt(`/zhelaniya${preview ? `?preview=${preview}` : ''}`, {
    title: say('Сохраним вашу карту', 'Картаңызды сақтаймыз'), text: say('Войдите по номеру телефона, и карта останется в личном кабинете.', 'Телефон нөмірімен кіріңіз, карта жеке кабинетте қалады.') });
  const making = open && (!map || editing);
  return (
    <Layout>
      <main className="ws">
        <header className="ws-hero">
          <h1>{say('Карта желаний', 'Тілек картасы')} <span>2027</span></h1>
          <p>{making || !open ? say('Выберите мечты, и мы соберём из них вашу большую карту.', 'Армандарыңызды таңдаңыз, олардан үлкен картаңызды жинаймыз.') : say('Пусть всё сбудется!', 'Бәрі орындалсын!')}</p>
        </header>
        <div className="ws-in">
          {error && <p className="ws-note" role="alert">{error}</p>}
          {open === null && !error && <Loader2 className="ws-wait" aria-label={say('Загружаем', 'Жүктелуде')} />}
          {open === false && <p className="ws-note">{say('Карта желаний скоро откроется.', 'Тілек картасы жақында ашылады.')}</p>}
          {making && <Editor start={map ?? EMPTY} onReady={(next) => void show(next)} />}
          {open && map && !editing && (
            <BigMap map={map} saved={saved} onEdit={() => { setEditing(true); top(); }} onRemove={() => void remove()} onSignIn={signIn}
              onMark={(w) => void attempt(async () => setMap(await wishesApi.mark(preview, w.id!, !w.done_at)))} />
          )}
        </div>
      </main>
    </Layout>
  );
}
