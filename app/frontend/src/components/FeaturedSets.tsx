import { Link } from 'react-router-dom';
import StorageImg from '@/components/StorageImg';
import type { SetCard } from '@/lib/featuredSets';

const money = (v: number) => `${Math.round(v).toLocaleString('ru-RU').replace(/,/g, ' ')} ₸`;

/** Big poster cards for a seasonal set offer. Each card opens the set, where the client picks pizzas and sauces. */
export default function FeaturedSets({ title, note, sets, hrefFor, onPick, pickLabel = 'Выбрать' }: {
  title: string;
  note?: string;
  sets: SetCard[];
  hrefFor?: (id: number) => string;
  onPick?: (id: number) => void;
  pickLabel?: string;
}) {
  if (sets.length === 0) return null;
  const card = (s: SetCard) => (
    <>
      <span className="block aspect-[3/4] overflow-hidden bg-[#3b0a10]">
        <StorageImg src={s.image} alt={s.name} className="h-full w-full object-cover object-top" />
      </span>
      <span className="flex flex-1 flex-col gap-2 p-3">
        <span className="text-[15px] font-semibold leading-snug text-[#fbe9c6]">{s.name.replace(/^Сет\s+/, '')}</span>
        <span className="mt-auto flex items-center justify-between gap-2">
          <b className="text-lg text-white">{money(s.price)}</b>
          <span className="rounded-full bg-[#f2c66d] px-3 py-1.5 text-sm font-semibold text-[#3b0a10]">{pickLabel}</span>
        </span>
      </span>
    </>
  );
  const cls = 'flex w-[210px] flex-none snap-start flex-col overflow-hidden rounded-2xl bg-[#5c111b] text-left shadow-lg ring-1 ring-[#f2c66d]/30 transition-transform active:scale-[.98]';
  return (
    <section aria-label={title} className="rounded-3xl bg-gradient-to-br from-[#6d1420] to-[#2a070c] p-4 text-white shadow-xl">
      <h2 className="text-2xl font-extrabold tracking-tight text-[#f2c66d]">{title}</h2>
      {note && <p className="mt-1 text-sm text-white/80">{note}</p>}
      <div className="-mx-4 mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
        {sets.map((s) => hrefFor
          ? <Link key={s.id} to={hrefFor(s.id)} className={cls}>{card(s)}</Link>
          : <button key={s.id} type="button" onClick={() => onPick?.(s.id)} className={cls}>{card(s)}</button>)}
      </div>
    </section>
  );
}
