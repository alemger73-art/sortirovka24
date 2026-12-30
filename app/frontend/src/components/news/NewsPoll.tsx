/** The poll of a card: one answer per account, it can be changed while the poll is open. */
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSay } from '@/hooks/useSay';
import { getAccountToken } from '@/lib/accountApi';
import { track } from '@/lib/analytics';
import { unitForm } from '@/lib/countdown';
import { percent, useful, type UsefulCard, type UsefulResults } from '@/lib/useful';

export default function NewsPoll({ card, onResults }: { card: UsefulCard; onResults: (r: UsefulResults) => void }) {
  const say = useSay();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  /** The answer on its way, or the one that did not reach the server. */
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!card.poll) return null;
  const results = card.poll_results;
  const closed = card.poll_open === false || (!!card.poll.closes_at && Date.parse(card.poll.closes_at) <= Date.now());
  const shown = closed || results.mine !== null;
  const mine = picked ?? results.mine;
  const votes = (n: number) => `${n} ${say(unitForm('голос|голоса|голосов', n), 'дауыс')}`;

  const choose = async (choice: number) => {
    if (busy) return;
    if (!getAccountToken()) { navigate(`/account?redirect=${encodeURIComponent(`${pathname}#poll`)}`); return; }
    setPicked(choice); setBusy(true); setError('');
    try {
      onResults(await useful.vote(card.slug, choice));
      setPicked(null);
      track('useful_vote', { card: card.slug, choice });
    } catch (e) {
      if ((e as { status?: number }).status === 401) { navigate(`/account?redirect=${encodeURIComponent(`${pathname}#poll`)}`); return; }
      setError((e as { status?: number }).status === 400 ? (e as Error).message : say('Голос не отправлен. Попробуйте ещё раз', 'Дауыс жіберілмеді. Қайталап көріңіз'));
    } finally { setBusy(false); }
  };

  return (
    <section id="poll" className="nw-poll" aria-label={say('Опрос', 'Сауалнама')}>
      <h2>{card.poll.question}</h2>
      {card.poll.options.map((option, i) => {
        const inside = <>
          {shown && results.total > 0 && <i style={{ width: `${percent(results, i)}%` }} />}
          <span>{option}</span>
          {shown && results.total > 0 && <b>{percent(results, i)}%<small>{votes(results.counts[i] || 0)}</small></b>}
        </>;
        return closed
          ? <div key={option} className={mine === i ? 'is-mine' : undefined}>{inside}</div>
          : <button key={option} type="button" disabled={busy} aria-pressed={mine === i} className={mine === i ? 'is-mine' : undefined} onClick={() => void choose(i)}>{inside}</button>;
      })}
      {error && <div className="dm-alert" role="alert"><p>{error}</p>{picked !== null && !busy && <button type="button" onClick={() => void choose(picked)}>{say('Отправить ещё раз', 'Қайта жіберу')}</button>}</div>}
      <p className="nw-note" aria-live="polite">
        {closed ? `${say('Опрос закрыт', 'Сауалнама жабылды')} · ${votes(results.total)}`
          : shown ? `${say('Всего', 'Барлығы')}: ${votes(results.total)}. ${say('Ответ можно изменить', 'Жауапты өзгертуге болады')}`
            : getAccountToken() ? say('Выберите ответ — увидите, что думают соседи', 'Жауапты таңдаңыз — көршілердің пікірін көресіз') : say('Войдите, чтобы проголосовать и увидеть результаты', 'Дауыс беріп, нәтижені көру үшін кіріңіз')}
      </p>
    </section>
  );
}
