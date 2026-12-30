/** One dish on the whole screen: portion, contents, extras, quantity and the price of exactly this choice. */
import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, Check, Heart } from 'lucide-react';
import DamAlemImage from '@/components/damalem/DamAlemImage';
import { comboContents, comboTagline } from '@/lib/comboContents';
import Stepper from './Stepper';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import { addChoice, canAdd, chosenCount, comboSteps, countOf, removeChoice, type ComboStep } from '@/lib/comboSteps';
import { activeGroups, emptySelection, estimateSelection, menuMoney, quoteMenuLine, selectionErrors, type MenuProduct, type MenuSelection, type ModifierGroup } from '@/lib/damMenu';
import { isOrderable, type FoodItem } from '@/lib/damTypes';

interface Props {
  name: string;
  /** All portions of the dish, cheapest first; a single product is a list of one. */
  portions: FoodItem[];
  start: number;
  productOf: (item: FoodItem) => MenuProduct;
  imageOf: (item: FoodItem) => string;
  /** Photo of an option of a set, when the option is a dish of the menu. */
  optionImage: (itemId: number) => string | undefined;
  description: string;
  initial?: MenuSelection;
  initialQuantity?: number;
  editing?: boolean;
  /** «Предзаказ с 11:00» while the kitchen is closed. */
  hint?: string;
  favorite: boolean;
  onFavorite: () => void;
  onClose: () => void;
  onConfirm: (item: FoodItem, selection: MenuSelection, quantity: number) => void;
}

const isPicked = (g: ModifierGroup, s: MenuSelection, id: number) => s.modifiers.find((m) => m.option_id === id && g.options.some((o) => o.id === id));

