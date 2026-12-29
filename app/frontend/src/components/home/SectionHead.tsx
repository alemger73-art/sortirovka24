import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

export default function SectionHead({ title, note, to, more }: { title: string; note?: ReactNode; to?: string; more?: string }) {
  return (
    <div className="hm-head">
      <div><h2>{title}</h2>{note && <p>{note}</p>}</div>
      {to && <Link to={to} aria-label={`${title}: ${more}`}>{more}<ArrowRight aria-hidden="true" /></Link>}
    </div>
  );
}
