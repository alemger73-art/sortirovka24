/** The partner's card editor in the shop cabinet: one form to add a product or change one — photo, name, section, price, text. */
import { useState } from 'react';
import { Camera, Loader2, Trash2, X } from 'lucide-react';
import { shrinkPhoto } from '@/lib/photo';
import { shopCabinet, type CabinetProduct, type NewProduct } from '@/lib/partnerShop';

interface Props {
  slug: string;
  token: string;
  accent: string;
  categories: string[];
  product: CabinetProduct | null;          // null: a new product
  onSaved: (p: CabinetProduct) => void;
  onRemoved: (sku: string) => void;
  onClose: () => void;
}

export default function ShopProductEditor({ slug, token, accent, categories, product, onSaved, onRemoved, onClose }: Props) {
  const [draft, setDraft] = useState<NewProduct>({
    name: product?.name ?? '', category: product?.category ?? categories[0] ?? '', price: product?.price ?? 0,
    description: product?.description ?? '', image: product?.image ?? null,
  });
  const [busy, setBusy] = useState<'' | 'photo' | 'save' | 'remove'>('');
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);
  const set = (change: Partial<NewProduct>) => setDraft(d => ({ ...d, ...change }));
  const ready = draft.name.trim().length >= 2 && draft.category.trim() && draft.price > 0;

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setBusy('photo'); setError('');
    try { set({ image: (await shopCabinet.photo(slug, token, await shrinkPhoto(file, 1600, 0.85))).url }); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }

  async function save() {
    setBusy('save'); setError('');
    const body = { ...draft, name: draft.name.trim(), category: draft.category.trim(), description: draft.description?.trim() || null };
    try { onSaved(product ? await shopCabinet.product(slug, token, product.sku, body) : await shopCabinet.add(slug, token, body)); }
    catch (e) { setError((e as Error).message); setBusy(''); }
  }

  async function remove() {
    if (!product) return;
    setBusy('remove'); setError('');
    try { await shopCabinet.remove(slug, token, product.sku); onRemoved(product.sku); }
    catch (e) { setError((e as Error).message); setBusy(''); }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true"
      aria-label={product ? 'Изменить товар' : 'Новый товар'}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[26px] bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] dark:bg-gray-900 sm:rounded-[26px]">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold">{product ? 'Изменить товар' : 'Новый товар'}</h2>
          <button onClick={onClose} className="ml-auto grid h-11 w-11 place-items-center rounded-full text-gray-500" aria-label="Закрыть"><X className="h-5 w-5" /></button>
        </div>

        <label className="mt-3 flex aspect-[4/3] cursor-pointer items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950">
          <input type="file" accept="image/*" className="sr-only" onChange={e => pickPhoto(e.target.files?.[0])} aria-label="Фото товара" />
          {busy === 'photo' ? <Loader2 className="h-7 w-7 animate-spin text-gray-400" />
            : draft.image ? <img src={draft.image} alt="" className="h-full w-full object-cover" />
              : <span className="flex flex-col items-center gap-1 text-sm text-gray-500"><Camera className="h-7 w-7" />Добавить фото</span>}
        </label>
        {draft.image && <p className="mt-1 text-xs text-gray-500">Нажмите на фото, чтобы заменить</p>}

        <label className="mt-4 block text-sm font-semibold">Название
          <input value={draft.name} onChange={e => set({ name: e.target.value })} maxLength={200} placeholder="Например: Салют «Звездопад», 36 залпов"
            className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-3 font-normal dark:border-gray-700 dark:bg-gray-950" /></label>
        <label className="mt-3 block text-sm font-semibold">Раздел
          <input value={draft.category} onChange={e => set({ category: e.target.value })} maxLength={80} list="shop-categories" placeholder="Например: Салюты"
            className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-3 font-normal dark:border-gray-700 dark:bg-gray-950" />
          <datalist id="shop-categories">{categories.map(c => <option key={c} value={c} />)}</datalist></label>
        <label className="mt-3 block text-sm font-semibold">Цена, ₸
          <input type="number" inputMode="numeric" min={1} value={draft.price || ''} onChange={e => set({ price: Number(e.target.value) })}
            className="mt-1 w-40 rounded-xl border border-gray-200 px-3 py-3 font-normal dark:border-gray-700 dark:bg-gray-950" /></label>
        <label className="mt-3 block text-sm font-semibold">Описание
          <textarea value={draft.description ?? ''} onChange={e => set({ description: e.target.value })} maxLength={600} rows={3}
            placeholder="Сколько залпов, высота, время работы — то, что спросит покупатель"
            className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-3 font-normal dark:border-gray-700 dark:bg-gray-950" /></label>

        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <button onClick={save} disabled={!ready || !!busy} className="mt-5 min-h-12 w-full rounded-2xl font-semibold text-white disabled:opacity-40" style={{ background: accent }}>
          {busy === 'save' ? 'Сохраняю…' : product ? 'Сохранить' : 'Добавить на витрину'}</button>
        {product && (sure
          ? <div className="mt-3 rounded-2xl bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-100">
              Удалить «{product.name}» с витрины насовсем? Если товар просто закончился, лучше нажмите «Нет в наличии».
              <div className="mt-2 flex gap-2">
                <button onClick={remove} disabled={!!busy} className="min-h-11 flex-1 rounded-xl bg-red-600 font-semibold text-white">Удалить</button>
                <button onClick={() => setSure(false)} className="min-h-11 flex-1 rounded-xl border font-semibold dark:border-gray-700">Оставить</button>
              </div></div>
          : <button onClick={() => setSure(true)} className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-red-600"><Trash2 className="h-4 w-4" />Удалить товар</button>)}
      </div>
    </div>
  );
}
