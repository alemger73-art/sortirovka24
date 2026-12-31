/** /letter/KEY — a letter of thanks of a contest participant. Everyone looks and shares; the participant, signed in, also saves the PDF. */
import { useEffect, useState } from 'react';
import { Download, FileText, Loader2, LogIn, Share2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { usePageSeo } from '@/hooks/usePageSeo';
import { useSay } from '@/hooks/useSay';
import { getAccountToken } from '@/lib/accountApi';
import { track } from '@/lib/analytics';
import { openAuthPrompt } from '@/lib/localAuth';
import { contestApi, letterPdf, letterPicture, type Letter } from '@/lib/contest';
import '@/styles/letter.css';

function LetterCard({ letter }: { letter: Letter }) {
  const say = useSay();
  const share = async () => {
    const url = `${window.location.origin}/letter/${letter.key}`;
    track('letter_share');
    try {
      if (navigator.share) await navigator.share({ title: say('Благодарственное письмо', 'Алғыс хат'), url });
      else { await navigator.clipboard.writeText(url); toast.success(say('Ссылка скопирована', 'Сілтеме көшірілді')); }
    } catch { /* closed by the person */ }
  };
  const signIn = () => openAuthPrompt(`/letter/${letter.key}`, { title: say('Войдите, чтобы скачать письмо', 'Хатты жүктеу үшін кіріңіз'),
    text: say('Скачать PDF может тот, кому это письмо. Войдите по тому же номеру телефона, что и на конкурсе.', 'PDF-ті хат иесі жүктей алады. Байқаудағы телефон нөмірімен кіріңіз.') });
  return (
    <article className="lt-card">
      {letter.code && <a className="lt-main" href={letterPdf(letter.key, letter.code, true)} download onClick={() => track('letter_download')}><Download aria-hidden="true" />{say('Скачать PDF', 'PDF жүктеу')}</a>}
      <img src={letterPicture(letter.key)} alt={say(`Благодарственное письмо: ${letter.title}`, `Алғыс хат: ${letter.title}`)} width={794} height={1122} />
      <div className="lt-more">
        {letter.code && <a href={letterPdf(letter.key, letter.code)} target="_blank" rel="noreferrer" onClick={() => track('letter_open')}><FileText aria-hidden="true" />{say('Открыть PDF', 'PDF ашу')}</a>}
        {!letter.code && !getAccountToken() && <button type="button" onClick={signIn}><LogIn aria-hidden="true" />{letter.nomination === 'draw' ? say('Это моё письмо', 'Бұл менің хатым') : say('Это моя работа', 'Бұл менің жұмысым')}</button>}
        <button type="button" onClick={() => void share()}><Share2 aria-hidden="true" />{say('Поделиться', 'Бөлісу')}</button>
      </div>
    </article>
  );
}

export default function LetterPage() {
  const say = useSay();
  const { key = '' } = useParams();
  const [letters, setLetters] = useState<Letter[] | null>(null);
  const [error, setError] = useState('');
  usePageSeo({ title: say('Благодарственное письмо', 'Алғыс хат'), description: say('Спасибо за участие в конкурсе «Новогодняя Сортировка».', '«Жаңажылдық Сортировка» байқауына қатысқаныңыз үшін рақмет.') });
  useEffect(() => {
    let live = true;
    setLetters(null); setError('');
    contestApi.letters(key).then((r) => { if (live) setLetters(r.letters); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [key]);
  return (
    <Layout>
      <main className="lt">
        <h1>{letters && letters.length > 1 ? say('Ваши благодарственные письма', 'Сіздің алғыс хаттарыңыз') : say('Благодарственное письмо', 'Алғыс хат')}</h1>
        <p>{say('Спасибо, что участвовали в конкурсе «Новогодняя Сортировка»!', '«Жаңажылдық Сортировка» байқауына қатысқаныңыз үшін рақмет!')}</p>
        {error && <p role="alert">{error}</p>}
        {!letters && !error && <Loader2 className="lt-wait" aria-label={say('Загружаем', 'Жүктелуде')} />}
        {letters?.map((letter) => <LetterCard key={letter.key} letter={letter} />)}
        {letters && <Link className="lt-all" to="/spasibo">{say('Все, кто украсил Сортировку', 'Сортировканы безендіргендердің бәрі')}</Link>}
      </main>
    </Layout>
  );
}
