/** The map of wishes as a file: a picture 1080×1920 or, where the phone can write MP4, a short video of its birth with the sound. */
import { filmSound, orchestra } from './wishSound';
import { prepareScene, SIZE, splitTheme } from './wishWorld';
import type { WishMap } from './wishes';

const NAME = 'karta-zhelaniy-2027';
const VIDEO = { width: 720, height: 1280, fps: 30, bits: 6_000_000 };
const FORMATS = ['video/mp4;codecs=avc1.4d0028,mp4a.40.2', 'video/mp4;codecs=avc1.4d0028', 'video/mp4;codecs=avc1', 'video/mp4'];
const format = () => (typeof MediaRecorder === 'undefined' ? undefined : FORMATS.find((type) => MediaRecorder.isTypeSupported(type)));
export const canFilm = () => !!format() && 'captureStream' in HTMLCanvasElement.prototype;

function screen(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.scale(width / SIZE.width, height / SIZE.height);
  return { canvas, context };
}

export async function scenePicture(map: WishMap, kz: boolean): Promise<File> {
  const scene = await prepareScene(map, kz);
  const { canvas, context } = screen(SIZE.width, SIZE.height);
  scene.draw(context, scene.duration + 1);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', .92));
  if (!blob) throw new Error('Не получилось сохранить картинку, попробуйте ещё раз');
  return new File([blob], `${NAME}.jpg`, { type: 'image/jpeg' });
}

export async function sceneVideo(map: WishMap, kz: boolean): Promise<File> {
  const scene = await prepareScene(map, kz);
  const { canvas, context } = screen(VIDEO.width, VIDEO.height);
  scene.draw(context, 0);
  const heard = filmSound(); const sounds = heard && await orchestra(splitTheme(map.theme).world, heard);
  const stream = canvas.captureStream(VIDEO.fps);
  if (heard && sounds) heard.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  const last = scene.bursts[scene.bursts.length - 1];
  const events = [...scene.flights.map((at) => ({ at, play: () => sounds?.fly() })), ...scene.bursts.map((at, i) => ({ at, play: () => sounds?.ding(i) })), { at: last + .35, play: () => sounds?.finale() }].sort((a, b) => a.at - b.at);
  const recorder = new MediaRecorder(stream, { mimeType: format(), videoBitsPerSecond: VIDEO.bits });
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const stopped = new Promise<void>((resolve, reject) => { recorder.onstop = () => resolve(); recorder.onerror = () => reject(new Error('Не получилось снять видео, скачайте картинку')); });
  const length = scene.duration + 4.5;
  recorder.start(); sounds?.music();
  const from = performance.now();
  const step = () => {
    const time = (performance.now() - from) / 1000;
    while (events.length && events[0].at <= time) events.shift()!.play();
    scene.draw(context, Math.min(time, length));
    if (time > length - 1) sounds?.loud(false);
    if (time < length) requestAnimationFrame(step); else recorder.stop();
  };
  requestAnimationFrame(step);
  await stopped; sounds?.stop();
  return new File(parts, `${NAME}.mp4`, { type: 'video/mp4' });
}

export function saveFile(file: File) {
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
