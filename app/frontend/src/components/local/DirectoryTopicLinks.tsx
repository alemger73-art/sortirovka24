/** Topics of the directory as plain links: a resident gets a short page, a search engine finds its way to it. */
import { Link } from 'react-router-dom';
import { useLocal, type TopicLink } from '@/lib/local';
import { useSay } from '@/hooks/useSay';
import '@/styles/local.css';

export default function DirectoryTopicLinks() {
  const say = useSay();
  const { data } = useLocal<{ items: TopicLink[] }>('topics');
  if (!data?.items?.length) return null;
  return (
    <nav className="lc-topics" aria-label={say('Адреса по темам', 'Тақырып бойынша мекенжайлар')} data-testid="directory-topics">
      {data.items.map((t) => <Link key={t.slug} to={`/directory/${t.slug}`}>{t.name}</Link>)}
    </nav>
  );
}
