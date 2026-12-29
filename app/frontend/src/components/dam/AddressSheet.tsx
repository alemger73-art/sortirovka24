/** Where to deliver: a saved address, GPS or street and house; the zone and the price are checked before the sheet closes. */
import { useState } from 'react';
import { Check, MapPin, Navigation } from 'lucide-react';
import Sheet from './Sheet';
import { useStoreTranslations } from '@/i18n/storeTranslations';
import type { SavedAddress } from '@/lib/accountApi';
import { formatDetails, joinAddress, parseDetails, splitAddress, type AddressDetails } from '@/lib/damAddress';

export interface AddressForm { address: string; details: string; toDoor: boolean; courierNote: string; save: boolean; lat?: number | null; lng?: number | null }
export interface AddressAnswer { ok: boolean; message?: string }

interface Props {
  value: Omit<AddressForm, 'save'>;
  saved: SavedAddress[];
  canSave: boolean;
  /** «+300 ₸» or «бесплатно» for carrying the order up to the flat. */
  toDoorPrice: string;
  onLocate: () => Promise<{ address: string } | null>;
  onSubmit: (form: AddressForm) => Promise<AddressAnswer>;
  onPickup: () => void;
  onClose: () => void;
}

export default function AddressSheet({ value, saved, canSave, toDoorPrice, onLocate, onSubmit, onPickup, onClose }: Props) {
  const st = useStoreTranslations();
  const [place, setPlace] = useState(() => splitAddress(value.address));
  const [details, setDetails] = useState<AddressDetails>(() => parseDetails(value.details));
  const [house, setHouse] = useState(false);
  const [toDoor, setToDoor] = useState(value.toDoor);
  const [note, setNote] = useState(value.courierNote);
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; outside: boolean } | null>(null);
  const [gps, setGps] = useState(false);
  const address = joinAddress(place.street, place.house);

  const edit = (patch: Partial<typeof place>) => { setPlace((p) => ({ ...p, ...patch })); setMessage(null); setGps(false); };
  const detail = (key: keyof AddressDetails, label: string, mode?: 'numeric') => (
    <label className="dm-field"><span>{st(label)}</span><input value={details[key]} maxLength={20} inputMode={mode} autoComplete="off" onChange={(e) => setDetails((d) => ({ ...d, [key]: e.target.value }))} /></label>
  );

  const locate = async () => {
    setBusy(true); setMessage(null);
    const found = await onLocate();
    setBusy(false);
    if (found) { setPlace(splitAddress(found.address)); setGps(true); }
  };
  const submit = async (from?: SavedAddress) => {
    const next = from?.address ?? address;
    if (next.trim().length < 5 || (!from && !/\d/.test(next))) { setMessage({ text: st('Укажите улицу и номер дома'), outside: false }); return; }
    if (!from && toDoor && !house && !details.flat.trim()) { setMessage({ text: st('Укажите номер квартиры для доставки до двери'), outside: false }); return; }
    setBusy(true); setMessage(null);
    const answer = await onSubmit({
      address: next, lat: from?.lat, lng: from?.lng, save: save && !from,
      details: from || house ? '' : formatDetails(details), toDoor: !from && !house && toDoor, courierNote: note.trim(),
    });
    setBusy(false);
    if (answer.ok) onClose(); else setMessage({ text: answer.message || st('Не удалось рассчитать доставку'), outside: true });
  };

  return (
    <Sheet title={st('Адрес доставки')} onClose={onClose} testId="dam-address-sheet"
      footer={<button type="button" className="dm-cta" disabled={busy} onClick={() => void submit()} data-testid="dam-address-save">{busy ? st('Проверяем адрес…') : st('Сохранить адрес')}</button>}>
      {saved.length > 0 && (
        <ul className="dm-saved" aria-label={st('Мои адреса')}>
          {saved.map((a) => (
            <li key={a.id}><button type="button" disabled={busy} onClick={() => void submit(a)}>
              <MapPin aria-hidden="true" /><span><b>{a.label || a.address}</b>{a.label && <small>{a.address}</small>}</span>{a.address.trim() === value.address.trim() && <Check aria-hidden="true" />}
            </button></li>
          ))}
        </ul>
      )}
      <button type="button" className="dm-locate" disabled={busy} onClick={() => void locate()}><Navigation aria-hidden="true" />{st('Определить, где я сейчас')}</button>
      <div className="dm-fields">
        <label className="dm-field is-wide"><span>{st('Улица')}</span><input value={place.street} maxLength={200} autoComplete="address-line1" placeholder={st('Например, Дружбы')} onChange={(e) => edit({ street: e.target.value })} data-testid="dam-address-street" /></label>
        <label className="dm-field"><span>{st('Дом')}</span><input value={place.house} maxLength={20} autoComplete="off" onChange={(e) => edit({ house: e.target.value })} data-testid="dam-address-house" /></label>
      </div>
      {gps && <p className="dm-note is-gold">{st('Адрес найден по GPS примерно. Проверьте номер дома')}</p>}
      {message && <div className="dm-alert" role="alert" data-testid="dam-address-problem"><p>{message.text}</p>{message.outside && <button type="button" onClick={onPickup}>{st('Заберу сам')}</button>}</div>}
      <label className="dm-check"><input type="checkbox" checked={house} onChange={(e) => setHouse(e.target.checked)} /><span>{st('Частный дом')}</span></label>
      {!house && (
        <>
          <div className="dm-fields is-four">{detail('flat', 'Квартира')}{detail('entrance', 'Подъезд', 'numeric')}{detail('floor', 'Этаж', 'numeric')}{detail('intercom', 'Домофон')}</div>
          <label className="dm-check"><input type="checkbox" checked={toDoor} onChange={(e) => setToDoor(e.target.checked)} /><span>{st('Поднять до квартиры')} · {toDoorPrice}</span></label>
        </>
      )}
      <label className="dm-field"><span>{st('Комментарий курьеру')}</span><input value={note} maxLength={200} placeholder={st('Как лучше подъехать')} onChange={(e) => setNote(e.target.value)} /></label>
      {canSave && <label className="dm-check"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /><span>{st('Запомнить адрес для следующих заказов')}</span></label>}
    </Sheet>
  );
}
