/**
 * «Добавить организацию» — an owner or a resident proposes a place for the district map.
 * It is saved as a draft: the portal owner checks it and publishes.
 */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronLeft } from 'lucide-react';
import Layout from '@/components/Layout';
import MapPointPicker from '@/components/districtMap/MapPointPicker';
import { PLACE_CATEGORIES } from '@/components/districtMap/placeCategories';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiUrl } from '@/lib/config';
import { phoneLink } from '@/lib/directoryContent';
import '@/styles/dir.css';
import '@/styles/district-map.css';

const SUGGEST_URL = '/api/v1/entities/directory_entries/suggest';
const TOO_MANY_REQUESTS = 429;
const EMPTY_FORM = { entry_name: '', category: '', address: '', phone: '', whatsapp: '', opening_hours: '', description: '', is_owner: false };
type Form = typeof EMPTY_FORM;
type TextField = Exclude<keyof Form, 'is_owner'>;

export default function DistrictMapAdd() {
  const { lang } = useLanguage();
  const kz = lang === 'kz';
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const patch = (key: TextField, value: string) => { setError(''); setForm((previous) => ({ ...previous, [key]: value })); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!form.entry_name.trim() || !form.category) return setError(say('Укажите название и выберите раздел.', 'Атауын жазып, бөлімді таңдаңыз.'));
    for (const key of ['phone', 'whatsapp'] as const) if (form[key].trim() && !phoneLink(form[key].trim())) return setError(say('Телефон — один номер, только цифры: +7 700 000 00 00.', 'Телефон — бір нөмір, тек сандар: +7 700 000 00 00.'));
    if (!form.phone.trim() && !form.address.trim() && !point) return setError(say('Укажите телефон, адрес или поставьте точку на карте.', 'Телефонды, мекенжайды көрсетіңіз немесе картаға нүкте қойыңыз.'));
    setBusy(true);
    try {
      const text = Object.fromEntries((Object.keys(EMPTY_FORM) as (keyof Form)[]).filter((key) => key !== 'is_owner').map((key) => [key, String(form[key]).trim() || null]));
      const response = await fetch(apiUrl(SUGGEST_URL), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...text, is_owner: form.is_owner, ...point }) });
      if (response.status === TOO_MANY_REQUESTS) return setError(say('Слишком много заявок подряд. Попробуйте через час.', 'Тым көп өтінім. Бір сағаттан кейін қайталаңыз.'));
      if (!response.ok) throw new Error(String(response.status));
      setSent(true);
    } catch { setError(say('Не удалось отправить. Проверьте интернет и попробуйте ещё раз.', 'Жіберілмеді. Интернетті тексеріп, қайталап көріңіз.')); }
    finally { setBusy(false); }
  }

  return (
    <Layout>
      <div className="dir dmap-page">
        <div className="dir-w dmap-add">
          <Link to="/map" className="dmap-back"><ChevronLeft size={18} aria-hidden="true" />{say('Карта Сортировки', 'Сортировка картасы')}</Link>
          <h1>{say('Добавить организацию', 'Ұйым қосу')}</h1>
          {sent ? (
            <div className="dir-state" role="status">
              <CheckCircle2 size={36} aria-hidden="true" />
              <b>{say('Спасибо! Заявка отправлена', 'Рақмет! Өтінім жіберілді')}</b>
              <p>{say('Мы проверим данные и добавим организацию на карту.', 'Деректерді тексеріп, ұйымды картаға қосамыз.')}</p>
              <button type="button" onClick={() => { setForm(EMPTY_FORM); setPoint(null); setSent(false); }}>{say('Добавить ещё одну', 'Тағы біреуін қосу')}</button>
            </div>
          ) : (
            <form onSubmit={(event) => void submit(event)} noValidate>
              <p className="dir-sub">{say('Бесплатно. Магазин, аптека, мастерская, кафе — всё, что работает в Сортировке и рядом. После проверки организация появится на карте.', 'Тегін. Дүкен, дәріхана, шеберхана, кафе — Сортировкада және маңында жұмыс істейтіннің бәрі. Тексерілген соң ұйым картада пайда болады.')}</p>
              <fieldset disabled={busy}>
                <label>{say('Название *', 'Атауы *')}<input maxLength={200} value={form.entry_name} onChange={(event) => patch('entry_name', event.target.value)} placeholder={say('Например: магазин «Берёзка»', 'Мысалы: «Берёзка» дүкені')} /></label>
                <label>{say('Раздел *', 'Бөлім *')}
                  <select value={form.category} onChange={(event) => patch('category', event.target.value)}>
                    <option value="">{say('Выберите', 'Таңдаңыз')}</option>
                    {PLACE_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{kz ? item.kz : item.ru}</option>)}
                  </select>
                </label>
                <label>{say('Адрес', 'Мекенжай')}<input maxLength={300} value={form.address} onChange={(event) => patch('address', event.target.value)} placeholder={say('Улица, дом', 'Көше, үй')} /></label>
                <label>{say('Телефон', 'Телефон')}<input type="tel" inputMode="tel" maxLength={32} value={form.phone} onChange={(event) => patch('phone', event.target.value)} placeholder="+7 700 000 00 00" /></label>
                <label>WhatsApp<input type="tel" inputMode="tel" maxLength={32} value={form.whatsapp} onChange={(event) => patch('whatsapp', event.target.value)} placeholder="+7 700 000 00 00" /></label>
                <label>{say('Часы работы', 'Жұмыс уақыты')}<input maxLength={300} value={form.opening_hours} onChange={(event) => patch('opening_hours', event.target.value)} placeholder={say('Пн–Сб 09:00–20:00, Вс выходной', 'Дс–Сб 09:00–20:00, Жс демалыс')} /></label>
                <label>{say('Чем занимается', 'Немен айналысады')}<textarea rows={3} maxLength={1000} value={form.description} onChange={(event) => patch('description', event.target.value)} placeholder={say('Коротко: что продаёте или какие услуги', 'Қысқаша: не сатасыз немесе қандай қызмет')} /></label>
                <div className="dmap-add-point">
                  <span>{say('Точка на карте — нажмите на место, где находится организация', 'Картадағы нүкте — ұйым орналасқан жерді басыңыз')}</span>
                  <MapPointPicker latitude={point?.latitude} longitude={point?.longitude} onPick={(latitude, longitude) => { setError(''); setPoint({ latitude, longitude }); }} />
                  <small>{point ? say('Точка поставлена. Нажмите в другом месте, чтобы передвинуть.', 'Нүкте қойылды. Жылжыту үшін басқа жерді басыңыз.') : say('Без точки организацию не будет видно на карте.', 'Нүктесіз ұйым картада көрінбейді.')}</small>
                </div>
                <label className="dmap-add-check"><input type="checkbox" checked={form.is_owner} onChange={(event) => setForm((previous) => ({ ...previous, is_owner: event.target.checked }))} /><span>{say('Я владелец или сотрудник этой организации', 'Мен осы ұйымның иесімін немесе қызметкерімін')}</span></label>
                {error && <p role="alert" className="dmap-add-error">{error}</p>}
                <button type="submit" className="dmap-add-submit">{busy ? say('Отправляем…', 'Жіберілуде…') : say('Отправить на проверку', 'Тексеруге жіберу')}</button>
                <small className="dmap-add-note">{say('Отправляя форму, вы подтверждаете, что эти сведения можно опубликовать в справочнике Сортировка 24.', 'Форманы жіберу арқылы осы мәліметтерді Сортировка 24 анықтамалығында жариялауға болатынын растайсыз.')}</small>
              </fieldset>
            </form>
          )}
        </div>
      </div>
    </Layout>
  );
}
