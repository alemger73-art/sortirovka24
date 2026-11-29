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
    <div className="mt-4 rounded-xl border border-orange-200 bg-orange-50 p-4 dark:border-orange-900 dark:bg-orange-950/30">
      <p className="font-semibold text-gray-900 dark:text-white">
        {kk ? `Пікір қалдырыңыз — +${REVIEW_BONUS} бонус` : `Оставьте отзыв — +${REVIEW_BONUS} бонусов`}
      </p>
      <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">
        {kk ? 'WhatsApp ашылады: бірнеше сөз жазып, тапсырыстағы нөмірден жіберіңіз. Бонус бір рет түседі.'
          : 'Откроется WhatsApp: допишите пару слов и отправьте с номера, указанного в заказе. Бонусы придут один раз за заказ.'}
      </p>
      <a href={href} target="_blank" rel="noopener noreferrer"
        className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700">
        <MessageCircle className="h-4 w-4" /> {kk ? 'Пікір қалдыру' : 'Оставить отзыв'}
      </a>
    </div>
  );
}
