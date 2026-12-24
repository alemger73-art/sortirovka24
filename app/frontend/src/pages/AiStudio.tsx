/**
 * ИИ-студия — /ai-studio: a studio in the manner of Higgsfield. The resident writes a prompt, picks the model (pictures,
 * video, upscale), format, length and sound, may start from his own picture, and keeps every result in his gallery,
 * from where a picture goes on into a video or an upscale. Ready effects (Ded Moroz by name, a living photo, a card) sit beside.
 * Credits are topped up by a Kaspi transfer that the owner confirms; a failed generation gives the credits back.
 * While the studio is switched off the page answers 404 to everyone but the owner (test mode).
 */
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Copy, Download, Film, ImageIcon, Loader2, Maximize2, RotateCcw, Share2, Sparkles, Volume2, VolumeX, Wallet, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { useLanguage } from '@/contexts/LanguageContext';
import { usePageSeo } from '@/hooks/usePageSeo';
import { getAccountToken } from '@/lib/accountApi';
import { openAuthPrompt } from '@/lib/localAuth';
import { shrinkPhoto } from '@/lib/photo';
import { resultKey, resultUrl, studioApi, type Job, type ModelKind, type Preset, type StudioModel, type StudioView, type Template, type TemplateId, type Topup } from '@/lib/aiStudio';
import '@/styles/ai-studio.css';

type Say = (ru: string, kz: string) => string;
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Не получилось, попробуйте ещё раз');
const money = (n: number) => `${n.toLocaleString('ru-RU')} ₸`;

const COVERS: Record<TemplateId, string> = { ded_moroz: '/ai-art/ded-moroz.webp', animate: '', card: '' };
const MOTION_RU: Record<string, string> = { smile: 'Улыбаются и моргают', snow: 'Идёт снег', wave: 'Машут рукой' };
const STYLE_RU: Record<string, string> = { snow: 'Снежный вечер', fairy: 'Как советская открытка', fireworks: 'Салют' };

function askLogin(say: Say) {
  openAuthPrompt('/ai-studio', { title: say('Войдите, чтобы создавать', 'Жасау үшін кіріңіз'),
    text: say('Кредиты и готовые работы хранятся в вашем аккаунте.', 'Кредиттер мен дайын жұмыстар аккаунтыңызда сақталады.') });
}

