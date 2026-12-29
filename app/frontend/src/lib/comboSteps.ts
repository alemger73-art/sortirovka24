/**
 * A set keeps every choice in its own group («Пицца 1», «Пицца 2»…). For the customer equal groups are one step:
 * «Выберите пиццы — 2 из 4». The answer is stored back per group, exactly as the kitchen expects it.
 */
import type { ChoiceGroup, Combo, Component, MenuSelection } from '@/lib/damMenu';

export interface ComboStep { name: string; groups: ChoiceGroup[]; options: Component[]; total: number; required: number; single: boolean }

const baseName = (name: string) => name.replace(/\s*№?\s*\d+$/, '').trim();
const signature = (g: ChoiceGroup) => `${baseName(g.name)}|${g.min_select}|${g.max_select}|${g.options.map((o) => `${o.item_id}:${o.quantity}:${o.surcharge ?? 0}`).join(',')}`;

export function comboSteps(combo: Combo | null | undefined): ComboStep[] {
  const steps: (ComboStep & { key: string })[] = [];
  for (const group of combo?.groups ?? []) {
    const key = signature(group);
    const same = steps.find((s) => s.key === key && group.max_select === 1);
    if (same) { same.groups.push(group); same.total += 1; same.required += group.min_select; continue; }
    steps.push({ key, name: baseName(group.name) || group.name, groups: [group], options: group.options, total: group.max_select, required: group.min_select, single: group.max_select === 1 });
  }
  return steps;
}

type Choices = MenuSelection['choices'];
const ofStep = (step: ComboStep, choices: Choices) => choices.filter((c) => step.groups.some((g) => g.id === c.group_id));

export const chosenCount = (step: ComboStep, choices: Choices) => ofStep(step, choices).length;
export const countOf = (step: ComboStep, choices: Choices, itemId: number) => ofStep(step, choices).filter((c) => c.item_id === itemId).length;
/** The same dish may be taken again only when the set has another free group for it. */
export const canAdd = (step: ComboStep, choices: Choices, itemId: number) =>
  chosenCount(step, choices) < step.total && (step.single || countOf(step, choices, itemId) === 0);

export function addChoice(step: ComboStep, choices: Choices, itemId: number): Choices {
  // The only slot: a new pick replaces the old one, like a radio button.
  if (step.single && step.groups.length === 1) return [...choices.filter((c) => c.group_id !== step.groups[0].id), { group_id: step.groups[0].id, item_id: itemId }];
  if (!canAdd(step, choices, itemId)) return choices;
  const free = step.groups.find((g) => choices.filter((c) => c.group_id === g.id).length < g.max_select);
  return free ? [...choices, { group_id: free.id, item_id: itemId }] : choices;
}

export function removeChoice(step: ComboStep, choices: Choices, itemId: number): Choices {
  const last = ofStep(step, choices).filter((c) => c.item_id === itemId).at(-1);
  return last ? choices.filter((c) => c !== last) : choices;
}
