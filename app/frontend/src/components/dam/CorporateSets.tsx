/** Big sets for a party stand apart from the everyday combos: large cards with what is inside and one button. */
import DamAlemImage from '@/components/damalem/DamAlemImage';
import { useStoreTranslations } from '@/i18n/storeTranslations';

export interface SetView { id: number; name: string; contents: string; price: string; image: string; available: boolean; inCart: number; onOpen: () => void }

/** «Сет «Большой корпоратив»» → «Большой корпоратив»: the section already says that these are sets. */
export const shortSetName = (name: string) => /«(.+)»/.exec(name)?.[1] ?? name;
/** The first sentence tells the contents; the list of sauces and the terms stay on the card of the set. */
export const setContents = (description?: string | null) => (description || '').split(/\.\s/)[0].replace(/\.$/, '');

export default function CorporateSets({ id, title, note, sets }: { id: string; title: string; note: string; sets: SetView[] }) {
  const st = useStoreTranslations();
  return (
    <section className="dm-section dm-party" id={id} data-testid="dam-corporate">
      <h2>{title}</h2>
      <p>{note}</p>
      <div className="dm-party-row">
        {sets.map((s) => (
          <button key={s.id} type="button" className={`dm-party-set${s.available ? '' : ' is-off'}`} onClick={s.onOpen} data-testid="dam-corporate-set">
            <span className="dm-party-photo"><DamAlemImage src={s.image} alt="" width={720} /></span>
            <b>{s.name}</b>
            <small>{s.contents}</small>
            <span className="dm-party-foot"><strong>{s.price}</strong><em>{!s.available ? st('Временно нет') : s.inCart > 0 ? st('В корзине: {0}', [s.inCart]) : st('Выбрать')}</em></span>
          </button>
        ))}
      </div>
    </section>
  );
}