/* ------------------------------ top-up ------------------------------ */
function TopupSheet({ view, say, onClose, onMade }: { view: StudioView; say: Say; onClose: () => void; onMade: () => void }) {
  const [made, setMade] = useState<Topup | null>(null);
  const [busy, setBusy] = useState(0);
  async function choose(amount: number) {
    setBusy(amount);
    try { setMade(await studioApi.topup(amount)); onMade(); } catch (e) { toast.error(errText(e)); } finally { setBusy(0); }
  }
  const copy = (value: string) => navigator.clipboard?.writeText(value).then(() => toast.success(say('Скопировано', 'Көшірілді')));
  return (
    <div className="ais-sheet" role="dialog" aria-modal="true" aria-label={say('Пополнить кредиты', 'Кредит толтыру')}>
      <div className="ais-sheet-card">
        <button type="button" className="ais-close" onClick={onClose} aria-label={say('Закрыть', 'Жабу')}><X size={20} /></button>
        {!made ? (
          <>
            <h2>{say('Пополнить кредиты', 'Кредит толтыру')}</h2>
            <p className="ais-muted">{say('1 кредит = 1 ₸. Чем больше пакет, тем больше подарочных кредитов.', '1 кредит = 1 ₸. Пакет үлкен болса, сыйлық кредит көп.')}</p>
            <div className="ais-packs">
              {view.packs.map(([amount, credits]) => (
                <button type="button" key={amount} className="ais-pack" onClick={() => choose(amount)} disabled={!!busy}>
                  <strong>{money(amount)}</strong>
                  <span>{credits.toLocaleString('ru-RU')} {say('кредитов', 'кредит')}</span>
                  {credits > amount && <em>+{credits - amount} {say('в подарок', 'сыйлыққа')}</em>}
                  {busy === amount && <Loader2 className="ais-spin" size={16} />}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2>{say('Переведите на Kaspi', 'Kaspi-ге аударыңыз')}</h2>
            <ol className="ais-pay">
              <li>{say('Сумма', 'Сома')}: <b>{money(made.amount)}</b></li>
              <li>{say('Номер', 'Нөмір')}: <b>{made.kaspi_phone}</b> ({made.kaspi_name})
                <button type="button" className="ais-copy" onClick={() => copy((made.kaspi_phone || '').replace(/\s/g, ''))}><Copy size={14} /></button></li>
              <li>{say('В комментарии к переводу', 'Аударым түсініктемесіне')}: <b>{made.code}</b>
                <button type="button" className="ais-copy" onClick={() => copy(made.code)}><Copy size={14} /></button></li>
            </ol>
            <p className="ais-muted">{say('Как только мы увидим перевод, кредиты придут сами — пришлём уведомление. Обычно в течение часа, днём.',
              'Аударымды көрген бойда кредиттер түседі — хабарлама жібереміз. Әдетте күндіз бір сағат ішінде.')}</p>
            <button type="button" className="ais-btn" onClick={onClose}>{say('Понятно', 'Түсінікті')}</button>
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ order form ------------------------------ */
function OrderSheet({ template, view, say, onClose, onOrdered }: { template: Template; view: StudioView; say: Say; onClose: () => void; onOrdered: () => void }) {
  const [name, setName] = useState('');
  const [gender, setGender] = useState<'boy' | 'girl'>('boy');
  const [deed, setDeed] = useState(template.deeds?.[0]?.id || 'kind');
  const [wish, setWish] = useState('');
  const [photo, setPhoto] = useState('');
  const [preview, setPreview] = useState('');
  const [motion, setMotion] = useState(template.motions?.[0] || 'smile');
  const [style, setStyle] = useState(template.styles?.[0] || 'snow');
  const [caption, setCaption] = useState('С Новым годом!');
  const [consent, setConsent] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const balance = view.mine?.balance ?? 0;
  const short = !view.free && balance < template.price;

  async function pick(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const image = await shrinkPhoto(file, 1600, 0.85);
      setPhoto((await studioApi.uploadPhoto(image)).key);
      setPreview(image);
    } catch (e) { toast.error(errText(e)); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    const params = template.id === 'ded_moroz' ? { name, gender, deed, wish }
      : template.id === 'card' ? { photo, style, caption, consent } : { photo, motion, consent };
    try {
      await studioApi.order(template.id, params);
      toast.success(say('Заказ принят — создаём. Это займёт пару минут.', 'Тапсырыс қабылданды — жасап жатырмыз. Бірнеше минут.'));
      onOrdered();
    } catch (err) { toast.error(errText(err)); } finally { setSending(false); }
  }

  return (
    <div className="ais-sheet" role="dialog" aria-modal="true" aria-label={template.title}>
      <form className="ais-sheet-card" onSubmit={submit}>
        <button type="button" className="ais-close" onClick={onClose} aria-label={say('Закрыть', 'Жабу')}><X size={20} /></button>
        <h2>{template.title}</h2>
        <p className="ais-muted">{template.about}</p>

        {template.id === 'ded_moroz' ? (
          <>
            <label className="ais-field">{say('Имя ребёнка — как Дед Мороз его произнесёт', 'Баланың аты')}
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="Эльнара" required /></label>
            <div className="ais-toggle" role="radiogroup" aria-label={say('Мальчик или девочка', 'Ұл не қыз')}>
              {(['boy', 'girl'] as const).map((g) => (
                <button type="button" key={g} role="radio" aria-checked={gender === g} className={gender === g ? 'is-on' : ''} onClick={() => setGender(g)}>
                  {g === 'boy' ? say('Мальчик', 'Ұл') : say('Девочка', 'Қыз')}</button>))}
            </div>
            <label className="ais-field">{say('За что хвалит', 'Не үшін мақтайды')}
              <select value={deed} onChange={(e) => setDeed(e.target.value)}>
                {template.deeds?.map((d) => <option key={d.id} value={d.id}>{gender === 'girl' ? d.girl : d.boy}</option>)}
              </select></label>
            <label className="ais-field">{say('Пожелание (необязательно)', 'Тілек (міндетті емес)')}
              <input value={wish} onChange={(e) => setWish(e.target.value)} maxLength={100} placeholder={say('крепкого здоровья и много друзей', 'мықты денсаулық')} /></label>
          </>
        ) : (
          <>
            <button type="button" className={`ais-drop${preview ? ' has-photo' : ''}`} onClick={() => fileRef.current?.click()} disabled={uploading}>
              {preview ? <img src={preview} alt="" /> : <><Camera size={26} /><span>{say('Выбрать фото', 'Фото таңдау')}</span></>}
              {uploading && <Loader2 className="ais-spin ais-drop-spin" size={22} />}
            </button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files)} />
            <div className="ais-chips" role="radiogroup">
              {(template.id === 'card' ? template.styles : template.motions)?.map((id) => {
                const on = (template.id === 'card' ? style : motion) === id;
                return <button type="button" key={id} role="radio" aria-checked={on} className={on ? 'is-on' : ''}
                  onClick={() => (template.id === 'card' ? setStyle(id) : setMotion(id))}>{(template.id === 'card' ? STYLE_RU : MOTION_RU)[id] || id}</button>;
              })}
            </div>
            {template.id === 'card' && (
              <label className="ais-field">{say('Надпись на открытке', 'Ашықхаттағы жазу')}
                <input value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={40} required /></label>
            )}
            <label className="ais-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              {say('На фото я или люди, которые согласны. Чужие фото без разрешения загружать нельзя.',
                'Фотода мен немесе келісім берген адамдар. Басқаның фотосын рұқсатсыз жүктеуге болмайды.')}</label>
          </>
        )}

        <button type="submit" className="ais-btn" disabled={sending || short || (template.id !== 'ded_moroz' && (!photo || !consent))}>
          {sending ? <Loader2 className="ais-spin" size={18} /> : <Sparkles size={18} />}
          {view.free ? say('Создать (тест, бесплатно)', 'Жасау (тест)') : `${say('Создать за', 'Жасау')} ${money(template.price)}`}
        </button>
        {short && <p className="ais-warn">{say(`Не хватает кредитов: на балансе ${balance}.`, `Кредит жетпейді: балансыңызда ${balance}.`)}</p>}
      </form>
    </div>
  );
}

/* ------------------------------ templates ------------------------------ */
function Cover({ url, kind }: { url: string; kind: 'image' | 'video' }) {
  const src = resultUrl(url);
  return kind === 'video' && /\.(mp4|webm|mov)(\?|$)|\/video\/upload\//.test(url)
    ? <video src={src} muted loop autoPlay playsInline preload="metadata" />
    : <img src={src} alt="" loading="lazy" />;
}

function Presets({ presets, say, onPick }: { presets: Preset[]; say: Say; onPick: (p: Preset) => void }) {
  const groups = useMemo(() => Array.from(new Set(presets.map((p) => p.group))), [presets]);
  const [group, setGroup] = useState('');
  const shown = group ? presets.filter((p) => p.group === group) : presets;
  return (
    <section className="ais-in ais-presets" aria-label={say('Шаблоны', 'Үлгілер')}>
      <div className="ais-presets-head">
        <h2 className="ais-h2">{say('Шаблоны: одно фото — и готово', 'Үлгілер: бір фото — болды')}</h2>
        <div className="ais-opt" role="tablist">
          <button type="button" role="tab" aria-selected={!group} className={!group ? 'is-on' : ''} onClick={() => setGroup('')}>{say('Все', 'Барлығы')}</button>
          {groups.map((g) => <button type="button" role="tab" key={g} aria-selected={group === g} className={group === g ? 'is-on' : ''} onClick={() => setGroup(g)}>{g}</button>)}
        </div>
      </div>
      <ul className="ais-preset-grid">
        {shown.map((p) => (
          <li key={p.id}>
            <button type="button" className={`ais-preset g-${groups.indexOf(p.group)}`} onClick={() => onPick(p)}>
              {p.cover ? <Cover url={p.cover} kind={p.kind} /> : <span className="ais-preset-art" aria-hidden="true">{p.kind === 'video' ? <Film size={28} /> : <ImageIcon size={28} />}</span>}
              <span className="ais-preset-label">
                <strong>{p.title}</strong>
                <span>{p.about}</span>
                <b>{p.kind === 'video' ? say('видео · ', 'бейне · ') : say('фото · ', 'фото · ')}{money(p.price)}</b>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PresetSheet({ preset, view, say, onClose, onOrdered, needLogin }: { preset: Preset; view: StudioView; say: Say; onClose: () => void; onOrdered: () => void; needLogin: () => boolean }) {
  const [photo, setPhoto] = useState('');
  const [preview, setPreview] = useState('');
  const [consent, setConsent] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const balance = view.mine?.balance ?? 0;
  const short = !view.free && !!view.mine && balance < preset.price;

  async function pick(files: FileList | null) {
    const file = files?.[0];
    if (!file || needLogin()) return;
    setUploading(true);
    try {
      const image = await shrinkPhoto(file, 1600, 0.88);
      setPhoto((await studioApi.uploadPhoto(image)).key);
      setPreview(image);
    } catch (e) { toast.error(errText(e)); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (needLogin()) return;
    setSending(true);
    try {
      await studioApi.order('preset', { preset: preset.id, photo, consent });
      toast.success(say('Создаём — результат появится в «Моих работах» через пару минут.', 'Жасап жатырмыз — бірнеше минуттан кейін шығады.'));
      onOrdered();
    } catch (err) { toast.error(errText(err)); } finally { setSending(false); }
  }
  return (
    <div className="ais-sheet" role="dialog" aria-modal="true" aria-label={preset.title}>
      <form className="ais-sheet-card" onSubmit={submit}>
        <button type="button" className="ais-close" onClick={onClose} aria-label={say('Закрыть', 'Жабу')}><X size={20} /></button>
        <h2>{preset.title}</h2>
        <p className="ais-muted">{preset.about}</p>
        {preset.cover && <div className="ais-sheet-cover"><Cover url={preset.cover} kind={preset.kind} /></div>}
        <button type="button" className={`ais-drop${preview ? ' has-photo' : ''}`} onClick={() => fileRef.current?.click()} disabled={uploading}>
          {preview ? <img src={preview} alt="" /> : <><Camera size={26} /><span>{say('Ваше фото: лицо крупно и хорошо видно', 'Фотоңыз: бет анық көрінсін')}</span></>}
          {uploading && <Loader2 className="ais-spin ais-drop-spin" size={22} />}
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files)} />
        <label className="ais-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          {say('На фото я или люди, которые согласны. Чужие фото без разрешения загружать нельзя.', 'Фотода мен немесе келісім берген адамдар.')}</label>
        <button type="submit" className="ais-btn" disabled={sending || short || !photo || !consent}>
          {sending ? <Loader2 className="ais-spin" size={18} /> : <Sparkles size={18} />}
          {view.free ? say('Создать (тест)', 'Жасау (тест)') : `${say('Создать за', 'Жасау')} ${money(preset.price)}`}
        </button>
        {short && <p className="ais-warn">{say(`Не хватает кредитов: на балансе ${balance}.`, `Кредит жетпейді: ${balance}.`)}</p>}
      </form>
    </div>
  );
}

/* ------------------------------ composer ------------------------------ */
type Ref = { key: string; preview: string };
const KIND_TABS: { kind: ModelKind; ru: string; kz: string; Icon: typeof Film }[] = [
  { kind: 'image', ru: 'Фото', kz: 'Сурет', Icon: ImageIcon },
  { kind: 'video', ru: 'Видео', kz: 'Бейне', Icon: Film },
  { kind: 'upscale', ru: 'Улучшить', kz: 'Жақсарту', Icon: Maximize2 },
];

function Composer({ view, say, seed, onOrdered, needLogin }: {
  view: StudioView; say: Say; seed: { kind: ModelKind; ref?: Ref; prompt?: string; model?: string; n: number } | null;
  onOrdered: () => void; needLogin: () => boolean;
}) {
  const [kind, setKind] = useState<ModelKind>('image');
  const models = useMemo(() => view.models.filter((m) => m.kind === kind), [view.models, kind]);
  const [modelId, setModelId] = useState('');
  const model: StudioModel | undefined = models.find((m) => m.id === modelId) || models[0];
  const [prompt, setPrompt] = useState('');
  const [aspect, setAspect] = useState('');
  const [duration, setDuration] = useState(0);
  const [audio, setAudio] = useState(true);
  const [refs, setRefs] = useState<Ref[]>([]);
  const [consent, setConsent] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLFormElement>(null);

  // «Сделать видео» / «Улучшить» / «Повторить» in the gallery start a new generation here.
  useEffect(() => {
    if (!seed) return;
    setKind(seed.kind);
    setModelId(seed.model || '');
    setRefs(seed.ref ? [seed.ref] : []);
    if (seed.prompt !== undefined) setPrompt(seed.prompt);
    boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [seed]);

  useEffect(() => {
    if (!model) return;
    if (!model.aspects.includes(aspect)) setAspect(model.aspects[0] || '');
    if (!model.durations.includes(duration)) setDuration(model.durations[0] || 0);
  }, [model, aspect, duration]);

  if (!model) return null;
  const usesRef = model.ref && (refs.length > 0 || !model.text);
  const maxRefs = model.kind === 'image' && model.id !== 'flux-ultra' ? 3 : 1;
  const shownRefs = model.ref ? refs.slice(0, maxRefs) : [];
  const price = model.prices[String(duration || 0)]?.[model.audio && audio ? 'audio' : 'silent'] ?? 0;
  const balance = view.mine?.balance ?? 0;
  const short = !view.free && !!view.mine && balance < price;
  const ready = (model.kind === 'upscale' || prompt.trim().length >= 3) && (!model.ref || model.text || shownRefs.length > 0)
    && (!shownRefs.length || consent);

  async function pick(files: FileList | null) {
    const file = files?.[0];
    if (!file || needLogin()) return;
    setUploading(true);
    try {
      const image = await shrinkPhoto(file, 1600, 0.88);
      const { key } = await studioApi.uploadPhoto(image);
      setRefs((r) => [...r, { key, preview: image }].slice(-maxRefs));
    } catch (e) { toast.error(errText(e)); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (needLogin() || !model) return;
    setSending(true);
    try {
      await studioApi.order('free', { model: model.id, prompt, aspect, duration, audio: model.audio && audio,
        refs: shownRefs.map((r) => r.key), consent });
      toast.success(say('Генерация запущена — результат появится в галерее.', 'Генерация басталды — нәтиже галереяда шығады.'));
      onOrdered();
    } catch (err) { toast.error(errText(err)); } finally { setSending(false); }
  }

  return (
    <form className="ais-composer" onSubmit={submit} ref={boxRef}>
      <div className="ais-tabs" role="tablist">
        {KIND_TABS.map(({ kind: k, ru, kz, Icon }) => (
          <button type="button" role="tab" key={k} aria-selected={kind === k} className={kind === k ? 'is-on' : ''}
            onClick={() => { setKind(k); setModelId(''); }}><Icon size={16} />{say(ru, kz)}</button>
        ))}
      </div>

      <div className="ais-models" role="radiogroup" aria-label={say('Нейросеть', 'Нейрожелі')}>
        {models.map((m) => (
          <button type="button" role="radio" key={m.id} aria-checked={m.id === model.id} className={`ais-model${m.id === model.id ? ' is-on' : ''}`}
            onClick={() => setModelId(m.id)}>
            <span className="ais-model-head"><strong>{m.title}</strong>{m.tags.map((t) => <em key={t}>{t}</em>)}</span>
            <span className="ais-model-about">{m.about}</span>
          </button>
        ))}
      </div>

      {model.kind !== 'upscale' && (
        <label className="ais-prompt">
          <span className="sr-only">{say('Запрос', 'Сұраныс')}</span>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={1500} rows={4}
            placeholder={model.kind === 'video'
              ? say('Опишите сцену: кто в кадре, что происходит, как движется камера. Например: рыжая лиса бежит по заснеженному лесу, закат, камера летит следом', 'Көріністі сипаттаңыз')
              : say('Опишите картинку. Например: уютная кофейня на Сортировке зимним вечером, гирлянды, пар над чашкой, фотореализм', 'Суретті сипаттаңыз')} />
        </label>
      )}

      {model.ref && (
        <div className="ais-refs">
          {shownRefs.map((r) => (
            <span className="ais-ref" key={r.key}><img src={r.preview} alt="" />
              <button type="button" onClick={() => setRefs((all) => all.filter((x) => x.key !== r.key))} aria-label={say('Убрать фото', 'Фотоны алып тастау')}><X size={14} /></button></span>
          ))}
          {shownRefs.length < maxRefs && (
            <button type="button" className="ais-ref-add" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="ais-spin" size={18} /> : <Camera size={18} />}
              <span>{model.text ? say('Своё фото (необязательно)', 'Өз фотоңыз') : say('Загрузить фото', 'Фото жүктеу')}</span>
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files)} />
        </div>
      )}

      <div className="ais-options">
        {model.aspects.length > 0 && !(usesRef && model.kind === 'video') && (
          <div className="ais-opt" role="radiogroup" aria-label={say('Формат', 'Пішім')}>
            {model.aspects.map((a) => <button type="button" role="radio" key={a} aria-checked={aspect === a} className={aspect === a ? 'is-on' : ''}
              onClick={() => setAspect(a)}><i className="ais-frame" style={{ aspectRatio: a.replace(':', ' / ') }} />{a}</button>)}
          </div>
        )}
        {model.durations.length > 0 && (
          <div className="ais-opt" role="radiogroup" aria-label={say('Длительность', 'Ұзақтығы')}>
            {model.durations.map((d) => <button type="button" role="radio" key={d} aria-checked={duration === d} className={duration === d ? 'is-on' : ''}
              onClick={() => setDuration(d)}>{d} {say('сек', 'сек')}</button>)}
          </div>
        )}
        {model.audio && (
          <button type="button" className={`ais-sound${audio ? ' is-on' : ''}`} aria-pressed={audio} onClick={() => setAudio(!audio)}>
            {audio ? <Volume2 size={16} /> : <VolumeX size={16} />}{audio ? say('Со звуком', 'Дыбыспен') : say('Без звука', 'Дыбыссыз')}</button>
        )}
      </div>

      {shownRefs.length > 0 && (
        <label className="ais-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          {say('На фото я или люди, которые согласны. Чужие фото без разрешения загружать нельзя.', 'Фотода мен немесе келісім берген адамдар.')}</label>
      )}

      <button type="submit" className="ais-btn ais-go" disabled={sending || short || !ready}>
        {sending ? <Loader2 className="ais-spin" size={18} /> : <Sparkles size={18} />}
        {say('Создать', 'Жасау')}<span className="ais-go-price">{view.free ? say('тест', 'тест') : `${price.toLocaleString('ru-RU')} ₸`}</span>
      </button>
      {short && <p className="ais-warn">{say(`Не хватает кредитов: на балансе ${balance}.`, `Кредит жетпейді: ${balance}.`)}</p>}
    </form>
  );
}

/* ------------------------------ gallery ------------------------------ */
function Tile({ job, say, onSeed, owner }: { job: Job; say: Say; owner: boolean; onSeed: (s: { kind: ModelKind; ref?: Ref; prompt?: string; model?: string }) => void }) {
  const url = job.result_url ? resultUrl(job.result_url) : '';
  const key = resultKey(job.result_url);
  async function share() {
    if (navigator.share) { try { await navigator.share({ title: job.title, url }); return; } catch { /* closed */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(url)}`, '_blank', 'noopener');
  }
  const ref = key ? { key, preview: url } : undefined;
  return (
    <li className={`ais-tile2 is-${job.status}`}>
      <div className="ais-tile2-media">
        {job.status === 'done' && url ? (job.kind === 'video'
          ? <video src={url} controls playsInline loop preload="metadata" />
          : <img src={url} alt={job.params.prompt || job.title} loading="lazy" />)
          : <div className="ais-tile2-wait">{job.status === 'failed'
            ? <span>{say('Не получилось', 'Шықпады')}{job.cost ? say(' — кредиты вернулись', ' — кредит қайтты') : ''}</span>
            : <><Loader2 className="ais-spin" size={26} /><span>{job.status_ru}</span></>}</div>}
      </div>
      <div className="ais-tile2-info">
        <strong>{job.title}{job.params.name ? ` · ${job.params.name}` : ''}</strong>
        {job.params.prompt && <p>{job.params.prompt}</p>}
        <div className="ais-job-actions">
          {job.status === 'done' && url && <>
            <a className="ais-icon" href={url} download target="_blank" rel="noopener" title={say('Скачать', 'Жүктеу')}><Download size={16} /></a>
            <button type="button" className="ais-icon" onClick={share} title={say('Отправить', 'Жіберу')}><Share2 size={16} /></button>
          </>}
          {job.status === 'done' && ref && <>
            <button type="button" className="ais-mini" onClick={() => onSeed({ kind: 'video', ref, prompt: '' })}><Film size={15} />{say('Оживить', 'Жандандыру')}</button>
            <button type="button" className="ais-mini" onClick={() => onSeed({ kind: 'upscale', ref, model: 'upscale' })}><Wand2 size={15} />{say('Улучшить', 'Жақсарту')}</button>
          </>}
          {owner && job.template === 'preset' && job.status === 'done' && (
            <button type="button" className="ais-mini" onClick={() => studioApi.setCover(job.params.preset, job.id)
              .then(() => toast.success(say('Теперь это обложка шаблона', 'Үлгі мұқабасы болды'))).catch((e) => toast.error(errText(e)))}>
              <ImageIcon size={15} />{say('Сделать обложкой', 'Мұқаба ету')}</button>
          )}
          {job.template === 'free' && job.params.prompt && (
            <button type="button" className="ais-icon" title={say('Повторить запрос', 'Қайталау')}
              onClick={() => onSeed({ kind: job.kind === 'video' ? 'video' : 'image', prompt: job.params.prompt, model: job.params.model })}><RotateCcw size={16} /></button>
          )}
        </div>
      </div>
    </li>
  );
}

/* ------------------------------ page ------------------------------ */
export default function AiStudioPage() {
  const { lang } = useLanguage();
  const kz = lang === 'kz';
  const say: Say = useCallback((ru, k) => (kz ? k : ru), [kz]);
  usePageSeo({
    title: say('ИИ-студия Сортировки — нейросети для фото и видео', 'Сортировка ЖИ-студиясы'),
    description: say('Veo, Kling, Nano Banana и другие нейросети в одном месте: создавайте фото и видео по описанию, оживляйте снимки, заказывайте поздравление от Деда Мороза.',
      'Veo, Kling, Nano Banana — бір жерде.'),
  });
  const [view, setView] = useState<StudioView | null>(null);
  const [error, setError] = useState('');
  const [ordering, setOrdering] = useState<Template | null>(null);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [toppingUp, setToppingUp] = useState(false);
  const [seed, setSeed] = useState<{ kind: ModelKind; ref?: Ref; prompt?: string; model?: string; n: number } | null>(null);

  const load = useCallback(() => studioApi.view().then(setView).catch((e) => setError(errText(e))), []);
  useEffect(() => { void load(); }, [load]);
  const working = view?.mine?.jobs.some((j) => j.status === 'queued' || j.status === 'running');
  useEffect(() => {
    if (!working) return undefined;
    const timer = window.setInterval(() => { void load(); }, 6000);
    return () => window.clearInterval(timer);
  }, [working, load]);

  const needLogin = useCallback(() => { if (getAccountToken()) return false; askLogin(say); return true; }, [say]);

  if (error && !view) return <Layout><main className="ais"><div className="ais-in ais-empty">{error}</div></main></Layout>;
  if (!view) return <Layout><main className="ais"><div className="ais-in ais-empty"><Loader2 className="ais-spin" /></div></main></Layout>;
  const pending = view.mine?.topups.filter((t) => t.status === 'pending') ?? [];

  return (
    <Layout>
      <main className="ais">
        {view.owner_test && <div className="ais-test">{say('Тестовый режим: страницу видите только вы, генерации бесплатные для вас.', 'Тест режимі.')}</div>}
        <header className="ais-in ais-top">
          <div>
            <h1>{say('ИИ-студия', 'ЖИ-студия')}</h1>
            <p>{say('Лучшие нейросети мира для фото и видео — на русском и в тенге.', 'Әлемдік үздік нейрожелілер — теңгемен.')}</p>
          </div>
          {view.mine ? (
            <div className="ais-wallet">
              <Wallet size={18} /><span><b>{view.mine.balance.toLocaleString('ru-RU')}</b> {say('кредитов', 'кредит')}</span>
              <button type="button" className="ais-mini is-light" onClick={() => setToppingUp(true)}>{say('Пополнить', 'Толтыру')}</button>
            </div>
          ) : <button type="button" className="ais-btn is-light" onClick={() => askLogin(say)}>{say('Войти', 'Кіру')}</button>}
        </header>
        {pending.map((t) => <p key={t.id} className="ais-in ais-pending">{say(`Пополнение ${t.code} на ${money(t.amount)} проверяем`, `${t.code} тексерілуде`)}</p>)}

        <Presets presets={view.presets} say={say} onPick={(p) => { if (!needLogin()) setPreset(p); }} />

        <h2 className="ais-in ais-h2 ais-studio-title">{say('Студия: своими словами', 'Студия: өз сөзіңізбен')}</h2>
        <div className="ais-in ais-work">
          <Composer view={view} say={say} seed={seed} needLogin={needLogin} onOrdered={() => void load()} />
          <section className="ais-gallery" aria-label={say('Мои работы', 'Менің жұмыстарым')}>
            <h2 className="ais-h2">{say('Мои работы', 'Менің жұмыстарым')}</h2>
            {view.mine?.jobs.length ? (
              <ul className="ais-grid">{view.mine.jobs.map((j) => <Tile key={j.id} job={j} say={say} owner={view.free} onSeed={(s) => setSeed({ ...s, n: Date.now() })} />)}</ul>
            ) : <p className="ais-muted">{say('Здесь появятся ваши фото и видео. Напишите запрос слева и нажмите «Создать».', 'Мұнда жұмыстарыңыз шығады.')}</p>}
          </section>
        </div>

        <section className="ais-in">
          <h2 className="ais-h2">{say('Поздравления', 'Құттықтаулар')}</h2>
          <div className="ais-effects">
            {view.catalog.map((t) => (
              <button type="button" key={t.id} className={`ais-effect${t.id === 'ded_moroz' ? ' is-feature' : ''}`} onClick={() => { if (!needLogin()) setOrdering(t); }}>
                {t.id === 'ded_moroz' && <img src={COVERS.ded_moroz} alt="" />}
                <span className="ais-effect-label"><strong>{t.title}</strong><span>{t.about}</span><b>{money(t.price)}</b></span>
              </button>
            ))}
          </div>
        </section>

        <p className="ais-in ais-fine">{say('Если генерация не получилась, кредиты вернутся на баланс сами. Ваши фото хранятся 7 дней, готовые картинки — 30 дней: скачайте то, что нравится. Запросы проверяются: нельзя реальных известных людей, откровенное, насилие и политику.',
          'Генерация шықпаса, кредит өзі қайтады.')}</p>

        {ordering && <OrderSheet template={ordering} view={view} say={say} onClose={() => setOrdering(null)}
          onOrdered={() => { setOrdering(null); void load(); }} />}
        {preset && <PresetSheet preset={preset} view={view} say={say} needLogin={needLogin} onClose={() => setPreset(null)}
          onOrdered={() => { setPreset(null); void load(); }} />}
        {toppingUp && <TopupSheet view={view} say={say} onClose={() => setToppingUp(false)} onMade={() => void load()} />}
      </main>
    </Layout>
  );
}
