/**
 * ИИ-студия — /ai-studio: a studio in the manner of Higgsfield. The resident writes a prompt, picks the model (pictures,
 * video, upscale), format, length and sound, may start from his own picture, and keeps every result in his gallery,
 * from where a picture goes on into a video or an upscale. Ready effects (Ded Moroz by name, a living photo, a card) sit beside.
 * Credits are topped up by a Kaspi transfer that the owner confirms; a failed generation gives the credits back.
 * While the studio is switched off the page answers 404 to everyone but the owner (test mode).
 */
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Copy, Download, Film, Flame, Gift, ImageIcon, Link2, Loader2, Maximize2, MessageCircle, RotateCcw, Share2, Sparkles, Volume2, VolumeX, Wallet, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { useLanguage } from '@/contexts/LanguageContext';
import { usePageSeo } from '@/hooks/usePageSeo';
import { getAccountToken } from '@/lib/accountApi';
import { openAuthPrompt } from '@/lib/localAuth';
import { shrinkPhoto } from '@/lib/photo';
import { absoluteUrl, resultKey, resultUrl, studioApi, type Job, type ModelKind, type Preset, type StudioModel, type StudioView, type Template, type TemplateId, type Topup } from '@/lib/aiStudio';
import '@/styles/ai-studio.css';

type Say = (ru: string, kz: string) => string;
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Не получилось, попробуйте ещё раз');
const money = (n: number) => `${n.toLocaleString('ru-RU')} ₸`;

const COVERS: Record<TemplateId, string> = { ded_moroz: '/ai-art/ded-moroz.webp', animate: '', card: '' };
const MOTION_RU: Record<string, string> = { smile: 'Улыбаются и моргают', snow: 'Идёт снег', wave: 'Машут рукой' };
const STYLE_RU: Record<string, string> = { snow: 'Снежный вечер', fairy: 'Как советская открытка', fireworks: 'Салют' };

const PENDING_KEY = 'ais-pending-preset';
const shareText = (say: Say, title: string) => say(`Смотри, что я сделал(а) в ИИ-студии Сортировки — «${title}». Сделай так же:`,
  `Сортировка ЖИ-студиясында жасадым — «${title}». Сен де жаса:`);
