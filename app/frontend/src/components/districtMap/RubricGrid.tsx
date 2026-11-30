import { Banknote, Car, Dumbbell, FileText, GraduationCap, Landmark, MoreHorizontal, Pill, Scissors, Shield, ShoppingCart, UtensilsCrossed, Wifi, Zap, type LucideIcon } from 'lucide-react';
import { GROUP_COLORS } from './markers';

const ICONS: Record<string, LucideIcon> = {
  utilities: Zap, health: Pill, police: Shield, akimat: Landmark, gov: FileText, kids: GraduationCap, connect: Wifi,
  shops: ShoppingCart, food: UtensilsCrossed, money: Banknote, beauty: Scissors, auto: Car, leisure: Dumbbell, other: MoreHorizontal,
};

export interface Rubric { id: string; label: string; count: number }

/** «Что ищем?» — the sections of the district as big tiles, the way people start in a map app. */
export default function RubricGrid({ rubrics, onPick, kz }: { rubrics: Rubric[]; onPick: (id: string) => void; kz: boolean }) {
  return (
    <section className="dmap-rubrics" aria-label={kz ? 'Не іздейміз?' : 'Что ищем?'}>
      <h2>{kz ? 'Не іздейміз?' : 'Что ищем?'}</h2>
      <div>
        {rubrics.map(({ id, label, count }) => {
          const Icon = ICONS[id] || MoreHorizontal;
          return (
            <button key={id} type="button" data-testid="dmap-rubric" onClick={() => onPick(id)} style={{ ['--pin' as string]: GROUP_COLORS[id] || GROUP_COLORS.other }}>
              <i><Icon size={20} aria-hidden="true" /></i>
              <span>{label}</span>
              <small>{count}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