export default function DishScreen({ name, portions, start, productOf, imageOf, optionImage, description, initial, initialQuantity = 1, editing, hint, favorite, onFavorite, onClose, onConfirm }: Props) {
  const st = useStoreTranslations();
  const [itemId, setItemId] = useState(start);
  const [selection, setSelection] = useState<MenuSelection>(initial ?? emptySelection());
  const [quantity, setQuantity] = useState(initialQuantity);
  const [problem, setProblem] = useState('');
  const [asked, setAsked] = useState(false);
  const item = portions.find((p) => p.id === itemId) ?? portions[0];
  const product = productOf(item);
  const steps = useMemo(() => comboSteps(product.combo), [product.combo]);
  const groups = activeGroups(product);
  // Groups of a set are one step here, so what is missing is said about the step: «Пицца: выберите ещё 2».
  const errors = [
    ...steps.filter((s) => chosenCount(s, selection.choices) < s.required).map((s) => st('{0}: выберите ещё {1}', [s.name, s.required - chosenCount(s, selection.choices)])),
    ...selectionErrors({ ...product, combo: null }, selection, st),
  ];
  const available = isOrderable(item);
  const total = estimateSelection(product, selection) * quantity;

  // The server has the last word on what can be sold together; its price is the same formula.
  const key = JSON.stringify([item.id, selection, quantity, product.menu_version]);
  const valid = available && errors.length === 0;
  useEffect(() => {
    setProblem('');
    if (!valid) return;
    let live = true;
    const timer = window.setTimeout(() => { quoteMenuLine(product, selection, quantity).catch((e: Error) => { if (live && !/fetch|network/i.test(e.message)) setProblem(e.message); }); }, 250);
    return () => { live = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` holds everything the check depends on
  }, [key, valid]);

  /** Extras belong to a product: the ones another portion also offers stay chosen. */
  const pickPortion = (next: FoodItem) => {
    const allowed = new Set(activeGroups(productOf(next)).flatMap((g) => g.options.map((o) => o.id)));
    setItemId(next.id);
    setSelection((s) => ({ choices: [], modifiers: s.modifiers.filter((m) => allowed.has(m.option_id)) }));
  };
  const setModifier = (g: ModifierGroup, id: number, count: number) => setSelection((s) => {
    const others = s.modifiers.filter((m) => m.option_id !== id && !(count && g.max_select === 1 && g.options.some((o) => o.id === m.option_id)));
    return { ...s, modifiers: count ? [...others, { option_id: id, quantity: count }] : others };
  });
  const confirm = () => {
    if (errors.length) {
      setAsked(true);
      document.querySelector('.dm-need')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    onConfirm(item, selection, quantity);
  };

  const contents = comboContents(product);
  // The list from the description is not repeated as text: only its tagline stays.
  const about = contents.length && !product.combo?.components?.length ? comboTagline(description) : description;
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="dm-shade" />
        <Dialog.Content className="dm-product" data-testid="dam-dish-screen" aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="dm-product-scroll">
            <div className="dm-product-photo">
              <DamAlemImage key={imageOf(item)} src={imageOf(item)} alt={name} loading="eager" width={1000} />
              <button type="button" className="dm-float" onClick={onClose} aria-label={st('Назад')}><ArrowLeft aria-hidden="true" /></button>
              <button type="button" className="dm-float is-right" aria-pressed={favorite} onClick={onFavorite} aria-label={favorite ? st('Убрать из избранного') : st('В избранное')}><Heart aria-hidden="true" /></button>
            </div>
            <div className="dm-product-body">
              <Dialog.Title>{name}</Dialog.Title>
              {about && <p className="dm-product-about">{about}</p>}
              {portions.length === 1 && item.weight && <p className="dm-product-weight">{/^\d+$/.test(item.weight) ? `${item.weight} г` : item.weight}</p>}

              {portions.length > 1 && (
                <div role="group" className="dm-choice">
                  <h3>{st('Размер порции')}</h3>
                  {portions.map((p) => (
                    <label key={p.id} className={`dm-option${isOrderable(p) ? '' : ' is-off'}`}>
                      <input type="radio" name="portion" checked={p.id === item.id} disabled={!isOrderable(p)} onChange={() => pickPortion(p)} />
                      <span>{p.weight || p.name}</span><b>{isOrderable(p) ? menuMoney(p.price) : st('Временно нет')}</b>
                    </label>
                  ))}
                </div>
              )}

              {contents.length > 0 && (
                <section className="dm-contents" data-testid="combo-contents">
                  <h3>{st('В составе')}</h3>
                  <ul>{contents.map((c) => <li key={c.name}><Check aria-hidden="true" /><span>{c.name}</span>{c.quantity > 1 && <b>×{c.quantity}</b>}</li>)}</ul>
                </section>
              )}

              {steps.map((step) => <Step key={step.name + step.groups[0].id} step={step} selection={selection} need={asked} onChange={(choices) => setSelection((s) => ({ ...s, choices }))} imageOf={optionImage} />)}

              {groups.map((g) => {
                const chosen = selection.modifiers.filter((m) => g.options.some((o) => o.id === m.option_id)).reduce((n, m) => n + (m.quantity || 1), 0);
                const least = Math.max(g.min_select || 0, g.is_required ? 1 : 0);
                return (
                  <div role="group" key={g.id} className={`dm-choice${asked && chosen < least ? ' dm-need' : ''}`}>
                    <h3>{g.name}<small>{least ? st('Выберите {0} из {1}', [chosen, least]) : st('По желанию, до {0}', [g.max_select])}</small></h3>
                    {g.options.filter((o) => o.is_active !== false && !o.archived_at).map((o) => {
                      const count = isPicked(g, selection, o.id)?.quantity ?? 0;
                      const full = g.max_select > 1 && chosen >= g.max_select;
                      return (
                        <div key={o.id} className={`dm-option${!count && full ? ' is-off' : ''}`}>
                          <label>
                            <input type={g.max_select === 1 && least > 0 ? 'radio' : 'checkbox'} name={`g${g.id}`} checked={count > 0} disabled={!count && full} onChange={(e) => setModifier(g, o.id, e.target.checked ? 1 : 0)} />
                            <span>{o.name}</span>{o.price > 0 && <b>+{menuMoney(o.price)}</b>}
                          </label>
                          {g.type === 'quantity' && count > 0 && <Stepper value={count} name={o.name} max={count + g.max_select - chosen} onChange={(d) => setModifier(g, o.id, count + d)} />}
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {hint && available && <p className="dm-product-hint">{hint}</p>}
              <div className="dm-product-count"><span>{st('Количество порций')}</span><Stepper value={quantity} name={name} min={1} size="large" onChange={(d) => setQuantity((q) => q + d)} /></div>
            </div>
          </div>
          <footer className="dm-product-foot">
            {asked && errors.length > 0 && <p role="alert">{errors[0]}</p>}
            {problem && <p role="alert">{problem}</p>}
            <button type="button" className="dm-cta" disabled={!available || !!problem} onClick={confirm} data-testid="dam-product-add">
              {!available ? st('Временно нет') : <>{editing ? st('Сохранить') : st('В корзину')} · <span key={total}>{menuMoney(total)}</span></>}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** «Пицца — 2 из 4»: options with photos; the same pizza can be taken several times if the set allows it. */
function Step({ step, selection, need, onChange, imageOf }: { step: ComboStep; selection: MenuSelection; need: boolean; onChange: (choices: MenuSelection['choices']) => void; imageOf: (id: number) => string | undefined }) {
  const st = useStoreTranslations();
  const chosen = chosenCount(step, selection.choices);
  const done = chosen >= step.required;
  const single = step.single && step.groups.length === 1;
  return (
    <div role="group" className={`dm-choice${need && !done ? ' dm-need' : ''}`} data-testid="dam-combo-step">
      <h3>{step.name}<small className={done ? 'is-done' : undefined}>{step.required ? st('Выбрано {0} из {1}', [chosen, step.total]) : st('По желанию, до {0}', [step.total])}</small></h3>
      {step.options.filter((o) => o.available !== false).map((o) => {
        const count = countOf(step, selection.choices, o.item_id);
        const image = imageOf(o.item_id);
        const name = o.name ?? '';
        const add = () => onChange(addChoice(step, selection.choices, o.item_id));
        const free = single || canAdd(step, selection.choices, o.item_id);
        return (
          <div key={o.item_id} className={`dm-option has-photo${count ? ' is-on' : ''}${!count && !free ? ' is-off' : ''}`}>
            <button type="button" disabled={!count && !free} aria-pressed={count > 0} onClick={() => (count && !free ? onChange(removeChoice(step, selection.choices, o.item_id)) : add())}>
              {image ? <DamAlemImage src={image} alt="" width={160} /> : <i aria-hidden="true" />}
              <span>{name}{o.quantity > 1 && ` ×${o.quantity}`}</span>
              {Number(o.surcharge) > 0 && <b>+{menuMoney(Number(o.surcharge))}</b>}
            </button>
            {count > 0 && (single
              ? <Check className="dm-option-check" aria-hidden="true" />
              : <Stepper value={count} name={name} max={canAdd(step, selection.choices, o.item_id) ? count + 1 : count} onChange={(d) => (d > 0 ? add() : onChange(removeChoice(step, selection.choices, o.item_id)))} />)}
          </div>
        );
      })}
    </div>
  );
}
