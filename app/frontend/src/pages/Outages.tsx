/** /otklyucheniya — planned outages of light, water and heat, whom to call, and a notice for one's own street. */
import StreetAlertCard from '@/components/StreetAlertCard';
import LocalPage from '@/components/local/LocalPage';
import OutageList from '@/components/local/OutageList';
import PlaceRow from '@/components/local/PlaceRow';
import NewsRow from '@/components/news/NewsRow';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { useLocal, type OutagesData } from '@/lib/local';

export default function OutagesPage() {
  const say = useSay();
  const { data, failed, reload } = useLocal<OutagesData>('outages');
  usePageSeo({ title: 'Отключение света и воды на Сортировке, Караганда — сегодня', description: 'Плановые отключения света, воды и тепла на Сортировке в Караганде: улицы, даты и время, телефоны аварийных служб.' });
  return (
    <LocalPage title={say('Отключения света и воды', 'Жарық пен су өшірулері')} ready={!!data} failed={failed} onRetry={reload}>
      {data && <>
        <OutageList items={data.now} />
        <StreetAlertCard />
        {data.services.length > 0 && <section><h2 className="lc-sub">{say('Куда звонить', 'Қайда қоңырау шалу керек')}</h2><div className="lc-places">{data.services.map((p) => <PlaceRow key={p.id} place={p} />)}</div></section>}
        {data.past.length > 0 && <section><h2 className="lc-sub">{say('Уже прошли', 'Өтіп кеткендер')}</h2>{data.past.map((c) => <NewsRow key={c.slug} item={c} />)}</section>}
      </>}
    </LocalPage>
  );
}
