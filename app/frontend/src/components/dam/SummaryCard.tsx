export interface SummaryLine { label: string; value: string; discount?: boolean }

/** What the total is made of. While the delivery price is unknown the caller labels it «Без доставки», never «Итого». */
export default function SummaryCard({ lines, total }: { lines: SummaryLine[]; total: { label: string; value: string } }) {
  return (
    <dl className="dm-summary" data-testid="dam-order-summary">
      {lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd className={l.discount ? 'is-minus' : undefined}>{l.value}</dd></div>)}
      <div className="is-total"><dt>{total.label}</dt><dd key={total.value}>{total.value}</dd></div>
    </dl>
  );
}
