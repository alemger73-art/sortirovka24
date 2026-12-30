import { MessageCircle } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

/** The number whose bot credits the review bonus (the same one the bonus messages come from). */
const REVIEW_WHATSAPP = '77004280280';
const REVIEW_BONUS = 200;

/** A delivered DAM ALEM order: a review goes to WhatsApp, the bot adds the bonus to the order's phone, once per order. */
export default function FoodReviewCard({ orderId }: { orderId: number }) {
  const { lang } = useLanguage();
  const kk = lang === 'kz';
  const href = `https://wa.me/${REVIEW_WHATSAPP}?text=${encodeURIComponent(`Отзыв о заказе с сайта № ${orderId}: `)}`;
  return (
    <section className="ac-card ac-review">
      <h3>{kk ? `Пікір қалдырыңыз — +${REVIEW_BONUS} бонус` : `Оставьте отзыв — +${REVIEW_BONUS} бонусов`}</h3>
      <p>
        {kk ? 'WhatsApp ашылады: бірнеше сөз жазып, тапсырыстағы нөмірден жіберіңіз. Бонус бір рет түседі.'
          : 'Откроется WhatsApp: допишите пару слов и отправьте с номера, указанного в заказе. Бонусы придут один раз за заказ.'}
      </p>
      <a className="ac-outline" href={href} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden="true" />{kk ? 'Пікір қалдыру' : 'Оставить отзыв'}</a>
    </section>
  );
}
