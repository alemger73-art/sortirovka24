/** /segodnya — «Сортировка сегодня»: the one page to open in the morning. Puts itself together, nobody writes it. */
import { Link } from 'react-router-dom';
import LocalPage from '@/components/local/LocalPage';
import OutageList from '@/components/local/OutageList';
import PlaceRow from '@/components/local/PlaceRow';
import NewsRow from '@/components/news/NewsRow';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { dayMonth } from '@/lib/dates';
import { useLocal, type TodayData } from '@/lib/local';
import type { UsefulTeaser } from '@/lib/useful';

const KZ_WORDS: Record<string, string> = { ясно: 'ашық', облачно: 'бұлтты', туман: 'тұман', морось: 'сіркіреме', дождь: 'жаңбыр', снег: 'қар', ливень: 'нөсер', снегопад: 'қар жауады', гроза: 'найзағай' };
const degrees = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}°`;

function News({ title, items }: { title: string; items: UsefulTeaser[] }) {
  return items.length ? <section><h2 className="lc-sub">{title}</h2>{items.map((c) => <NewsRow key={c.slug} item={c} />)}</section> : null;
}

export default function TodayPage() {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const { data, failed, reload } = useLocal<TodayData>('today');
  // Until the page is open to everyone the server's «noindex» must stay.
  usePageSeo({ title: data?.public ? 'Сортировка сегодня: погода, отключения, события' : undefined, description: 'Что важно на Сортировке сегодня: погода, отключения света и воды, события, аптеки и телефоны служб.' });
  const words = (ru: string) => (kz ? KZ_WORDS[ru] ?? ru : ru);
  const day = data && new Date(`${data.date}T12:00:00`);
  const weather = data?.weather;
  return (
    <LocalPage title={say('Сортировка сегодня', 'Сортировка бүгін')} ready={!!data} failed={failed} onRetry={reload}>
      {data && day && <>
        <section className="lc-sky" data-testid="today-weather">
          <p>{day.toLocaleDateString(kz ? 'kk-KZ' : 'ru-RU', { weekday: 'long' })}, {dayMonth(day, kz)}</p>
          {weather && <>
            <strong>{degrees(weather.temp)}</strong>
            <p>{words(weather.words)}, {say('ощущается как', 'сезіледі')} {degrees(weather.feels)}</p>
            <dl>{weather.days.map((d, i) => <div key={d.date}><dt>{i ? say('Завтра', 'Ертең') : say('Сегодня', 'Бүгін')}</dt><dd>{degrees(d.min)} … {degrees(d.max)}</dd><dd>{words(d.words)}, {say('порывы до', 'екпіні')} {d.wind} {say('м/с', 'м/с')}</dd></div>)}</dl>
          </>}
        </section>
        <h2 className="lc-sub">{say('Свет и вода', 'Жарық пен су')}</h2>
        <OutageList items={data.outages} />
        <p className="lc-note"><Link to="/otklyucheniya">{say('Телефоны аварийных служб и уведомления по улице', 'Апат қызметтері және көше бойынша хабарлама')}</Link></p>
        <News title={say('Сегодня и завтра на Сортировке', 'Бүгін мен ертең')} items={data.events} />
        <News title={say('Сейчас действует', 'Қазір қолданыста')} items={data.valid} />
        <h2 className="lc-sub">{say('Открыто', 'Ашық')}</h2>
        <div className="lc-places">
          {data.kitchen && <Link className="lc-place" to="/food"><h3>DÄM ALEM</h3><p>{say('Доставка еды сегодня', 'Бүгін тағам жеткізу')}: {data.kitchen}</p></Link>}
          {data.open_now.map((p) => <PlaceRow key={p.id} place={p} />)}
        </div>
        <News title={say('Новости района', 'Аудан жаңалықтары')} items={data.fresh} />
        <p className="lc-note"><Link to="/useful">{say('Все новости', 'Барлық жаңалықтар')}</Link></p>
      </>}
    </LocalPage>
  );
}
