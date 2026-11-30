import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Store } from 'lucide-react';
import { ownersApi, type ClaimStatus, type OwnerCard } from '@/lib/directoryOwners';
import { FEATURE_LABELS, type Extras, type Feature } from '@/lib/directoryExtras';
import { getAccountToken } from '@/lib/accountApi';
import { shrinkPhoto } from '@/lib/imageShrink';
import type { DirectoryEntry } from '@/lib/directoryContent';

interface Props { place: DirectoryEntry; status?: ClaimStatus; extras?: Extras; kz: boolean; onStatus: (s: ClaimStatus) => void; onSaved: () => void }

/** «Это ваш бизнес?» — a claim for the owner of the place; once confirmed, he edits the card right here. */
export default function OwnerBox({ place, status, extras, kz, onStatus, onSaved }: Props) {
  const say = (ru: string, kk: string) => (kz ? kk : ru);
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState<OwnerCard>(() => ({
    phone: place.phone || '', whatsapp: place.whatsapp || '', opening_hours: place.opening_hours || '', description: place.description || '',
    website: place.website || '', features: extras?.features || [], promo_title: extras?.promo?.title || '', promo_until: extras?.promo?.until || '',
  }));
  useEffect(() => {   // features and the promotion arrive after the card: take them until the owner starts editing
    if (!open) setCard((c) => ({ ...c, features: extras?.features || [], promo_title: extras?.promo?.title || '', promo_until: extras?.promo?.until || '' }));
  }, [extras, open]);
  const set = (k: keyof OwnerCard, v: string) => setCard((c) => ({ ...c, [k]: v }));
  const toggle = (f: Feature) => setCard((c) => ({ ...c, features: c.features.includes(f) ? c.features.filter((x) => x !== f) : [...c.features, f] }));

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true); setMsg('');
    try { await fn(); setMsg(done); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  if (!getAccountToken()) {
    return <Link className="dmap-owner-link" to={`/account?redirect=${encodeURIComponent(location.pathname + location.search)}`}><Store size={16} aria-hidden="true" />{say('Это ваш бизнес? Войдите, чтобы управлять карточкой', 'Бұл сіздің бизнесіңіз бе? Басқару үшін кіріңіз')}</Link>;
  }
  if (status === 'pending') return <p className="dmap-note">{say('Заявка владельца на проверке — мы позвоним и подтвердим.', 'Иесінің өтінімі тексерілуде — қоңырау шалып растаймыз.')}</p>;
  if (status !== 'approved') {
    return open ? (
      <div className="dmap-owner">
        <label>{say('Кто вы в этой организации?', 'Осы ұйымда кімсіз?')}<input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={say('Владелец, директор, администратор…', 'Иесі, директор, әкімші…')} /></label>
        <button type="button" className="dmap-solid" disabled={busy} onClick={() => void run(async () => { onStatus((await ownersApi.claim(place.id, note)).status); }, '')}>{say('Отправить заявку', 'Өтінім жіберу')}</button>
        {msg && <p className="dmap-error" role="alert">{msg}</p>}
      </div>
    ) : <button type="button" className="dmap-owner-link" onClick={() => setOpen(true)}><Store size={16} aria-hidden="true" />{say('Это ваш бизнес? Управляйте карточкой', 'Бұл сіздің бизнесіңіз бе? Карточканы басқарыңыз')}</button>;
  }
  if (!open) return <button type="button" className="dmap-ghost" onClick={() => setOpen(true)}><Store size={16} aria-hidden="true" />&nbsp;{say('Управлять карточкой', 'Карточканы басқару')}</button>;
  return (
    <div className="dmap-owner" data-testid="dmap-owner">
      <h3>{say('Ваша карточка', 'Сіздің карточкаңыз')}</h3>
      <label>{say('Телефон', 'Телефон')}<input type="tel" value={card.phone} onChange={(e) => set('phone', e.target.value)} /></label>
      <label>WhatsApp<input type="tel" value={card.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} /></label>
      <label>{say('Часы работы', 'Жұмыс уақыты')}<input value={card.opening_hours} onChange={(e) => set('opening_hours', e.target.value)} placeholder="Пн–Сб 9:00–19:00" /></label>
      <label>{say('О нас', 'Біз туралы')}<textarea rows={3} maxLength={1000} value={card.description} onChange={(e) => set('description', e.target.value)} /></label>
      <label>{say('Сайт или Instagram (https://…)', 'Сайт немесе Instagram (https://…)')}<input value={card.website} onChange={(e) => set('website', e.target.value)} /></label>
      <div className="dmap-owner-features">{(Object.keys(FEATURE_LABELS) as Feature[]).map((f) => (
        <label key={f}><input type="checkbox" checked={card.features.includes(f)} onChange={() => toggle(f)} />{kz ? FEATURE_LABELS[f].kz : FEATURE_LABELS[f].ru}</label>))}</div>
      <label>{say('Акция', 'Акция')}<input value={card.promo_title} maxLength={140} onChange={(e) => set('promo_title', e.target.value)} placeholder={say('−10% на всё до пятницы', 'Жұмаға дейін бәріне −10%')} /></label>
      <label>{say('До какого дня', 'Қай күнге дейін')}<input type="date" value={card.promo_until} min={new Date().toLocaleDateString('sv-SE')} onChange={(e) => set('promo_until', e.target.value)} /></label>
      <label className="dmap-owner-photo">{say('Добавить фото (сразу на карте)', 'Фото қосу (бірден картада)')}
        <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(async () => ownersApi.photo(place.id, await shrinkPhoto(f)), say('Фото добавлено', 'Фото қосылды')); }} /></label>
      <div className="dmap-review-buttons">
        <button type="button" className="dmap-solid" disabled={busy} onClick={() => void run(async () => { await ownersApi.save(place.id, card); onSaved(); }, say('Сохранено — уже на карте', 'Сақталды — картада'))}>{say('Сохранить', 'Сақтау')}</button>
        <button type="button" className="dmap-ghost" onClick={() => setOpen(false)}>{say('Свернуть', 'Жию')}</button>
      </div>
      {msg && <p className="dmap-note" role="status">{msg}</p>}
    </div>
  );
}
