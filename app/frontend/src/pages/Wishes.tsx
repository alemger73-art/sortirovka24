/** /zhelaniya — «Карта желаний 2027»: write wishes in your own words, they fly up and become one magic picture. */
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Check, Clapperboard, Download, Loader2, Plus, RotateCcw, Share2, Shuffle, Sparkles, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import WishPhoto from '@/components/WishPhoto';
import WishScene from '@/components/WishScene';
import { useLanguage } from '@/contexts/LanguageContext';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { getAccountToken } from '@/lib/accountApi';
import { track } from '@/lib/analytics';
import { openAuthPrompt } from '@/lib/localAuth';
import { canFilm, saveFile, scenePicture, sceneVideo } from '@/lib/wishFiles';
import { iconFor, iconImage, ICONS } from '@/lib/wishIcons';
import { MAX_WISHES, readDraft, wishesApi, writeDraft, type Wish, type WishMap } from '@/lib/wishes';
import { openPhoto } from '@/lib/wishPhoto';
import { soundAwake, wakeSound } from '@/lib/wishSound';
import { randomSeed, splitTheme, WORLDS, type World } from '@/lib/wishWorld';
import '@/styles/wishes.css';

const IDEAS: [string, string][] = [
  ['Свой дом', 'Өз үйім'], ['Новая машина', 'Жаңа көлік'], ['Поехать на море', 'Теңізге бару'], ['Здоровья близким', 'Жақындарыма денсаулық'], ['Встретить любовь', 'Махаббатымды табу'],
  ['Малыш в семье', 'Отбасында сәби'], ['Любимая работа', 'Сүйікті жұмыс'], ['Закрыть кредиты', 'Несиені жабу'], ['Счастливая семья', 'Бақытты отбасы'], ['Сделать ремонт', 'Жөндеу жасау'],
  ['Выучить английский', 'Ағылшын тілін үйрену'], ['Щенок', 'Күшік'],
];
const WORLD_NAMES: Record<World, [string, string]> = { sky: ['Звёздное небо', 'Жұлдызды аспан'], tree: ['Ёлка желаний', 'Тілек шыршасы'], rails: ['Дорога мечты', 'Арман жолы'] };
const newTheme = () => `${WORLDS[Math.floor(Math.random() * WORLDS.length)]}:${randomSeed()}`;

