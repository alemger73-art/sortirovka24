import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowUpRight, Camera, Check, Clapperboard, Gift, History,
  ImagePlus, Loader2, Lock, Package, Sparkles, Trash2, UploadCloud, Wand2, X,
} from 'lucide-react';
import Layout from '@/components/Layout';
import { useLanguage } from '@/contexts/LanguageContext';
import { getAccountToken } from '@/lib/accountApi';
import { aiStudioApi, type StudioCatalogue, type StudioDraft, type StudioInput } from '@/lib/aiStudioApi';
import '@/styles/ai-studio.css';

const icons = { image: ImagePlus, photoshoot: Camera, retouch: Wand2, product: Package,
  animate: Sparkles, ad: Clapperboard, greeting: Gift };
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const money = (n: number) => new Intl.NumberFormat('ru-RU').format(n) + ' ₸';

export default function AIStudio() {
  const { lang } = useLanguage();
  const tr = (ru: string, kz: string) => lang === 'kz' ? kz : ru;
  const [catalogue, setCatalogue] = useState<StudioCatalogue | null>(null);
  const [serviceId, setServiceId] = useState('photoshoot');
  const [styleId, setStyleId] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [consent, setConsent] = useState(false);
  const [drafts, setDrafts] = useState<StudioDraft[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [catalogueError, setCatalogueError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState('');
  const [message, setMessage] = useState<{kind: 'success' | 'error'; text: string} | null>(null);
  const [tab, setTab] = useState<'create' | 'history'>('create');
  const uploadRef = useRef<HTMLInputElement>(null);
  const authenticated = Boolean(getAccountToken());
  const service = catalogue?.services.find(item => item.id === serviceId);
  const currentStyle = service?.styles.find(item => item.id === styleId) || service?.styles[0];
  const needsText = ['image', 'ad', 'greeting'].includes(serviceId);
  const showPhoto = serviceId !== 'image';
  const valid = Boolean(service && currentStyle && (!service.reference_required || file) &&
    (!file || consent) && (!needsText || description.trim().length >= 3));

  async function loadCatalogue() {
    setCatalogueError(false);
    try { setCatalogue(await aiStudioApi.catalogue()); }
    catch { setCatalogueError(true); }
  }
  useEffect(() => { void loadCatalogue(); }, []);
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  async function loadHistory() {
    setHistoryLoading(true); setHistoryError(false);
    try { setDrafts(await aiStudioApi.drafts()); }
    catch { setHistoryError(true); }
    finally { setHistoryLoading(false); }
  }
  useEffect(() => { if (authenticated) void loadHistory(); }, [authenticated]);

  function chooseFile(selected?: File) {
    if (!selected) return;
    if (!ACCEPTED_TYPES.includes(selected.type) || selected.size > MAX_FILE_SIZE) {
      setMessage({ kind: 'error', text: tr('Выберите JPG, PNG или WebP до 10 МБ.', '10 МБ-қа дейінгі JPG, PNG немесе WebP таңдаңыз.') });
      return;
    }
    setFile(selected); setConsent(false); setMessage(null);
  }
  function clearFile() {
    setFile(null); setConsent(false);
    if (uploadRef.current) uploadRef.current.value = '';
  }
  function chooseService(id: string) {
    if (saving || id === serviceId) return;
    setServiceId(id); setStyleId(''); setDescription(''); clearFile(); setMessage(null);
  }
  function errorText(error: unknown) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'draft_limit_reached') return tr('Лимит черновиков: 30. Удалите ненужные в истории.', 'Нобайлар шегі: 30. Қажетсіз нобайларды жойыңыз.');
    return tr('Не удалось выполнить запрос. Попробуйте ещё раз.', 'Сұрауды орындау мүмкін болмады. Қайталап көріңіз.');
  }
  async function saveDraft() {
    if (!valid || !service || !currentStyle || saving || !authenticated) return;
    setSaving(true); setMessage(null);
    const input: StudioInput = {service_id: service.id, style_id: currentStyle.id,
      description: description.trim(), reference_present: Boolean(file), reference_consent: consent};
    try {
      const quote = await aiStudioApi.quote(input);
      if (quote.price_kzt !== service.price_kzt || quote.mode !== 'preview') {
        await loadCatalogue();
        throw new Error('price_changed');
      }
      const result = await aiStudioApi.save(input);
      setDrafts(previous => [result, ...previous.filter(item => item.id !== result.id)]);
      setMessage({kind:'success', text:tr('Черновик сохранён. Деньги не списаны, фотография не отправлена.', 'Нобай сақталды. Ақша алынған жоқ, фото жіберілген жоқ.')});
      clearFile(); setDescription('');
    } catch (error) { setMessage({kind:'error', text:errorText(error)}); }
    finally { setSaving(false); }
  }
  async function removeDraft(id: string) {
    if (deleting) return;
    setDeleting(id);
    try { await aiStudioApi.delete(id); setDrafts(previous => previous.filter(item => item.id !== id)); }
    catch (error) { setMessage({kind:'error', text:errorText(error)}); }
    finally { setDeleting(''); }
  }

  return (
    <Layout hideFooter>
      <div className="s24-studio">
        <div className="s24-studio-container">
          <div className="s24-studio-top">
            <Link to="/more" className="s24-studio-back"><ArrowLeft size={18}/>{tr('Все сервисы','Барлық қызметтер')}</Link>
            <span className="s24-studio-mode"><span/>{tr('Предпросмотр','Алдын ала қарау')}</span>
          </div>
          <section className="s24-studio-hero">
            <div className="s24-studio-hero__copy">
              <div className="s24-studio-brand"><Sparkles size={21}/> S24 AI STUDIO</div>
              <h1>{tr('Твоя идея.', 'Сіздің идеяңыз.')}<br/><span>{tr('Твои возможности.', 'Сіздің мүмкіндігіңіз.')}</span></h1>
              <p>{tr('Фотографии, видео и реклама с искусственным интеллектом.', 'Жасанды интеллектпен фотосурет, видео және жарнама жасау.')}</p>
            </div>
            <div className="s24-studio-hero__art" aria-hidden="true">
              <div className="s24-orbit s24-orbit-one"/><div className="s24-orbit s24-orbit-two"/>
              <div className="s24-studio-art-card art-card-one"><Camera size={38}/></div>
              <div className="s24-studio-art-card art-card-two"><Clapperboard size={52}/></div>
              <div className="s24-studio-art-card art-card-three"><Sparkles size={31}/></div>
            </div>
          </section>
          <div className="s24-studio-tabs" role="tablist" aria-label={tr('Студия','Студия')}>
            <button role="tab" aria-selected={tab === 'create'} className={tab === 'create' ? 'active' : ''} onClick={()=>setTab('create')}><Sparkles size={17}/>{tr('Создать','Жасау')}</button>
            <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'active' : ''} onClick={()=>{setTab('history'); setMessage(null); if(authenticated) void loadHistory();}}><History size={17}/>{tr('Мои черновики','Нобайларым')}</button>
          </div>
          {catalogueError && <div role="alert" className="s24-studio-notice">{tr('Каталог пока недоступен.','Каталог қолжетімсіз.')} <button onClick={()=>void loadCatalogue()}>{tr('Обновить','Жаңарту')}</button></div>}
          {!catalogue && !catalogueError && <div className="s24-studio-loading"><Loader2 className="animate-spin" size={20}/>{tr('Загрузка студии…','Студия жүктелуде…')}</div>}
          {message && <div className={`s24-studio-message ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>{message.kind === 'success' && <Check size={18}/>}<span>{message.text}</span><button aria-label={tr('Закрыть','Жабу')} onClick={()=>setMessage(null)}><X size={16}/></button></div>}
          {catalogue && tab === 'create' && (
            <div className="s24-studio-workspace" role="tabpanel">
              <section className="s24-studio-services">
                <div className="s24-studio-heading"><h2>{tr('Что создадим?','Не жасаймыз?')}</h2></div>
                <div className="s24-studio-grid">
                  {catalogue.services.map(item => {
                    const Icon = icons[item.id as keyof typeof icons] || Sparkles;
                    return <button key={item.id} disabled={saving} aria-pressed={serviceId === item.id} onClick={()=>chooseService(item.id)}
                      className={`s24-studio-service service-${item.id} ${serviceId === item.id ? 'selected' : ''}`}>
                      <div className="s24-studio-service-icon"><Icon size={24}/></div>
                      <div className="s24-studio-service-text">
                        <strong>{lang === 'kz' ? item.title_kz : item.title_ru}</strong>
                        <span>{lang === 'kz' ? item.description_kz : item.description_ru}</span>
                      </div>
                      <div className="s24-studio-service-bottom"><b>{money(item.price_kzt)}</b><ArrowUpRight size={16}/></div>
                    </button>;
                  })}
                </div>
              </section>
              {service && <section className="s24-studio-editor">
                <div className="s24-studio-heading"><h2>{lang === 'kz' ? service.title_kz : service.title_ru}</h2><span>{service.media === 'video' ? service.duration_seconds + tr(' сек.',' сек.') : tr('1 фото','1 фото')}</span></div>
                {showPhoto && <div className="s24-studio-field">
                  <label>{tr('Исходная фотография','Бастапқы фотосурет')} {!service.reference_required && <span>{tr('необязательно','міндетті емес')}</span>}</label>
                  <input ref={uploadRef} hidden type="file" accept={ACCEPTED_TYPES.join(',')} onChange={e=>chooseFile(e.target.files?.[0])}/>
                  {preview ? <div className="s24-studio-preview"><img src={preview} alt={tr('Предпросмотр выбранной фотографии','Таңдалған фото')} /><button onClick={clearFile} disabled={saving} aria-label={tr('Убрать фото','Фотоны алып тастау')}><X size={18}/></button></div> :
                    <button className="s24-studio-upload" disabled={saving} onClick={()=>uploadRef.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault(); if(!saving) chooseFile(e.dataTransfer.files[0]);}}>
                      <UploadCloud size={30}/><strong>{tr('Добавить фотографию','Фото қосу')}</strong><span>JPG, PNG, WebP · 10 MB</span>
                    </button>}
                  {file && <label className="s24-studio-consent"><input type="checkbox" checked={consent} disabled={saving} onChange={e=>setConsent(e.target.checked)}/><span>{tr('У меня есть право использовать эту фотографию. В предпросмотре она остаётся на устройстве.','Бұл фотосуретті қолдануға құқығым бар. Алдын ала қарауда ол құрылғыда қалады.')}</span></label>}
                </div>}
                <div className="s24-studio-field">
                  <label>{tr('Выберите стиль','Стиль таңдаңыз')}</label>
                  <div className="s24-studio-styles">
                    {service.styles.map(style=><button key={style.id} disabled={saving} aria-pressed={currentStyle?.id === style.id} className={currentStyle?.id === style.id ? 'selected' : ''} onClick={()=>setStyleId(style.id)}>{currentStyle?.id === style.id && <Check size={14}/>} {lang === 'kz' ? style.kz : style.ru}</button>)}
                  </div>
                </div>
                <div className="s24-studio-field">
                  <label htmlFor="studio-description">{tr('Описание результата','Нәтиженің сипаттамасы')} {!needsText && <span>{tr('необязательно','міндетті емес')}</span>}</label>
                  <textarea id="studio-description" rows={3} maxLength={1200} disabled={saving} value={description} onChange={e=>setDescription(e.target.value)}
                    placeholder={serviceId === 'greeting' ? tr('Имя, повод и пожелания…','Аты, мереке және тілектер…') : tr('Опишите, что хотите получить…','Не алғыңыз келетінін жазыңыз…')}/>
                  <div className="s24-studio-counter">{description.length}/1200</div>
                </div>
                <div className="s24-studio-price"><div><span>{tr('Ориентировочная стоимость','Болжамды құны')}</span><strong>{money(service.price_kzt)}</strong></div><span className="s24-studio-price-model">{service.model}</span></div>
                <div className="s24-studio-safe"><Lock size={16}/><span>{tr('Оплата и генерация пока не подключены. Черновик сохраняется бесплатно.','Төлем мен генерация әлі қосылмаған. Нобай тегін сақталады.')}</span></div>
                {authenticated ?
                  <button className="s24-studio-primary" disabled={!valid || saving} onClick={()=>void saveDraft()}>{saving ? <Loader2 className="animate-spin" size={19}/> : <Sparkles size={19}/>} {tr('Сохранить черновик','Нобайды сақтау')}</button> :
                  <Link className="s24-studio-primary" to="/account?redirect=%2Fai-studio">{tr('Войти, чтобы сохранить','Сақтау үшін кіріңіз')} <ArrowUpRight size={18}/></Link>}
              </section>}
            </div>
          )}
          {tab === 'history' && <section className="s24-studio-history" role="tabpanel">
            <div className="s24-studio-heading"><h2>{tr('Ваши черновики','Нобайларыңыз')}</h2><span>{authenticated ? drafts.length : ''}</span></div>
            {!authenticated ? <div className="s24-studio-empty"><Lock size={26}/><p>{tr('Войдите, чтобы посмотреть свои черновики.','Нобайларды көру үшін кіріңіз.')}</p><Link to="/account?redirect=%2Fai-studio" className="s24-studio-primary">{tr('Войти','Кіру')}</Link></div> :
             historyLoading ? <div className="s24-studio-loading"><Loader2 className="animate-spin" size={20}/></div> :
             historyError ? <div className="s24-studio-notice">{tr('Не удалось загрузить черновики.','Нобайлар жүктелмеді.')} <button onClick={()=>void loadHistory()}>{tr('Повторить','Қайталау')}</button></div> :
             !drafts.length ? <div className="s24-studio-empty"><History size={32}/><h3>{tr('Пока нет черновиков','Әзірге нобай жоқ')}</h3><p>{tr('Выберите услугу и сохраните первую идею.','Қызметті таңдап, бірінші идеяны сақтаңыз.')}</p><button className="s24-studio-primary" onClick={()=>setTab('create')}>{tr('Создать','Жасау')}</button></div> :
             <div className="s24-studio-draft-list">{drafts.map(draft=>{
              const item = catalogue?.services.find(s=>s.id === draft.service_id);
              const style = item?.styles.find(s=>s.id===draft.style_id);
              const Icon = icons[draft.service_id as keyof typeof icons] || Sparkles;
              return <article key={draft.id} className="s24-studio-draft">
                <div className="s24-studio-draft-icon"><Icon size={22}/></div>
                <div><strong>{item ? (lang==='kz'?item.title_kz:item.title_ru) : draft.service_id}</strong><span>{style ? (lang==='kz'?style.kz:style.ru) : draft.style_id} · {money(draft.price_kzt)}</span>
                {draft.description && <p>{draft.description}</p>}
                {draft.reference_present && <small>{tr('Фото нужно добавить заново при запуске.','Іске қосқанда фотоны қайта қосу керек.')}</small>}</div>
                <button disabled={Boolean(deleting)} onClick={()=>void removeDraft(draft.id)} aria-label={tr('Удалить черновик','Нобайды жою')}>{deleting===draft.id?<Loader2 className="animate-spin" size={18}/>:<Trash2 size={18}/>}</button>
              </article>;
             })}</div>}
          </section>}
        </div>
      </div>
    </Layout>
  );
}
