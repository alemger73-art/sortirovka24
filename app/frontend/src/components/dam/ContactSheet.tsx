import { useState } from 'react';
import Sheet from './Sheet';
import { useStoreTranslations } from '@/i18n/storeTranslations';

/** Name and phone for the order; the account itself does not change. */
export default function ContactSheet({ name, phone, onSave, onClose }: { name: string; phone: string; onSave: (name: string, phone: string) => void; onClose: () => void }) {
  const st = useStoreTranslations();
  const [draft, setDraft] = useState({ name, phone });
  const [asked, setAsked] = useState(false);
  const nameOk = draft.name.trim().length >= 2;
  const phoneOk = draft.phone.replace(/\D/g, '').length >= 10;
  const save = () => { if (nameOk && phoneOk) { onSave(draft.name.trim(), draft.phone.trim()); onClose(); } else setAsked(true); };
  return (
    <Sheet title={st('Контакты')} onClose={onClose} testId="dam-contact-sheet" footer={<button type="button" className="dm-cta" onClick={save} data-testid="dam-contact-save">{st('Сохранить')}</button>}>
      <label className="dm-field"><span>{st('Имя')}</span><input value={draft.name} maxLength={120} autoComplete="given-name" placeholder={st('Как к вам обращаться')} aria-invalid={asked && !nameOk} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />{asked && !nameOk && <em role="alert">{st('Укажите имя')}</em>}</label>
      <label className="dm-field"><span>{st('Телефон')}</span><input type="tel" inputMode="tel" value={draft.phone} maxLength={24} autoComplete="tel" placeholder="+7 7__ ___ __ __" aria-invalid={asked && !phoneOk} onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))} />{asked && !phoneOk && <em role="alert">{st('Укажите номер телефона')}</em>}</label>
    </Sheet>
  );
}
