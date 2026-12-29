/** Profile photo: take, choose or remove; the chosen picture is moved and scaled inside a circle before it is sent. */
import { useEffect, useRef, useState } from 'react';
import { Camera, Image as ImageIcon, Trash2, X, ZoomIn } from 'lucide-react';
import Sheet from '@/components/dam/Sheet';
import { useSay } from '@/hooks/useSay';
import { assertImageFileSize } from '@/lib/storage';
import { humanizeApiError } from '@/lib/apiErrors';

/** Side of the saved square: sharp on any phone and light to send. */
const OUTPUT_PX = 640;
const MAX_ZOOM = 4;

interface Props { hasPhoto: boolean; onPick: (file: File) => void; onRemove: () => void; onClose: () => void }
interface Picture { url: string; width: number; height: number }

export default function PhotoSheet({ hasPhoto, onPick, onRemove, onClose }: Props) {
  const say = useSay();
  const [picture, setPicture] = useState<Picture | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.url); }, [picture]);

  const choose = (file?: File) => {
    if (!file) return;
    setProblem('');
    try { assertImageFileSize(file); } catch (e) { setProblem(humanizeApiError(e)); return; }
    const url = URL.createObjectURL(file);
    const image = new Image();
    // The browser turns the photo by its own orientation mark, so the size here is what the person sees.
    image.onload = () => setPicture({ url, width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => { URL.revokeObjectURL(url); setProblem(say('Не удалось открыть фото. Выберите JPG, PNG или WebP', 'Фотоны ашу мүмкін болмады. JPG, PNG немесе WebP таңдаңыз')); };
    image.src = url;
  };
  const input = (camera: boolean) => <input type="file" accept="image/*" {...(camera ? { capture: 'user' as const } : {})} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} data-testid={camera ? 'photo-camera' : 'photo-gallery'} />;

  if (picture) return <Crop picture={picture} onCancel={() => setPicture(null)} onDone={(file) => { onPick(file); onClose(); }} onClose={onClose} />;
  return (
    <Sheet title={say('Фото профиля', 'Профиль фотосы')} onClose={onClose} testId="photo-sheet">
      {problem && <p className="dm-alert" role="alert">{problem}</p>}
      <div className="ac-choice">
        <label><Camera aria-hidden="true" />{say('Сделать фотографию', 'Суретке түсіру')}{input(true)}</label>
        <label><ImageIcon aria-hidden="true" />{say('Выбрать из галереи', 'Галереядан таңдау')}{input(false)}</label>
        {hasPhoto && <button type="button" className="is-red" onClick={() => { onRemove(); onClose(); }}><Trash2 aria-hidden="true" />{say('Удалить фотографию', 'Фотоны жою')}</button>}
        <button type="button" onClick={onClose}><X aria-hidden="true" />{say('Отмена', 'Бас тарту')}</button>
      </div>
    </Sheet>
  );
}

function Crop({ picture, onCancel, onDone, onClose }: { picture: Picture; onCancel: () => void; onDone: (file: File) => void; onClose: () => void }) {
  const say = useSay();
  const frame = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  /** Centre of the picture relative to the centre of the frame, in shares of the frame's side. */
  const [at, setAt] = useState({ x: 0, y: 0 });
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const short = Math.min(picture.width, picture.height);
  const size = { w: (picture.width / short) * zoom, h: (picture.height / short) * zoom };
  const inside = (p: { x: number; y: number }, z = zoom) => {
    const limit = (side: number) => (side / short * z - 1) / 2;
    const clamp = (v: number, max: number) => Math.min(max, Math.max(-max, v));
    return { x: clamp(p.x, limit(picture.width)), y: clamp(p.y, limit(picture.height)) };
  };
  const scale = (next: number) => { const z = Math.min(MAX_ZOOM, Math.max(1, next)); setZoom(z); setAt((p) => inside(p, z)); };

  const spread = () => { const [a, b] = [...fingers.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const move = (e: React.PointerEvent) => {
    const last = fingers.current.get(e.pointerId);
    const side = frame.current?.clientWidth;
    if (!last || !side) return;
    const before = fingers.current.size === 2 ? spread() : 0;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (before) scale(zoom * (spread() / before));
    else setAt((p) => inside({ x: p.x + (e.clientX - last.x) / side, y: p.y + (e.clientY - last.y) / side }));
  };

  const save = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = OUTPUT_PX;
    const image = new Image();
    image.onload = () => {
      const w = size.w * OUTPUT_PX, h = size.h * OUTPUT_PX;
      canvas.getContext('2d')?.drawImage(image, OUTPUT_PX / 2 + at.x * OUTPUT_PX - w / 2, OUTPUT_PX / 2 + at.y * OUTPUT_PX - h / 2, w, h);
      canvas.toBlob((blob) => { if (blob) onDone(new File([blob], 'avatar.jpg', { type: 'image/jpeg' })); }, 'image/jpeg', 0.88);
    };
    image.src = picture.url;
  };

  return (
    <Sheet title={say('Как будет выглядеть', 'Қалай көрінеді')} onClose={onClose} testId="photo-crop"
      footer={<div className="ac-buttons"><button type="button" className="dm-cta" onClick={save} data-testid="photo-save">{say('Готово', 'Дайын')}</button><button type="button" className="dm-soft" onClick={onCancel}>{say('Другое фото', 'Басқа фото')}</button></div>}>
      <div ref={frame} className="ac-crop" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
        onPointerMove={move} onPointerUp={(e) => fingers.current.delete(e.pointerId)} onPointerCancel={(e) => fingers.current.delete(e.pointerId)}>
        <img src={picture.url} alt="" draggable={false} style={{ width: `${size.w * 100}%`, height: `${size.h * 100}%`, transform: `translate(calc(-50% + ${(at.x / size.w) * 100}%), calc(-50% + ${(at.y / size.h) * 100}%))` }} />
      </div>
      <label className="ac-zoom"><ZoomIn aria-hidden="true" /><input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} onChange={(e) => scale(Number(e.target.value))} aria-label={say('Приблизить', 'Жақындату')} /></label>
      <p className="dm-note">{say('Двигайте фото пальцем', 'Фотоны саусақпен жылжытыңыз')}</p>
    </Sheet>
  );
}
