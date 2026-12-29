/** Menu card: photo, name, price and one round button — «+» adds at once, «›» opens the choice of portion or contents. */
import { ChevronRight, Heart, Plus } from 'lucide-react';
import DamAlemImage from '@/components/damalem/DamAlemImage';
import Stepper from './Stepper';
import { useStoreTranslations } from '@/i18n/storeTranslations';

export interface DishCardView {
  key: string; name: string; portion: string; price: string; image: string; available: boolean;
  /** «Хит», «Новинка»… — one badge at most. */
  badge?: string;
  /** The dish needs a choice before it can go to the cart. */
  choose: boolean; inCart: number; favorite: boolean;
}

interface Props { dish: DishCardView; eager?: boolean; onOpen: () => void; onAdd: () => void; onRemove: () => void; onFavorite: () => void }

export default function DishCard({ dish, eager, onOpen, onAdd, onRemove, onFavorite }: Props) {
  const st = useStoreTranslations();
  return (
    <article className={`dm-dish${dish.available ? '' : ' is-off'}`} data-testid="dam-dish">
      <button type="button" className="dm-dish-open" onClick={onOpen} aria-label={`${dish.name}, ${dish.price}`}>
        <span className="dm-dish-photo"><DamAlemImage src={dish.image} alt="" loading={eager ? 'eager' : 'lazy'} width={480} /></span>
        <b>{dish.name}</b>
        {dish.portion && <small>{dish.portion}</small>}
      </button>
      {dish.badge && dish.available && <span className="dm-badge">{dish.badge}</span>}
      {!dish.available && <span className="dm-badge is-off">{st('Временно нет')}</span>}
      <button type="button" className="dm-heart" aria-pressed={dish.favorite} onClick={onFavorite} aria-label={dish.favorite ? st('Убрать из избранного') : st('В избранное')}><Heart aria-hidden="true" /></button>
      <div className="dm-dish-foot">
        <strong>{dish.price.replace(/\s₸/, "\u00a0₸")}</strong>
        {dish.available && (dish.choose
          ? <button type="button" className="dm-round" onClick={onOpen} aria-label={st('Выбрать: {0}', [dish.name])}>{dish.inCart > 0 ? <i>{dish.inCart}</i> : <ChevronRight aria-hidden="true" />}</button>
          : dish.inCart > 0
            ? <Stepper value={dish.inCart} name={dish.name} onChange={(d) => (d > 0 ? onAdd() : onRemove())} />
            : <button type="button" className="dm-round" onClick={onAdd} aria-label={st('Добавить: {0}', [dish.name])} data-testid="dam-dish-add"><Plus aria-hidden="true" /></button>)}
      </div>
    </article>
  );
}
