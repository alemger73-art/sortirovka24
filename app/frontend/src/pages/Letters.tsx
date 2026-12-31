/** /spasibo — everyone who made Sortirovka more beautiful: letters of thanks of the contest, winners first. The QR code leads here. */
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { contestApi, letterThumb, type Letter } from '@/lib/contest';
import '@/styles/letter.css';

const TABS: [Letter['nomination'], string, string][] = [['yard', 'Дворы', 'Аулалар'], ['house', 'Дома', 'Үйлер'], ['window', 'Окна', 'Терезелер'], ['snowman', 'Снеговики', 'Аққалалар'], ['pet', 'Питомцы', 'Үй жануарлары'], ['draw', 'Розыгрыш', 'Ұтыс']];

export default function LettersPage() {
  const say = useSay();
  const [params] = useSearchParams();
  const preview = params.get('preview') || '';
  const [letters, setLetters] = useState<Letter[] | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Letter['nomination'] | 'all'>('all');
  usePageSeo({ title: say('Они сделали Сортировку красивее', 'Олар Сортировканы көркейтті'), description: say('Благодарственные письма участникам конкурса «Новогодняя Сортировка».', '«Жаңажылдық Сортировка» байқауына қатысушыларға алғыс хаттар.') });
  useEffect(() => {
    let live = true;
    contestApi.gallery(preview).then((r) => { if (live) setLetters(r.letters); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [preview]);
  const shown = letters?.filter((l) => tab === 'all' || l.nomination === tab) ?? [];
  return (
    <Layout>
      <main className="lg">
        <header className="lg-hero">
          <h1>{say('Они сделали Сортировку', 'Олар Сортировканы')} <span>{say('красивее', 'көркейтті')}</span></h1>
          <p>{say('Спасибо каждому, кто украсил двор, дом и окно, слепил снеговика и показал своего питомца. Нажмите на письмо, чтобы открыть. Участники могут скачать своё в PDF.',
            'Ауласын, үйін, терезесін безендіріп, аққала соғып, үй жануарын көрсеткен әр тұрғынға рақмет. Ашу үшін хатты басыңыз. Қатысушылар өз хатын PDF түрінде жүктей алады.')}</p>
        </header>
        {error && <p className="lg-empty" role="alert">{error}</p>}
        {!letters && !error && <Loader2 className="lt-wait" aria-label={say('Загружаем', 'Жүктелуде')} />}
        {letters?.length === 0 && <p className="lg-empty">{say('Письма появятся здесь после подведения итогов конкурса.', 'Хаттар байқау қорытындысы шыққан соң осында пайда болады.')}</p>}
        {!!letters?.length && (
          <>
            <div className="lg-tabs">
              <button type="button" aria-pressed={tab === 'all'} onClick={() => setTab('all')}>{say('Все', 'Барлығы')} {letters.length}</button>
              {TABS.filter(([n]) => letters.some((l) => l.nomination === n)).map(([n, ru, kz]) => (
                <button key={n} type="button" aria-pressed={tab === n} onClick={() => setTab(n)}>{say(ru, kz)} {letters.filter((l) => l.nomination === n).length}</button>
              ))}
            </div>
            <ul className="lg-grid">
              {shown.map((l) => (
                <li key={l.key}><Link to={`/letter/${l.key}`}>
                  <img src={letterThumb(l.key)} alt="" loading="lazy" width={480} height={678} />
                  <strong>{l.place && <span className="lg-place">{l.place} {say('место', 'орын')}</span>}{l.nomination === 'draw' && <span className="lg-place">{say('выиграла салют', 'салют ұтты')}</span>}{l.title}</strong>
                </Link></li>
              ))}
            </ul>
          </>
        )}
      </main>
    </Layout>
  );
}
