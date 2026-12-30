/** Bonuses in plain words: how many, how to spend, how they come and the latest operations. */
import { useEffect, useState } from 'react';
import Sheet from './Sheet';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import { bonusKinds, bonusNumber, clientLoyalty, type MyLoyalty } from '@/lib/loyalty';
import type { accountApi } from '@/lib/accountApi';

type Rules = Awaited<ReturnType<typeof accountApi.bonusRules>>;

export default function BonusSheet({ rules, loggedIn, onLogin, onClose }: { rules: Rules; loggedIn: boolean; onLogin: () => void; onClose: () => void }) {
  const st = useStoreTranslations();
  const [me, setMe] = useState<MyLoyalty | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (loggedIn) clientLoyalty<MyLoyalty>('/me').then(setMe).catch(() => setFailed(true)); }, [loggedIn]);
  return (
    <Sheet title={st('Бонусы')} onClose={onClose} testId="dam-bonus-sheet" footer={loggedIn ? undefined : <button type="button" className="dm-cta" onClick={onLogin}>{st('Войти и копить бонусы')}</button>}>
      {loggedIn && !failed && <div className="dm-balance"><span className="dm-coin" aria-hidden="true" /><b>{me ? bonusNumber(me.balance) : '…'}</b><small>{st('1 бонус = {0} ₸', [rules.tenge_rate])}</small></div>}
      <ul className="dm-rules">
        <li>{st('Бонусами можно оплатить до {0}% стоимости блюд', [rules.max_order_percent])}</li>
        {(rules.earn?.percent ?? 0) > 0 && <li>{st('{0}% от стоимости блюд возвращаем бонусами после выполнения заказа', [rules.earn?.percent ?? 0])}</li>}
        {!loggedIn && (rules.registration?.points ?? 0) > 0 && <li>{st('{0} бонусов дарим за регистрацию', [bonusNumber(rules.registration?.points)])}</li>}
        <li>{st('Доставка бонусами не оплачивается')}</li>
      </ul>
      {me && me.history.length > 0 && (
        <section className="dm-history"><h3>{st('Последние операции')}</h3>
          <ul>{me.history.slice(0, 8).map((h) => <li key={h.id}><span>{bonusKinds[h.kind] ?? h.reason}<small>{new Date(h.created_at).toLocaleDateString('ru-RU')}</small></span><b className={h.amount < 0 ? undefined : 'is-plus'}>{h.amount > 0 ? '+' : ''}{bonusNumber(h.amount)}</b></li>)}</ul>
        </section>
      )}
    </Sheet>
  );
}
