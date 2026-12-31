/** Placing one's own photo in the ball of a wish: move it with a finger, bring it closer, done. */
import { useEffect, useRef, useState } from 'react';
import { useSay } from '@/hooks/useSay';
import { cutPhoto, drawCut, fitCut, type Cut } from '@/lib/wishPhoto';

const SIZE = 560;

export default function WishPhoto({ photo, onReady, onClose }: { photo: HTMLCanvasElement; onReady: (picture: string) => void; onClose: () => void }) {
  const say = useSay();
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  // a face is usually in the upper part of a tall photo
  const [cut, setCut] = useState<Cut>(() => fitCut(photo, { x: .5, y: photo.height > photo.width ? .4 : .5, zoom: 1 }));
  useEffect(() => { const node = dialog.current!; node.showModal(); return () => node.close(); }, []);
  useEffect(() => { drawCut(canvas.current!.getContext('2d')!, photo, cut, SIZE); }, [photo, cut]);
  const spread = () => { const [a, b] = [...fingers.current.values()]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  const move = (e: React.PointerEvent) => {
    const was = fingers.current.get(e.pointerId); if (!was) return;
    const before = spread(); const count = fingers.current.size;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const shown = canvas.current!.clientWidth; const now = spread();
    setCut((c) => {
      const { side } = fitCut(photo, c); const k = side / shown / count;
      return fitCut(photo, { x: c.x - ((e.clientX - was.x) * k) / photo.width, y: c.y - ((e.clientY - was.y) * k) / photo.height, zoom: before ? c.zoom * (now / before) : c.zoom });
    });
  };
  const lift = (e: React.PointerEvent) => fingers.current.delete(e.pointerId);
  const step = (x: number, y: number) => setCut((c) => fitCut(photo, { ...c, x: c.x + x, y: c.y + y }));
  return (
    <dialog ref={dialog} className="ws-photo" aria-labelledby="ws-photo-title" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h2 id="ws-photo-title">{say('Поместите фото в шар', 'Фотоны шарға орналастырыңыз')}</h2>
      <canvas ref={canvas} width={SIZE} height={SIZE} tabIndex={0} role="img" aria-label={say('Фото в шаре. Двигайте пальцем или стрелками', 'Шардағы фото. Саусақпен немесе көрсеткілермен жылжытыңыз')}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }} onPointerMove={move} onPointerUp={lift} onPointerCancel={lift}
        onKeyDown={(e) => { const at = ({ ArrowLeft: [-.03, 0], ArrowRight: [.03, 0], ArrowUp: [0, -.03], ArrowDown: [0, .03] } as Record<string, number[]>)[e.key]; if (at) { e.preventDefault(); step(at[0], at[1]); } }} />
      <label>{say('Ближе', 'Жақынырақ')}<input type="range" min={1} max={5} step={.01} value={cut.zoom} onChange={(e) => { const zoom = Number(e.target.value); setCut((c) => fitCut(photo, { ...c, zoom })); }} /></label>
      <div><button type="button" onClick={onClose}>{say('Отмена', 'Болдырмау')}</button><button type="button" className="ws-main" onClick={() => onReady(cutPhoto(photo, cut))}>{say('Готово', 'Дайын')}</button></div>
    </dialog>
  );
}
