/** «Профиль» of DÄM ALEM: the same account as everywhere in Сортировка 24, with the doors people need while ordering food. */
import { Link } from 'react-router-dom';
import { Bell, CircleUserRound, MapPin, Package } from 'lucide-react';
import Row from './Row';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import { getCurrentUser } from '@/lib/localAuth';

const DOORS = [
  { to: '/cabinet?tab=orders', icon: Package, title: 'История заказов' }, { to: '/cabinet?tab=addresses', icon: MapPin, title: 'Адреса доставки' },
  { to: '/cabinet?tab=notifications', icon: Bell, title: 'Уведомления' }, { to: '/cabinet', icon: CircleUserRound, title: 'Личный кабинет' },
];

export default function ProfilePanel({ loggedIn, balance, onBonuses, onLogin }: { loggedIn: boolean; balance: number; onBonuses: () => void; onLogin: () => void }) {
  const st = useStoreTranslations();
  const user = loggedIn ? getCurrentUser() : null;
  if (!loggedIn) return (
    <main className="dm-empty">
      <CircleUserRound aria-hidden="true" /><h1>{st('Войдите в аккаунт')}</h1><p>{st('Бонусы, адреса и история заказов — в одном месте.')}</p>
      <button type="button" className="dm-cta" onClick={onLogin}>{st('Войти')}</button>
    </main>
  );
  return (
    <main className="dm-page">
      <h1>{user?.name || st('Профиль')}</h1>
      <button type="button" className="dm-balance is-button" onClick={onBonuses}><span className="dm-coin" aria-hidden="true" /><b>{Math.floor(balance).toLocaleString('ru-RU')}</b><small>{st('Мои бонусы')}</small></button>
      <div className="dm-rows">{DOORS.map((d) => <Link key={d.to} to={d.to} className="dm-row-link"><Row icon={d.icon} title={st(d.title)} /></Link>)}</div>
    </main>
  );
}
