/** The resident's own photo inside a wish: a small square cut on the phone, without the place and date that a camera writes. */
const SIDE = 420;
const LIMIT = 110_000;   // characters of the ready picture, a little under the server's limit
const LARGEST = 1600;

/** Opens the chosen file; a large photo is made smaller at once, so an old phone does not run out of memory. */
export async function openPhoto(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url;
    await img.decode();
    const k = Math.min(1, LARGEST / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k)); canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

/** `x`, `y` — the centre of the cut in parts of the photo, `zoom` — how much closer than the largest square. */
export interface Cut { x: number; y: number; zoom: number }
export function fitCut(photo: HTMLCanvasElement, cut: Cut): Cut & { side: number } {
  const zoom = Math.min(5, Math.max(1, cut.zoom));
  const side = Math.min(photo.width, photo.height) / zoom;
  const inside = (at: number, size: number) => Math.min(1 - side / size / 2, Math.max(side / size / 2, at));
  return { zoom, side, x: inside(cut.x, photo.width), y: inside(cut.y, photo.height) };
}
export function drawCut(c: CanvasRenderingContext2D, photo: HTMLCanvasElement, cut: Cut, size: number) {
  const { x, y, side } = fitCut(photo, cut);
  c.imageSmoothingQuality = 'high';
  c.fillStyle = '#fff'; c.fillRect(0, 0, size, size);
  c.drawImage(photo, x * photo.width - side / 2, y * photo.height - side / 2, side, side, 0, 0, size, size);
}
export function cutPhoto(photo: HTMLCanvasElement, cut: Cut): string {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIDE;
  drawCut(canvas.getContext('2d')!, photo, cut, SIDE);
  let ready = '';
  for (const quality of [.86, .76, .64, .5, .35]) { ready = canvas.toDataURL('image/jpeg', quality); if (ready.length <= LIMIT) break; }
  return ready;
}
