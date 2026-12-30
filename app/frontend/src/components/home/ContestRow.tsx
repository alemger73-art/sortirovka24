/** One slim row of the contest; it follows the contest's own dates and disappears when there is nothing to show. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '@/contexts/LanguageContext';
import { contestApi, dayLabel, voteEnd, type ContestView, type Nomination } from '@/lib/contest';

const NOMINATIONS: Nomination[] = ['yard', 'house', 'window', 'snowman', 'pet'];

export default function ContestRow() {
  const kz = useLanguage().lang === 'kz';
  const [view, setView] = useState<ContestView | null>(null);
  useEffect(() => {
    // Voting closes at a set minute: ask again when the app comes back to the screen.
    const load = () => { if (!document.hidden) contestApi.view().then(setView).catch(() => undefined); };
    load();
    document.addEventListener('visibilitychange', load);
    return () => document.removeEventListener('visibilitychange', load);
  }, []);
  if (!view?.settings) return null;

  const { phase, settings: s, entries } = view;
  const given = NOMINATIONS.filter((n) => view.mine?.votes?.[n]).length;
  const say = (ru: string, k: string) => (kz ? k : ru);
  const rows: Partial<Record<typeof phase, { note: string; action: string }>> = {
    apply: { note: say(`Заявки до ${dayLabel(s.apply_to, false)}`, `Өтінімдер ${dayLabel(s.apply_to, true)} дейін`), action: say('Участвовать', 'Қатысу') },
    wait: { note: say(`Голосование с ${dayLabel(s.vote_from, false)}`, `Дауыс беру ${dayLabel(s.vote_from, true)} басталады`), action: say('Смотреть', 'Көру') },
    vote: { note: say(`До ${voteEnd(s, false)}${given ? ` · голосов сегодня: ${given}` : ''}`, `${voteEnd(s, true)} дейін${given ? ` · бүгін: ${given}` : ''}`), action: say('Голосовать', 'Дауыс беру') },
    results: { note: say('Голосование завершено', 'Дауыс беру аяқталды'), action: say('Результаты', 'Нәтижелер') },
  };
  const row = rows[phase];
  if (!row || (phase === 'results' && !entries.length)) return null;
  return (
    <Link to="/konkurs" className="hm-contest">
      <img src="/home/icons/cup.webp" alt="" width={150} height={150} />
      <span className="hm-contest-text"><b>{say('Новогодняя Сортировка', 'Жаңажылдық Сортировка')}</b><small>{row.note}</small></span>
      <span className="hm-button">{row.action}</span>
    </Link>
  );
}
