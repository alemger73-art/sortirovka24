/** «Личные данные»: photo, name, sign-in number, mail and language in one form with one button. */
import { useState } from 'react';
import { Camera, LoaderCircle, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import PageHead from './PageHead';
import PhotoSheet from './PhotoSheet';
import Segmented from '@/components/dam/Segmented';
import Sheet from '@/components/dam/Sheet';
import { useLanguage } from '@/contexts/LanguageContext';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { useSay } from '@/hooks/useSay';
import { accountApi } from '@/lib/accountApi';
import { cacheAccountProfile } from '@/lib/localAuth';
import { maskedPhone } from '@/lib/maskedPhone';
import { uploadAvatar } from '@/lib/storage';

export interface AccountProfile { id: string; name?: string; phone?: string; phone_verified?: boolean; email?: string | null; avatar?: string | null; language?: string }
type Language = 'ru' | 'kz';

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function PersonalData({ profile, onChange }: { profile: AccountProfile; onChange: (profile: AccountProfile) => void }) {
  const say = useSay();
  const { setLang } = useLanguage();
  const saved = { name: profile.name || '', email: profile.email || '', language: (profile.language === 'kz' ? 'kz' : 'ru') as Language };
  const [form, setForm] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [asked, setAsked] = useState(false);
  const [failed, setFailed] = useState(false);
  const changed = form.name.trim() !== saved.name.trim() || form.email.trim() !== saved.email || form.language !== saved.language;
  const guard = useLeaveGuard(changed);
  const nameProblem = form.name.trim() ? '' : say('Укажите имя', 'Атыңызды жазыңыз');
  const mailProblem = !form.email.trim() || MAIL.test(form.email.trim()) ? '' : say('Проверьте адрес почты', 'Пошта мекенжайын тексеріңіз');

  const accept = (updated: AccountProfile) => {
    cacheAccountProfile({ id: updated.id, name: updated.name, phone: updated.phone, email: updated.email ?? undefined, avatar: updated.avatar ?? undefined });
    onChange(updated);
  };

  const save = async (): Promise<boolean> => {
    setAsked(true);
    if (busy || photoBusy || nameProblem || mailProblem) return false;
    setBusy(true); setFailed(false);
    try {
      const updated: AccountProfile = await accountApi.updateMe({ name: form.name.trim(), email: form.email.trim(), language: form.language });
      accept(updated);
      setForm({ name: updated.name || '', email: updated.email || '', language: form.language });
      setLang(form.language);
      toast.success(form.language === 'kz' ? 'Өзгерістер сақталды' : 'Изменения сохранены');
      return true;
    } catch { setFailed(true); return false; } // what was typed stays in the form
    finally { setBusy(false); }
  };

  const changePhoto = async (file: File | null) => {
    if (photoBusy) return;
    setPhotoBusy(true);
    try {
      const uploaded = file && await uploadAvatar(file);
      accept(await accountApi.updateMe({ avatar: uploaded ? uploaded.thumbnailUrl || uploaded.downloadUrl : '' }));
      toast.success(file ? say('Фото обновлено', 'Фото жаңартылды') : say('Фото удалено', 'Фото жойылды'));
    } catch { toast.error(say('Не удалось сохранить фото. Попробуйте ещё раз', 'Фотоны сақтау мүмкін болмады. Қайталап көріңіз')); }
    finally { setPhotoBusy(false); }
  };

  const letter = (saved.name.trim()[0] || 'S').toUpperCase();
  return (
    <>
      <PageHead title={say('Личные данные', 'Жеке деректер')} onBack={changed ? guard.ask : undefined} />
      <main className="ac-page">
        <div className="ac-photo">
          <button type="button" className={photoBusy ? 'is-busy' : undefined} disabled={photoBusy} onClick={() => setPhotoSheet(true)} aria-label={say('Изменить фото', 'Фотоны өзгерту')}>
            {profile.avatar ? <img key={profile.avatar} className="ac-avatar" src={profile.avatar} alt="" /> : <span className="ac-avatar" aria-hidden="true">{letter}</span>}
            <em>{photoBusy ? <LoaderCircle aria-hidden="true" /> : <Camera aria-hidden="true" />}</em>
          </button>
          <button type="button" disabled={photoBusy} onClick={() => setPhotoSheet(true)} data-testid="photo-change">{photoBusy ? say('Сохраняем фото…', 'Фото сақталуда…') : say('Изменить фото', 'Фотоны өзгерту')}</button>
        </div>

        <form className="ac-form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="dm-field"><span>{say('Имя', 'Аты')}</span>
            <input aria-label={say('Имя', 'Аты')} value={form.name} maxLength={120} autoComplete="given-name" disabled={busy} aria-invalid={asked && !!nameProblem} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="profile-name" />
            {asked && nameProblem && <em role="alert">{nameProblem}</em>}
          </label>
          <div className="dm-field"><span>{say('Телефон', 'Телефон')}</span>
            {/* Only a picture of the number: the mask never leaves this page. */}
            <div className="ac-lock" data-testid="profile-phone"><LockKeyhole aria-hidden="true" />{profile.phone ? maskedPhone(profile.phone, 2) : say('Не указан', 'Көрсетілмеген')}</div>
            {!profile.phone_verified && <Link className="dm-link" to="/cabinet?tab=settings">{say('Подтвердить номер', 'Нөмірді растау')}</Link>}
          </div>
          <label className="dm-field"><span>{say('Электронная почта', 'Электрондық пошта')}</span>
            <input aria-label={say('Электронная почта', 'Электрондық пошта')} type="email" inputMode="email" value={form.email} maxLength={254} autoComplete="email" disabled={busy} placeholder={say('Необязательно', 'Міндетті емес')} aria-invalid={asked && !!mailProblem} onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="profile-email" />
            {asked && mailProblem && <em role="alert">{mailProblem}</em>}
          </label>
          <div><span className="ac-label">{say('Язык интерфейса', 'Интерфейс тілі')}</span>
            <Segmented<Language> label={say('Язык интерфейса', 'Интерфейс тілі')} value={form.language} onChange={(language) => setForm({ ...form, language })} options={[{ id: 'ru', label: 'Русский' }, { id: 'kz', label: 'Қазақша' }]} />
          </div>
          {failed && <p className="dm-alert" role="alert">{say('Не удалось сохранить изменения. Попробуйте ещё раз', 'Өзгерістерді сақтау мүмкін болмады. Қайталап көріңіз')}</p>}
          <button type="submit" className="dm-cta" disabled={!changed || busy || photoBusy} data-testid="profile-save">{busy ? say('Сохраняем…', 'Сақталуда…') : say('Сохранить изменения', 'Өзгерістерді сақтау')}</button>
        </form>
      </main>

      {photoSheet && <PhotoSheet hasPhoto={!!profile.avatar} onPick={(file) => void changePhoto(file)} onRemove={() => void changePhoto(null)} onClose={() => setPhotoSheet(false)} />}
      {guard.asking && (
        <Sheet title={say('У вас есть несохранённые изменения', 'Сақталмаған өзгерістер бар')} onClose={guard.stay} testId="leave-sheet">
          <div className="ac-buttons">
            <button type="button" className="dm-cta" disabled={busy} onClick={() => void save().then((ok) => (ok ? guard.leave() : guard.stay()))}>{say('Сохранить', 'Сақтау')}</button>
            <button type="button" className="dm-soft" onClick={guard.leave}>{say('Выйти без сохранения', 'Сақтамай шығу')}</button>
            <button type="button" className="dm-soft" onClick={guard.stay}>{say('Продолжить редактирование', 'Өңдеуді жалғастыру')}</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
