/** One line on top of every inner page: back, what this page is and at most one action. */
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useSay } from '@/hooks/useSay';

export default function PageHead({ title, home = '/cabinet', onBack, children }: { title: string; /** Where «назад» leads when the page was opened by a link. */ home?: string; onBack?: () => void; children?: ReactNode }) {
  const say = useSay();
  const navigate = useNavigate();
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(home, { replace: true }));
  return (
    <header className="ac-head">
      <button type="button" className="ac-icon" onClick={onBack ?? back} aria-label={say('Назад', 'Артқа')} data-testid="page-back"><ArrowLeft aria-hidden="true" /></button>
      <h1>{title}</h1>
      {children}
    </header>
  );
}
