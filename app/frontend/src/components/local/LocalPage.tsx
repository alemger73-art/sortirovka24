/** The frame of a district page: head, waiting, a failed answer, «not found». */
import type { ReactNode } from 'react';
import { SearchX } from 'lucide-react';
import { Link } from 'react-router-dom';
import Notice from '@/components/account/Notice';
import PageHead from '@/components/account/PageHead';
import Skeleton from '@/components/account/Skeleton';
import Layout from '@/components/Layout';
import { useSay } from '@/hooks/useSay';
import '@/styles/dam-night.css';
import '@/styles/account.css';
import '@/styles/district-news.css';
import '@/styles/local.css';

interface Props { title: string; home?: string; ready: boolean; failed: '' | 'missing' | 'error'; onRetry: () => void; children: ReactNode }

export default function LocalPage({ title, home = '/', ready, failed, onRetry, children }: Props) {
  const say = useSay();
  return (
    <Layout tone="night">
      <div className="dm ac nw lc">
        <PageHead title={title} home={home} />
        <main className="ac-page">
          {failed === 'missing' && <div className="dm-empty is-small"><SearchX aria-hidden="true" /><h2>{say('Раздел не найден', 'Бөлім табылмады')}</h2><Link className="dm-cta" to="/directory">{say('Открыть справочник', 'Анықтамалықты ашу')}</Link></div>}
          {failed === 'error' && <Notice onRetry={onRetry} />}
          {!ready && !failed && <Skeleton rows={4} height={110} />}
          {ready && children}
        </main>
      </div>
    </Layout>
  );
}
