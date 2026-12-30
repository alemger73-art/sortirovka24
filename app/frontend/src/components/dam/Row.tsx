import type { ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';

interface Props { icon: LucideIcon; title: ReactNode; note?: ReactNode; tone?: 'warn' | 'gold'; onClick?: () => void; testId?: string }

/** Icon, what is chosen and a chevron: every editable part of the order looks the same. */
export default function Row({ icon: Icon, title, note, tone, onClick, testId }: Props) {
  const body = <><Icon aria-hidden="true" /><span><b>{title}</b>{note && <small className={tone && `is-${tone}`}>{note}</small>}</span></>;
  return onClick
    ? <button type="button" className="dm-row" onClick={onClick} data-testid={testId}>{body}<ChevronRight aria-hidden="true" /></button>
    : <div className="dm-row" data-testid={testId}>{body}</div>;
}
