import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import { banyaApi, tenge, type BanyaPage } from '@/lib/banya';
import '@/styles/banya-home.css';

/** Home card for the bathhouse. Shows only to those the server lets in (owner and testers until it opens). */
export default function HomeBanya() {
  const [page, setPage] = useState<BanyaPage | null>(null);
  useEffect(() => { banyaApi.page().then(setPage).catch(() => setPage(null)); }, []);
  if (!page) return null;
  const s = page.settings;
  return (
    <Link to="/banya" className="hb a-section" aria-label={`${s.title}: забронировать`}>
      <img src="/banya-foto/1.webp" alt="" loading="lazy" />
      <span className="hb-text">
        {page.owner_test && <small className="hb-test">Видите только вы</small>}
        <strong>{s.title}</strong>
        <span>{tenge(s.price_hour)} в час · свободные часы онлайн · до {s.bonus_percent}% бонусами</span>
        <span className="hb-btn"><CalendarDays size={16} />Забронировать</span>
      </span>
    </Link>
  );
}