function Editor({ start, onReady }: { start: WishMap | null; onReady: (map: WishMap) => void }) {
  const say = useSay();
  const [wishes, setWishes] = useState<Wish[]>(start?.wishes ?? []);
  const [name, setName] = useState(start?.name ?? '');
  const [line, setLine] = useState('');
  const [choosing, setChoosing] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  /** The wish that waits for a photo, then the photo being placed. */
  const [placing, setPlacing] = useState<{ wish: number; photo: HTMLCanvasElement } | null>(null);
  const target = useRef(0);
  const full = wishes.length >= MAX_WISHES;
  const add = (text: string) => {
    const words = text.trim().replace(/\s+/g, ' ');
    if (words.length < 2) { input.current?.focus(); return; }
    setWishes([...wishes, { icon: iconFor(words), text: words }]);
    setLine('');
  };
  const change = (i: number, wish: Partial<Wish>) => setWishes(wishes.map((w, k) => (k === i ? { ...w, ...wish } : w)));
  /** The words are changed — the picture follows them, unless the person has chosen another one. */
  const rewrite = (i: number, text: string) => change(i, { text, ...(wishes[i].icon === iconFor(wishes[i].text) ? { icon: iconFor(text) } : {}) });
  const askPhoto = (i: number) => { target.current = i; file.current?.click(); };
  const takePhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0]; e.target.value = '';
    if (!chosen) return;
    try { setPlacing({ wish: target.current, photo: await openPhoto(chosen) }); setChoosing(null); } catch { toast.error(say('Это фото не открылось, выберите другое', 'Бұл фото ашылмады, басқасын таңдаңыз')); }
  };
  /** A photo for a wish already written, or a new wish that begins with a photo. */
  const place = (photo: string) => {
    const { wish } = placing!; setPlacing(null);
    if (wish < wishes.length) { change(wish, { photo }); return; }
    const words = line.trim().replace(/\s+/g, ' ');
    setWishes([...wishes, { icon: iconFor(words), text: words, photo }]); setLine('');
    if (!words) sign(wish);
  };
  const sign = (i: number) => setTimeout(() => document.querySelector<HTMLInputElement>(`[data-wish="${i}"]`)?.focus(), 60);
  const submit = (e: FormEvent) => { e.preventDefault(); add(line); };
  const pending = line.trim().length > 1 && !full ? [{ icon: iconFor(line), text: line.trim() }] : [];
  const all = [...wishes.map((w) => ({ ...w, text: w.text.trim() })).filter((w) => w.text.length > 1), ...pending];
  const make = () => {
    const nameless = wishes.findIndex((w) => w.photo && w.text.trim().length < 2);
    if (nameless >= 0) { toast.error(say('Подпишите желание на фото', 'Фотодағы тілекті жазыңыз')); sign(nameless); return; }
    wakeSound(); onReady({ name: name.trim(), theme: start?.theme ?? newTheme(), wishes: all }); };
  return (
    <div className="ws-edit">
      <form onSubmit={submit}>
        <label htmlFor="ws-line">{say('Чего вы хотите в 2027 году?', '2027 жылы не қалайсыз?')}</label>
        <div className="ws-line">
          <img src={iconImage(iconFor(line))} alt="" width={40} height={40} />
          <input id="ws-line" ref={input} value={line} maxLength={60} disabled={full} autoComplete="off" enterKeyHint="done" onChange={(e) => setLine(e.target.value)}
            placeholder={full ? say('Девять желаний загадано', 'Тоғыз тілек айтылды') : say('Напишите своими словами', 'Өз сөзіңізбен жазыңыз')} />
          <button type="submit" disabled={full} aria-label={say('Добавить желание', 'Тілек қосу')}><Plus aria-hidden="true" /></button>
        </div>
      </form>
      {wishes.length > 0 && (
        <ul className="ws-words" aria-label={say('Ваши желания', 'Тілектеріңіз')}>
          {wishes.map((w, i) => (
            <li key={i}>
              <button type="button" className="ws-pic" aria-expanded={choosing === i} aria-label={say(`Сменить картинку: ${w.text}`, `Суретті ауыстыру: ${w.text}`)} onClick={() => setChoosing(choosing === i ? null : i)}><img src={w.photo || iconImage(w.icon)} className={w.photo ? 'is-photo' : undefined} alt="" width={40} height={40} /></button>
              <input value={w.text} maxLength={60} data-wish={i} placeholder={say('Подпишите желание', 'Тілекті жазыңыз')} aria-label={say(`Желание ${i + 1}`, `${i + 1}-тілек`)} onChange={(e) => rewrite(i, e.target.value)} />
              <button type="button" onClick={() => { setWishes(wishes.filter((_, k) => k !== i)); setChoosing(null); }} aria-label={say(`Убрать: ${w.text}`, `Алып тастау: ${w.text}`)}><X aria-hidden="true" /></button>
              <button type="button" className="ws-camera" onClick={() => askPhoto(i)}><Camera aria-hidden="true" />{w.photo ? say('Сменить фото', 'Фотоны ауыстыру') : say('Добавить фото', 'Фото қосу')}<span className="sr-only">: {w.text}</span></button>
              {choosing === i && (
                <div className="ws-icons" role="group" aria-label={say('Картинки', 'Суреттер')}>
                  {ICONS.map((id) => <button key={id} type="button" aria-pressed={!w.photo && w.icon === id} aria-label={id} onClick={() => { change(i, { icon: id, photo: null }); setChoosing(null); }}><img src={iconImage(id)} alt="" loading="lazy" width={40} height={40} /></button>)}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <button type="button" className="ws-first" onClick={() => askPhoto(wishes.length)}><Camera aria-hidden="true" />
          <span><b>{say('Добавить желание с фото', 'Фотосы бар тілек қосу')}</b>{say('Фото будет внутри шара, видите его только вы', 'Фото шардың ішінде болады, оны тек сіз көресіз')}</span></button>
      )}
      <input ref={file} type="file" accept="image/*" hidden data-testid="wish-photo" onChange={(e) => void takePhoto(e)} />
      {placing && <WishPhoto photo={placing.photo} onClose={() => setPlacing(null)} onReady={place} />}
      {!full && (
        <div className="ws-ideas">
          <p>{say('Или возьмите готовое', 'Немесе дайынын алыңыз')}</p>
          <div>{IDEAS.filter((idea) => !wishes.some((w) => idea.includes(w.text))).map((idea) => {
            const text = say(...idea);
            return <button key={idea[0]} type="button" onClick={() => add(text)}><img src={iconImage(iconFor(text))} alt="" width={26} height={26} />{text}</button>;
          })}</div>
        </div>
      )}
      <label className="ws-name">{say('Имя на карте, если хотите', 'Картадағы ат, қаласаңыз')}
        <input value={name} maxLength={24} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="ws-go"><button type="button" className="ws-main" disabled={!all.length && !wishes.some((w) => w.photo)} onClick={make}><Sparkles aria-hidden="true" />{say('Загадать', 'Тілек айту')}</button></div>
    </div>
  );
}

function MagicMap({ map, saved, onTheme, onMark, onEdit, onRemove, onSignIn }: {
  map: WishMap; /** Kept in the account, not only on this phone. */ saved: boolean; onTheme: (theme: string) => void; onMark: (wish: Wish) => void; onEdit: () => void; onRemove: () => void; onSignIn: () => void;
}) {
  const say = useSay();
  const kz = useLanguage().lang === 'kz';
  const [sound, setSound] = useState(soundAwake);                              // without a tap the phone keeps silence
  const [replay, setReplay] = useState(0);
  const [busy, setBusy] = useState<'' | 'picture' | 'video'>('');
  const { world } = splitTheme(map.theme);
  const run = (kind: 'picture' | 'video', work: () => Promise<void>) => async () => {
    setBusy(kind);
    try { await work(); } catch (e) { if ((e as Error).name !== 'AbortError') toast.error((e as Error).message); } finally { setBusy(''); }
  };
  const share = run('picture', async () => {
    const files = [await scenePicture(map, kz)];
    if (!navigator.canShare?.({ files })) { saveFile(files[0]); return; }
    track('wishes_share');
    await navigator.share({ files, text: say('Моя карта желаний на 2027 год. Загадайте свою: https://www.sortirovka24.kz/zhelaniya', '2027 жылға арналған тілек картам. Өзіңіздікін жасаңыз: https://www.sortirovka24.kz/zhelaniya') });
  });
  const download = run('picture', async () => { saveFile(await scenePicture(map, kz)); track('wishes_download'); });
  const film = run('video', async () => { saveFile(await sceneVideo(map, kz)); track('wishes_video'); });
  const reshuffle = () => { wakeSound(); setSound(true); onTheme(`${world}:${randomSeed()}`); };
  return (
    <section className="ws-result">
      <div className="ws-picture">
        <WishScene map={map} kz={kz} sound={sound} replay={replay} label={`${say('Карта желаний 2027', 'Тілек картасы 2027')}: ${map.wishes.map((w) => w.text).join(', ')}`} />
        <button type="button" className="ws-sound" aria-pressed={sound} aria-label={say('Звук', 'Дыбыс')} onClick={() => { const asleep = !soundAwake(); wakeSound(); setSound(!sound); if (asleep) setReplay(replay + 1); }}>{sound ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}</button>
        <button type="button" className="ws-again" aria-label={say('Оживить', 'Тірілту')} onClick={() => { wakeSound(); setSound(true); setReplay(replay + 1); }}><RotateCcw aria-hidden="true" /></button>
      </div>
      <div className="ws-side">
        <div className="ws-worlds" role="group" aria-label={say('Волшебный мир', 'Сиқырлы әлем')}>
          {WORLDS.map((w) => <button key={w} type="button" aria-pressed={w === world} onClick={() => { if (w === world) return; wakeSound(); setSound(true); onTheme(`${w}:${randomSeed()}`); }}>{say(...WORLD_NAMES[w])}</button>)}
        </div>
        <div className="ws-actions">
          <button type="button" className="ws-main" disabled={!!busy} onClick={() => void share()}>{busy === 'picture' ? <Loader2 className="ws-turn" aria-hidden="true" /> : <Share2 aria-hidden="true" />}{say('Поделиться', 'Бөлісу')}</button>
          <button type="button" onClick={reshuffle}><Shuffle aria-hidden="true" />{say('Другая карта', 'Басқа карта')}</button>
          <button type="button" disabled={!!busy} onClick={() => void download()}><Download aria-hidden="true" />{say('Картинка', 'Сурет')}</button>
          {canFilm() && <button type="button" disabled={!!busy} onClick={() => void film()}>{busy === 'video' ? <Loader2 className="ws-turn" aria-hidden="true" /> : <Clapperboard aria-hidden="true" />}{busy === 'video' ? say('Снимаем…', 'Түсірілуде…') : say('Видео', 'Бейне')}</button>}
          <button type="button" onClick={onEdit}><Camera aria-hidden="true" />{say('Фото и желания', 'Фото мен тілектер')}</button>
        </div>
        {!saved ? (
          <div className="ws-keep">
            <b>{say('Сохраните карту на весь год', 'Картаны жыл бойы сақтаңыз')}</b>
            <p>{say('Войдите, и она останется в личном кабинете. Отмечайте, что сбылось.', 'Кіріңіз, сонда ол жеке кабинетте қалады. Не орындалғанын белгілеңіз.')}</p>
            <button type="button" className="ws-main" onClick={onSignIn}>{say('Войти и сохранить', 'Кіру және сақтау')}</button>
          </div>
        ) : (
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
  usePageSeo({ title: say('Карта желаний 2027', 'Тілек картасы 2027'), description: say('Напишите, чего хотите в 2027 году, и желания соберутся в вашу волшебную карту.', '2027 жылы не қалайтыныңызды жазыңыз, тілектер сиқырлы картаңызға жиналады.') });

  /** The map as the server has it. */
  const stock = useRef<WishMap | null>(null);
  /** The map goes to the account; without one it stays on this phone. */
  const keep = useCallback(async (next: WishMap) => {
    if (!getAccountToken()) { writeDraft(next); setSaved(false); setMap(next); return; }
    const stored = await wishesApi.save(preview, next, stock.current);
    writeDraft(null); setSaved(true); stock.current = stored; setMap(stored);
  }, [preview]);

  useEffect(() => {
    let live = true;
    wishesApi.view(preview).then(async (view) => {
      const draft = readDraft();
      if (!live) return;
      if (view.open && view.map) { stock.current = view.map; setMap(view.map); setSaved(true); }
      else if (view.open && draft) await keep(draft);
      if (live) setOpen(view.open);
    }).catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [preview, keep]);

  const attempt = async (action: () => Promise<void>) => { try { await action(); } catch (e) { toast.error((e as Error).message); } };
  const top = () => window.scrollTo({ top: 0 });
  const show = (next: WishMap) => attempt(async () => { await keep(next); setEditing(false); top(); track('wishes_made', { count: next.wishes.length }); });
  const remove = () => attempt(async () => {
    if (!window.confirm(say('Удалить карту желаний?', 'Тілек картасын жоясыз ба?'))) return;
    await wishesApi.remove(preview); stock.current = null; setMap(null); setSaved(false);
  });
  const signIn = () => openAuthPrompt(`/zhelaniya${preview ? `?preview=${preview}` : ''}`, {
    title: say('Сохраним вашу карту', 'Картаңызды сақтаймыз'), text: say('Войдите по номеру телефона, и карта останется в личном кабинете.', 'Телефон нөмірімен кіріңіз, карта жеке кабинетте қалады.') });
  const making = open && (!map || editing);
  return (
    <Layout>
      <main className="ws">
        <header className={making ? 'ws-hero' : 'ws-hero is-small'}>
          <h1>{say('Карта желаний', 'Тілек картасы')} <span>2027</span></h1>
          {making && <p>{say('Напишите желания, и они соберутся в вашу волшебную карту. Второй такой не будет.', 'Тілектеріңізді жазыңыз, олар сиқырлы картаңызға жиналады. Ондай екінші карта болмайды.')}</p>}
        </header>
        <div className="ws-in">
          {error && <p className="ws-note" role="alert">{error}</p>}
          {open === null && !error && <Loader2 className="ws-wait" aria-label={say('Загружаем', 'Жүктелуде')} />}
          {open === false && <p className="ws-note">{say('Карта желаний скоро откроется.', 'Тілек картасы жақында ашылады.')}</p>}
          {making && <Editor start={map} onReady={(next) => void show(next)} />}
          {open && map && !editing && (
            <MagicMap map={map} saved={saved} onEdit={() => { setEditing(true); top(); }} onRemove={() => void remove()} onSignIn={signIn}
              onTheme={(theme) => { top(); void attempt(() => keep({ ...map, theme })); }}
              onMark={(w) => void attempt(async () => setMap(await wishesApi.mark(preview, w.id!, !w.done_at)))} />
          )}
        </div>
      </main>
    </Layout>
  );
}