const presetLink = (id: string) => `${window.location.origin}/ai-studio?t=${encodeURIComponent(id)}`;
const minutes = (seconds: number, say: Say) => (seconds < 60 ? say(`~${seconds} сек`, `~${seconds} сек`) : say(`~${Math.round(seconds / 60)} мин`, `~${Math.round(seconds / 60)} мин`));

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
  const popular = [...presets].filter((p) => p.uses > 0).sort((a, b) => b.uses - a.uses).slice(0, 8);
  const card = (p: Preset) => (
    <li key={p.id}>
      <button type="button" className={`ais-preset g-${groups.indexOf(p.group)}`} onClick={() => onPick(p)}>
        {p.cover ? <Cover url={p.cover} kind={p.kind} /> : <span className="ais-preset-art" aria-hidden="true">{p.kind === 'video' ? <Film size={28} /> : <ImageIcon size={28} />}</span>}
        {p.badge && <em className={`ais-badge is-${p.badge}`}>{p.badge === 'hit' ? <><Flame size={12} />{say('Хит', 'Хит')}</> : say('Новое', 'Жаңа')}</em>}
        <span className="ais-preset-label">
          <strong>{p.title}</strong>
          <span>{p.about}</span>
          <b>{p.kind === 'video' ? say('видео · ', 'бейне · ') : say('фото · ', 'фото · ')}{money(p.price)}
            {p.uses >= 10 && <i className="ais-uses">{say(` · сделали ${p.uses}`, ` · ${p.uses} рет`)}</i>}</b>
        </span>
      </button>
    </li>
  );
  return (
    <section className="ais-in ais-presets" id="ais-presets" aria-label={say('Шаблоны', 'Үлгілер')}>
      <div className="ais-presets-head">
        <h2 className="ais-h2">{say('Шаблоны: одно фото — и готово', 'Үлгілер: бір фото — болды')}</h2>
        <div className="ais-opt" role="tablist">
          <button type="button" role="tab" aria-selected={!group} className={!group ? 'is-on' : ''} onClick={() => setGroup('')}>{say('Все', 'Барлығы')}</button>
          {groups.map((g) => <button type="button" role="tab" key={g} aria-selected={group === g} className={group === g ? 'is-on' : ''} onClick={() => setGroup(g)}>{g}</button>)}
        </div>
      </div>
      {group ? <ul className="ais-preset-grid">{shown.map(card)}</ul> : (
        <div className="ais-rows">
          {popular.length >= 3 && <div className="ais-row"><h3><Flame size={15} />{say('Популярное на Сортировке', 'Сортировкада танымал')}</h3><ul className="ais-strip">{popular.map(card)}</ul></div>}
          {groups.map((g) => (
            <div className="ais-row" key={g}>
              <h3>{g}<button type="button" onClick={() => setGroup(g)}>{say('Все', 'Барлығы')} {presets.filter((p) => p.group === g).length}</button></h3>
              <ul className="ais-strip">{presets.filter((p) => p.group === g).map(card)}</ul>
            </div>
          ))}
        </div>
      )}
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
        {!preview && <ul className="ais-tips">
          <li className="is-good">{say('Лицо крупно, смотрит в камеру', 'Бет ірі, камераға қарайды')}</li>
          <li className="is-good">{say('Светло, без фильтров', 'Жарық, сүзгісіз')}</li>
          <li className="is-bad">{say('Тёмные очки, маска, лицо в тени', 'Қара көзілдірік, маска, көлеңке')}</li>
          <li className="is-bad">{say('Много людей мелко', 'Көп адам, ұсақ')}</li>
        </ul>}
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
/** One tap adds a touch to the prompt. */
const IDEAS: Record<'image' | 'video', string[]> = {
  image: ['фотореализм', 'кинематографичный свет', 'закат', 'зимний вечер и гирлянды', 'аниме', 'как картина маслом', 'вид сверху', 'крупный план'],
  video: ['камера летит следом', 'медленное приближение', 'облёт вокруг', 'падает снег', 'закат', 'замедленная съёмка', 'дрон над городом'],
};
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
  const [improving, setImproving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLFormElement>(null);

  async function improve() {
    if (needLogin() || !model) return;
    setImproving(true);
    try { setPrompt((await studioApi.improve(prompt, model.kind)).prompt); } catch (e) { toast.error(errText(e)); } finally { setImproving(false); }
  }
  const addIdea = (idea: string) => setPrompt((p) => (p.trim() ? `${p.trim().replace(/[.,]$/, '')}, ${idea}` : idea));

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
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={1500} rows={4} enterKeyHint="done"
            placeholder={model.kind === 'video'
              ? say('Опишите сцену: кто в кадре, что происходит, как движется камера. Например: рыжая лиса бежит по заснеженному лесу, закат, камера летит следом', 'Көріністі сипаттаңыз')
              : say('Опишите картинку. Например: уютная кофейня на Сортировке зимним вечером, гирлянды, пар над чашкой, фотореализм', 'Суретті сипаттаңыз')} />
        </label>
      )}
      {model.kind !== 'upscale' && (
        <div className="ais-ideas">
          <button type="button" className="ais-mini is-ember" onClick={improve} disabled={improving || prompt.trim().length < 3}>
            {improving ? <Loader2 className="ais-spin" size={14} /> : <Wand2 size={14} />}{say('Улучшить запрос', 'Сұранысты жақсарту')}</button>
          {IDEAS[model.kind === 'video' ? 'video' : 'image'].map((idea) => (
            <button type="button" key={idea} className="ais-idea" onClick={() => addIdea(idea)}>+ {idea}</button>
          ))}
        </div>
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
type Seed = { kind: ModelKind; ref?: Ref; prompt?: string; model?: string };

/** While a job runs: its steps with the current one lit, and about how long is left. */
function Waiting({ job, say }: { job: Job; say: Say }) {
  const steps = job.progress?.steps ?? [];
  const at = job.progress?.step ?? 0;
  return (
    <div className="ais-tile2-wait">
      <Loader2 className="ais-spin" size={24} />
      {steps.length > 0 ? (
        <ol className="ais-steps">{steps.map((name, n) => <li key={name} className={n < at ? 'is-done' : n === at ? 'is-now' : ''}>{name}</li>)}</ol>
      ) : <span>{job.status_ru}</span>}
      {!!job.progress?.eta && <span className="ais-eta">{say('осталось', 'қалды')} {minutes(job.progress.eta, say)}</span>}
    </div>
  );
}

/** A finished work over the whole screen with the big actions: save, send, go on from it. */
function Viewer({ job, say, owner, onClose, onSeed, onAgain }: {
  job: Job; say: Say; owner: boolean; onClose: () => void; onSeed: (s: Seed) => void; onAgain: (presetId: string) => void;
}) {
  const url = resultUrl(job.result_url || '');
  const link = absoluteUrl(job.result_url || '');
  const key = resultKey(job.result_url);
  const ref = key ? { key, preview: url } : undefined;
  const invite = job.template === 'preset' ? presetLink(job.params.preset) : `${window.location.origin}/ai-studio`;
  const message = `${shareText(say, job.title)} ${invite}\n${link}`;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  async function share() {
    if (navigator.share) { try { await navigator.share({ title: job.title, text: shareText(say, job.title), url: invite }); return; } catch { /* closed */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
  }
  const copy = () => navigator.clipboard?.writeText(link).then(() => toast.success(say('Ссылка скопирована', 'Сілтеме көшірілді')));
  const go = (seed: Seed) => { onClose(); onSeed(seed); };
  return (
    <div className="ais-viewer" role="dialog" aria-modal="true" aria-label={job.title}>
      <button type="button" className="ais-close ais-viewer-close" onClick={onClose} aria-label={say('Закрыть', 'Жабу')}><X size={22} /></button>
      <div className="ais-viewer-media">
        {job.kind === 'video' ? <video src={url} controls autoPlay playsInline loop /> : <img src={url} alt={job.params.prompt || job.title} />}
      </div>
      <div className="ais-viewer-bar">
        <strong>{job.title}{job.params.name ? ` · ${job.params.name}` : ''}</strong>
        <div className="ais-viewer-actions">
          <a className="ais-btn is-small" href={url} download target="_blank" rel="noopener"><Download size={17} />{say('Скачать', 'Жүктеу')}</a>
          <a className="ais-btn is-small is-wa" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener"><MessageCircle size={17} />WhatsApp</a>
          <button type="button" className="ais-mini" onClick={share}><Share2 size={15} />{say('Поделиться', 'Бөлісу')}</button>
          <button type="button" className="ais-mini" onClick={copy}><Link2 size={15} />{say('Ссылка', 'Сілтеме')}</button>
          {ref && <button type="button" className="ais-mini" onClick={() => go({ kind: 'video', ref, prompt: '' })}><Film size={15} />{say('Оживить', 'Жандандыру')}</button>}
          {ref && <button type="button" className="ais-mini" onClick={() => go({ kind: 'upscale', ref, model: 'upscale' })}><Wand2 size={15} />{say('Улучшить ×2', 'Жақсарту ×2')}</button>}
          {job.template === 'preset' && <button type="button" className="ais-mini" onClick={() => { onClose(); onAgain(job.params.preset); }}><RotateCcw size={15} />{say('Ещё вариант', 'Тағы нұсқа')}</button>}
          {job.template === 'free' && job.params.prompt && <button type="button" className="ais-mini"
            onClick={() => go({ kind: job.kind === 'video' ? 'video' : 'image', prompt: job.params.prompt, model: job.params.model })}><RotateCcw size={15} />{say('Повторить', 'Қайталау')}</button>}
          {owner && job.template === 'preset' && <button type="button" className="ais-mini" onClick={() => studioApi.setCover(job.params.preset, job.id)
            .then(() => toast.success(say('Теперь это обложка шаблона', 'Үлгі мұқабасы болды'))).catch((e) => toast.error(errText(e)))}><ImageIcon size={15} />{say('Сделать обложкой', 'Мұқаба ету')}</button>}
        </div>
        <p className="ais-muted">{say('Создано ИИ в студии Сортировки. Картинки хранятся 30 дней — скачайте, что нравится.', 'ЖИ жасаған. 30 күн сақталады.')}</p>
      </div>
    </div>
  );
}

function Tile({ job, say, onOpen }: { job: Job; say: Say; onOpen: (job: Job) => void }) {
  const url = job.result_url ? resultUrl(job.result_url) : '';
  const done = job.status === 'done' && !!url;
  return (
    <li className={`ais-tile2 is-${job.status}`}>
      {done ? (
        <button type="button" className="ais-tile2-media" onClick={() => onOpen(job)} aria-label={say(`Открыть: ${job.title}`, `Ашу: ${job.title}`)}>
          {job.kind === 'video' ? <video src={url} muted playsInline loop autoPlay preload="metadata" /> : <img src={url} alt={job.params.prompt || job.title} loading="lazy" />}
          {job.kind === 'video' && <span className="ais-play" aria-hidden="true"><Film size={14} /></span>}
        </button>
      ) : (
        <div className="ais-tile2-media">{job.status === 'failed'
          ? <div className="ais-tile2-wait"><span>{say('Не получилось', 'Шықпады')}{job.cost ? say(' — кредиты вернулись', ' — кредит қайтты') : ''}</span>
            {job.error && <small>{job.error.slice(0, 120)}</small>}</div>
          : <Waiting job={job} say={say} />}</div>
      )}
      <div className="ais-tile2-info">
        <strong>{job.title}{job.params.name ? ` · ${job.params.name}` : ''}</strong>
        {job.params.prompt && <p>{job.params.prompt}</p>}
      </div>
    </li>
  );
}

/* ------------------------------ hero ------------------------------ */
function Hero({ view, say, onTry }: { view: StudioView; say: Say; onTry: () => void }) {
  const shows = view.presets.filter((p) => p.cover).slice(0, 8);
  const gift = view.welcome_credits > 0 && (!view.mine || view.mine.jobs.length === 0);
  return (
    <section className="ais-hero">
      <div className="ais-in ais-hero-grid">
        <div className="ais-hero-text">
          <h1>{say('Ваше фото — в любом образе. За минуту.', 'Фотоңыз — кез келген бейнеде. Бір минутта.')}</h1>
          <p>{say('Космонавт, герой мультика, всадник в степи, Дед Мороз, который назовёт ребёнка по имени. Лучшие нейросети мира — на русском, оплата Kaspi.',
            'Ғарышкер, мультфильм кейіпкері, даладағы шабандоз, Аяз Ата. Әлемдік үздік нейрожелілер — Kaspi арқылы.')}</p>
          <button type="button" className="ais-btn ais-hero-cta" onClick={onTry}>
            {gift ? <><Gift size={18} />{say('Попробовать бесплатно', 'Тегін көру')}</> : <><Sparkles size={18} />{say('Выбрать шаблон', 'Үлгі таңдау')}</>}
          </button>
          {gift && <p className="ais-hero-note">{say('Первая работа — в подарок. Нужен только номер телефона.', 'Алғашқы жұмыс — сыйлық. Тек телефон нөмірі керек.')}</p>}
        </div>
        <div className="ais-show" aria-hidden="true">
          {shows.length >= 3 ? shows.map((p) => <span key={p.id} className="ais-show-item"><Cover url={p.cover || ''} kind={p.kind} /><em>{p.title}</em></span>)
            : <span className="ais-show-item is-solo"><img src={COVERS.ded_moroz} alt="" /><em>{say('Видео от Деда Мороза', 'Аяз Атадан бейне')}</em></span>}
        </div>
      </div>
      <ol className="ais-in ais-how">
        <li><b>1</b><span><strong>{say('Выберите шаблон', 'Үлгі таңдаңыз')}</strong>{say('или опишите идею своими словами', 'немесе идеяңызды жазыңыз')}</span></li>
        <li><b>2</b><span><strong>{say('Загрузите фото', 'Фото жүктеңіз')}</strong>{say('лицо крупно — и всё', 'бет ірі көрінсін')}</span></li>
        <li><b>3</b><span><strong>{say('Получите результат', 'Нәтиже алыңыз')}</strong>{say('за 30 секунд — 3 минуты', '30 секундтан 3 минутқа дейін')}</span></li>
      </ol>
    </section>
  );
}

/* ------------------------------ page ------------------------------ */
export default function AiStudioPage() {
  const { lang } = useLanguage();
  const kz = lang === 'kz';
  const say: Say = useCallback((ru, k) => (kz ? k : ru), [kz]);
  usePageSeo({
    title: say('ИИ-студия Сортировки — ваше фото в любом образе', 'Сортировка ЖИ-студиясы'),
    description: say('Космонавт, герой мультика, всадник в степи, видео от Деда Мороза с именем ребёнка. Veo, Kling, Nano Banana — на русском, оплата Kaspi. Первая работа бесплатно.',
      'Veo, Kling, Nano Banana — Kaspi арқылы. Алғашқы жұмыс тегін.'),
  });
  const [view, setView] = useState<StudioView | null>(null);
  const [error, setError] = useState('');
  const [ordering, setOrdering] = useState<Template | null>(null);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [toppingUp, setToppingUp] = useState(false);
  const [opened, setOpened] = useState<Job | null>(null);
  const [seed, setSeed] = useState<(Seed & { n: number }) | null>(null);
  const known = useRef<Map<number, string>>(new Map());
  const deepLinked = useRef(false);

  const load = useCallback(() => studioApi.view().then((next) => {
    if (next.welcome > 0) toast.success(say(`Вам подарок: ${next.welcome} кредитов — первая работа бесплатно 🎁`, `Сыйлық: ${next.welcome} кредит 🎁`), { duration: 6000 });
    // a work that finished while the page was open: say so and offer to open it
    for (const job of next.mine?.jobs ?? []) {
      const before = known.current.get(job.id);
      if (before && before !== 'done' && job.status === 'done') {
        toast.success(say(`Готово: ${job.title}`, `Дайын: ${job.title}`), { action: { label: say('Открыть', 'Ашу'), onClick: () => setOpened(job) }, duration: 10000 });
      }
      known.current.set(job.id, job.status);
    }
    setView(next);
  }).catch((e) => setError(errText(e))), [say]);
  useEffect(() => { void load(); }, [load]);
  const working = view?.mine?.jobs.some((j) => j.status === 'queued' || j.status === 'running');
  useEffect(() => {
    if (!working) return undefined;
    const timer = window.setInterval(() => { void load(); }, 5000);
    return () => window.clearInterval(timer);
  }, [working, load]);

  const needLogin = useCallback((presetId?: string) => {
    if (getAccountToken()) return false;
    try { if (presetId) sessionStorage.setItem(PENDING_KEY, presetId); } catch { /* storage off */ }
    askLogin(say);
    return true;
  }, [say]);
  const openPreset = useCallback((p: Preset) => { if (!needLogin(p.id)) setPreset(p); }, [needLogin]);

  // ?t=<template> from a shared link, or the template chosen just before signing in
  useEffect(() => {
    if (!view || deepLinked.current) return;
    deepLinked.current = true;
    let wanted = new URLSearchParams(window.location.search).get('t') || '';
    try { wanted ||= sessionStorage.getItem(PENDING_KEY) || ''; if (getAccountToken()) sessionStorage.removeItem(PENDING_KEY); } catch { /* storage off */ }
    const found = view.presets.find((p) => p.id === wanted);
    if (found) openPreset(found);
  }, [view, openPreset]);

  if (error && !view) return <Layout><main className="ais"><div className="ais-in ais-empty">{error}</div></main></Layout>;
  if (!view) return <Layout><main className="ais"><div className="ais-in ais-empty"><Loader2 className="ais-spin" /></div></main></Layout>;
  const pending = view.mine?.topups.filter((t) => t.status === 'pending') ?? [];
  const toPresets = () => document.getElementById('ais-presets')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <Layout>
      <main className="ais">
        {view.owner_test && <div className="ais-test">{say('Тестовый режим: страницу видите только вы, генерации бесплатные для вас.', 'Тест режимі.')}</div>}
        <div className="ais-in ais-bar">
          <span className="ais-brand"><Sparkles size={16} />{say('ИИ-студия Сортировки', 'Сортировка ЖИ-студиясы')}</span>
          {view.mine ? (
            <div className="ais-wallet">
              <Wallet size={16} /><span><b>{view.mine.balance.toLocaleString('ru-RU')}</b> {say('кредитов', 'кредит')}</span>
              <button type="button" className="ais-mini is-light" onClick={() => setToppingUp(true)}>{say('Пополнить', 'Толтыру')}</button>
            </div>
          ) : <button type="button" className="ais-mini is-light" onClick={() => askLogin(say)}>{say('Войти', 'Кіру')}</button>}
        </div>
        {pending.map((t) => <p key={t.id} className="ais-in ais-pending">{say(`Пополнение ${t.code} на ${money(t.amount)} проверяем — кредиты придут сами`, `${t.code} тексерілуде`)}</p>)}

        <Hero view={view} say={say} onTry={toPresets} />

        <Presets presets={view.presets} say={say} onPick={openPreset} />

        <h2 className="ais-in ais-h2 ais-studio-title">{say('Студия: своими словами', 'Студия: өз сөзіңізбен')}</h2>
        <div className="ais-in ais-work">
          <Composer view={view} say={say} seed={seed} needLogin={() => needLogin()} onOrdered={() => void load()} />
          <section className="ais-gallery" aria-label={say('Мои работы', 'Менің жұмыстарым')}>
            <h2 className="ais-h2">{say('Мои работы', 'Менің жұмыстарым')}</h2>
            {view.mine?.jobs.length ? (
              <ul className="ais-grid">{view.mine.jobs.map((j) => <Tile key={j.id} job={j} say={say} onOpen={setOpened} />)}</ul>
            ) : <p className="ais-muted">{say('Здесь появятся ваши фото и видео. Выберите шаблон выше или напишите идею своими словами.', 'Мұнда жұмыстарыңыз шығады.')}</p>}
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

        <details className="ais-in ais-rules">
          <summary>{say('Правила студии', 'Студия ережелері')}</summary>
          <ul>
            <li>{say('1 кредит = 1 ₸. Цена видна на кнопке до того, как вы нажмёте «Создать». Кредиты не сгорают.', '1 кредит = 1 ₸. Баға батырмада көрінеді. Кредит күймейді.')}</li>
            <li>{say('Если работа не получилась, кредиты сами возвращаются на баланс.', 'Жұмыс шықпаса, кредит өзі қайтады.')}</li>
            <li>{say('Загружайте только свои фото или фото людей, которые согласны. Детей — только в детских шаблонах.', 'Тек өз фотоңызды немесе келісім берген адамдардың фотосын жүктеңіз.')}</li>
            <li>{say('Нельзя: откровенное, насилие, наркотики, реальные известные люди и политики, поддельные документы и чужие логотипы. Такие запросы студия не примет.', 'Болмайды: ашық-шашық, зорлық, есірткі, белгілі адамдар, саясат, жалған құжаттар.')}</li>
            <li>{say('Ваши фото хранятся 7 дней, готовые картинки — 30 дней, потом удаляются. Мы не публикуем ваши работы без вашего согласия.', 'Фото 7 күн, дайын суреттер 30 күн сақталады.')}</li>
            <li>{say('Всё, что создано здесь, сделано искусственным интеллектом — не выдавайте это за настоящие фото и документы.', 'Мұнда жасалғанның бәрін ЖИ жасаған.')}</li>
            <li>{say('Вопросы и возврат пополнения — в WhatsApp +7 700 428 02 80.', 'Сұрақтар — WhatsApp +7 700 428 02 80.')}</li>
          </ul>
        </details>

        {ordering && <OrderSheet template={ordering} view={view} say={say} onClose={() => setOrdering(null)}
          onOrdered={() => { setOrdering(null); void load(); }} />}
        {preset && <PresetSheet preset={preset} view={view} say={say} needLogin={() => needLogin(preset.id)} onClose={() => setPreset(null)}
          onOrdered={() => { setPreset(null); void load(); }} />}
        {toppingUp && <TopupSheet view={view} say={say} onClose={() => setToppingUp(false)} onMade={() => void load()} />}
        {opened && <Viewer job={opened} say={say} owner={view.free} onClose={() => setOpened(null)}
          onSeed={(next) => setSeed({ ...next, n: Date.now() })}
          onAgain={(id) => { const p = view.presets.find((x) => x.id === id); if (p) openPreset(p); }} />}
      </main>
    </Layout>
  );
}
