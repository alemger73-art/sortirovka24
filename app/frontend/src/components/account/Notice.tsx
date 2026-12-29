/** Something did not load: what happened and one button. The rest of the page keeps working. */
import { useSay } from '@/hooks/useSay';

export default function Notice({ text, onRetry }: { text?: string; onRetry: () => void }) {
  const say = useSay();
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  return (
    <div className="dm-alert" role="alert">
      <p>{offline ? say('Нет подключения к интернету', 'Интернет байланысы жоқ') : text || say('Не удалось загрузить', 'Жүктеу мүмкін болмады')}</p>
      <button type="button" onClick={onRetry}>{say('Повторить', 'Қайталау')}</button>
    </div>
  );
}
