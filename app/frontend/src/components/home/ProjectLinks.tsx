import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Gift, MessageCircleMore, Store } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { surveyApi, type SurveyCard } from '@/lib/surveys';

/** The last rows: a running survey with bonuses (if any), local businesses, and ideas — they reach the owner through the feedback form. */
export default function ProjectLinks({ business }: { business: boolean }) {
  const kz = useLanguage().lang === 'kz';
  const [survey, setSurvey] = useState<SurveyCard | null>(null);
  useEffect(() => { surveyApi.list().then((r) => setSurvey(r.items.find((s) => !s.done && s.reward > 0) ?? null)).catch(() => undefined); }, []);
  return (
    <section className="hm-section hm-stack" aria-label={kz ? 'Жоба' : 'О проекте'}>
      {survey && (
        <Link to={`/surveys/${survey.id}`} className="hm-link" data-testid="home-survey"><Gift aria-hidden="true" /><span><b>{kz ? `Сауалнама үшін +${survey.reward} бонус` : `+${survey.reward} бонусов за опрос`}</b><small>{survey.title}</small></span><ChevronRight aria-hidden="true" /></Link>
      )}
      {business && (
        <Link to="/business" className="hm-link"><Store aria-hidden="true" /><span><b>{kz ? 'Бизнеске' : 'Для бизнеса'}</b><small>{kz ? 'Дүкен ашу немесе серіктес болу' : 'Открыть магазин или стать партнёром'}</small></span><ChevronRight aria-hidden="true" /></Link>
      )}
      <Link to="/report-problem?idea=1" className="hm-link"><MessageCircleMore aria-hidden="true" /><span><b>{kz ? 'Идея ұсыну' : 'Предложить идею'}</b></span><ChevronRight aria-hidden="true" /></Link>
    </section>
  );
}
