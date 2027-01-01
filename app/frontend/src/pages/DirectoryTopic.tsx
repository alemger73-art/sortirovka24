/** /directory/:topic — «Аптеки на Сортировке»: the checked contacts of one topic on a short page. */
import { Link, useParams } from 'react-router-dom';
import LocalPage from '@/components/local/LocalPage';
import PlaceRow from '@/components/local/PlaceRow';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { newsDay } from '@/lib/dates';
import { useLocal, type DirectoryTopic } from '@/lib/local';

export default function DirectoryTopicPage() {
  const say = useSay();
  const kz = say('', 'kz') === 'kz';
  const { topic = '' } = useParams();
  const { data, failed, reload } = useLocal<DirectoryTopic>(`topics/${encodeURIComponent(topic)}`);
  usePageSeo({ title: data ? `${data.heading}, Караганда: адреса, телефоны, часы работы` : undefined, description: data?.intro });
  return (
    <LocalPage title={say('Справочник', 'Анықтамалық')} home="/directory" ready={!!data} failed={failed} onRetry={reload}>
      {data && <>
        <h2 className="lc-title">{data.heading}</h2>
        <p className="lc-lead">{data.intro}</p>
        <div className="lc-places">{data.places.map((p) => <PlaceRow key={p.id} place={p} />)}</div>
        <p className="lc-note">{say('Контакты проверены', 'Байланыстар тексерілді')}: {newsDay(`${data.checked_at}T12:00:00+05:00`, kz)}. <Link to="/report-problem">{say('Сообщить об ошибке', 'Қате туралы хабарлау')}</Link></p>
        <h2 className="lc-sub">{say('Другие разделы', 'Басқа бөлімдер')}</h2>
        <nav className="lc-topics">{data.topics.map((t) => <Link key={t.slug} to={`/directory/${t.slug}`}>{t.name}</Link>)}</nav>
      </>}
    </LocalPage>
  );
}
