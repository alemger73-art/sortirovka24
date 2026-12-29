/** Before the old order goes to the cart: what costs differently now, what is over and what to do with the cart that is already there. */
import Sheet from './Sheet';
import '@/styles/account.css';
import { useSay } from '@/hooks/useSay';
import { menuMoney } from '@/lib/damMenu';
import type { MissReason, RepeatReview } from '@/lib/repeatOrder';

interface Props { review: RepeatReview; cartCount: number; onApply: (mode: 'add' | 'replace') => void; onClose: () => void }

export default function RepeatSheet({ review, cartCount, onApply, onClose }: Props) {
  const say = useSay();
  const { lines, changed, missing } = review;
  const reasons: Record<MissReason, string> = {
    gone: say('Сейчас нет в меню', 'Қазір мәзірде жоқ'),
    options: say('Состав изменился — выберите в меню заново', 'Құрамы өзгерді — мәзірден қайта таңдаңыз'),
    gift: say('Подарок по акции — в новый заказ не переносится', 'Акция бойынша сыйлық — жаңа тапсырысқа көшпейді'),
  };
  const footer = lines.length === 0
    ? <button type="button" className="dm-cta" onClick={onClose}>{say('Перейти в меню', 'Мәзірге өту')}</button>
    : (
      <div className="ac-buttons">
        <button type="button" className="dm-cta" onClick={() => onApply('add')} data-testid="repeat-add">{cartCount > 0 ? say('Добавить к корзине', 'Себетке қосу') : say('Добавить в корзину', 'Себетке салу')}</button>
        {cartCount > 0 && <button type="button" className="dm-soft" onClick={() => onApply('replace')} data-testid="repeat-replace">{say('Заменить корзину', 'Себетті ауыстыру')}</button>}
        <button type="button" className="dm-soft" onClick={onClose}>{say('Отмена', 'Бас тарту')}</button>
      </div>
    );
  return (
    <Sheet title={say('Повторить заказ', 'Тапсырысты қайталау')} onClose={onClose} footer={footer} testId="repeat-sheet"
      note={cartCount > 0 && lines.length > 0 ? say('В корзине уже есть блюда. Добавить к ним или собрать корзину заново?', 'Себетте тағамдар бар. Соларға қосу керек пе, әлде себетті қайта жинау керек пе?') : undefined}>
      {changed.length > 0 && <>
        <p className="dm-tip">{say('Стоимость некоторых позиций изменилась', 'Кейбір позициялардың бағасы өзгерді')}</p>
        <ul className="ac-changes">{changed.map((c, i) => <li key={i}><span>{c.name}</span><span><s>{menuMoney(c.was)}</s>{menuMoney(c.now)}</span></li>)}</ul>
      </>}
      {missing.length > 0 && <>
        <p className="dm-alert" role="status">{say('Некоторые позиции сейчас недоступны', 'Кейбір позициялар қазір қолжетімсіз')}</p>
        <ul className="ac-changes">{missing.map((m, i) => <li key={i} className="is-off"><span>{m.name}</span><span /><small>{reasons[m.reason]}</small></li>)}</ul>
      </>}
    </Sheet>
  );
}
