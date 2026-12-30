/** Several topics at once; nothing changes in the feed until «Показать новости». */
import { useState } from 'react';
import { Check } from 'lucide-react';
import Sheet from '@/components/dam/Sheet';
import { useSay } from '@/hooks/useSay';
import { TOPICS, type TopicId } from '@/lib/newsTopics';

export default function TopicSheet({ chosen, onApply, onClose }: { chosen: TopicId[]; onApply: (topics: TopicId[]) => void; onClose: () => void }) {
  const say = useSay();
  const [draft, setDraft] = useState(chosen);
  const toggle = (id: TopicId) => setDraft((d) => (d.includes(id) ? d.filter((t) => t !== id) : [...d, id]));
  return (
    <Sheet title={say('Темы новостей', 'Жаңалық тақырыптары')} note={say('Выберите одну или несколько тем', 'Бір немесе бірнеше тақырыпты таңдаңыз')} onClose={onClose} testId="topic-sheet"
      footer={<div className="nw-apply">
        <button type="button" className="dm-cta" onClick={() => onApply(draft)} data-testid="topics-apply">{say('Показать новости', 'Жаңалықтарды көрсету')}</button>
        <button type="button" disabled={!draft.length} onClick={() => setDraft([])}>{say('Сбросить выбор', 'Таңдауды тазарту')}</button>
      </div>}>
      <div className="nw-topics">
        {TOPICS.map(({ id, ru, kz, icon: Icon }) => (
          <label key={id}><Icon aria-hidden="true" /><span>{say(ru, kz)}</span>
            <input type="checkbox" checked={draft.includes(id)} onChange={() => toggle(id)} /><i aria-hidden="true"><Check /></i></label>
        ))}
      </div>
    </Sheet>
  );
}
