/** The saved calculation of an order. It is not a fiscal receipt and says so. */
import { Share2 } from 'lucide-react';
import { toast } from 'sonner';
import Sheet from '@/components/dam/Sheet';
import CustomerOrderReceipt from '@/components/cabinet/CustomerOrderReceipt';
import CustomerReceiptHistory from '@/components/cabinet/CustomerReceiptHistory';
import { useSay } from '@/hooks/useSay';
import { menuMoney } from '@/lib/damMenu';
import { orderLineQuantity, orderLineTotal, parseOrderItems } from '@/lib/orderRoutes';

interface Props { order: any; shop: string; when: string; onClose: () => void }

export default function ReceiptSheet({ order, shop, when, onClose }: Props) {
  const say = useSay();
  const share = async () => {
    // Only what was bought: no name, phone or address.
    const text = [`${shop} · №${order.order_number}`, when, ...parseOrderItems(order.order_items).map((i) => `${i.name || i.title} × ${orderLineQuantity(i)} — ${menuMoney(orderLineTotal(i))}`), `${say('Итого', 'Барлығы')}: ${menuMoney(order.amount)}`].join('\n');
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast.success(say('Скопировано', 'Көшірілді')); }
    } catch (e) { if ((e as Error).name !== 'AbortError') toast.error(say('Не удалось поделиться', 'Бөлісу мүмкін болмады')); }
  };
  return (
    <Sheet title={say('Чек заказа', 'Тапсырыс чегі')} note={say('Сведения о заказе. Не является фискальным чеком.', 'Тапсырыс туралы мәлімет. Фискалдық чек емес.')} onClose={onClose} testId="receipt-sheet"
      footer={<button type="button" className="ac-outline" onClick={() => void share()}><Share2 aria-hidden="true" />{say('Поделиться', 'Бөлісу')}</button>}>
      <div className="dark ac-paper">
        <CustomerOrderReceipt order={order} />
        {order.type === 'food' && <CustomerReceiptHistory changes={order.receipt_changes || []} orderNumber={Number(order.order_number)} />}
      </div>
    </Sheet>
  );
}
