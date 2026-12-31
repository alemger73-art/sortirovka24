/** The sounds of the wish map: music of each world, the flight of a wish, its bell and the final shimmer. */
import type { World } from './wishWorld';

/** Seconds after which the music of a world begins again; its last notes are still fading then. */
const LOOP: Record<World, number> = { tree: 18, sky: 27.2, rails: 19.2 };
/** The bells of the wishes climb a pentatonic scale, in tune with all the music. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19];
let context: AudioContext | undefined;
const samples = new Map<string, Promise<AudioBuffer>>();

/** Must be called from a tap: phones allow sound only then. */
export function wakeSound() { try { context ??= new AudioContext(); void context.resume(); } catch { context = undefined; } }
export const soundAwake = () => context?.state === 'running';

function sample(audio: AudioContext, name: string) {
  let loading = samples.get(name);
  if (!loading) {
    loading = fetch(`/wishes/sound/${name}.mp3`).then((r) => { if (!r.ok) throw new Error(name); return r.arrayBuffer(); }).then((data) => audio.decodeAudioData(data));
    loading.catch(() => samples.delete(name));
    samples.set(name, loading);
  }
  return loading;
}

export interface Orchestra { music: () => void; fly: () => void; ding: (i: number) => void; finale: () => void; loud: (on: boolean) => void; stop: () => void }

/** Null when the phone has not allowed sound or the sounds did not load: the map works silently. `film` plays into a video, not aloud. */
export async function orchestra(world: World, film?: MediaStreamAudioDestinationNode): Promise<Orchestra | null> {
  const audio = context;
  if (!audio) return null;
  const loaded = await Promise.all([world, 'fly', 'ding', 'finale'].map((name) => sample(audio, name))).catch(() => null);
  if (!loaded) return null;
  const [music, fly, ding, finale] = loaded;
  const volume = audio.createGain();
  volume.connect(film ?? audio.destination);
  const play = (buffer: AudioBuffer, level: number, rate = 1, when = 0) => {
    const source = audio.createBufferSource(); const gain = audio.createGain();
    source.buffer = buffer; source.playbackRate.value = rate; gain.gain.value = level;
    source.connect(gain).connect(volume); source.start(when);
  };
  let timer = 0; let next = 0;
  return {
    music: () => {
      if (timer) return;
      next = audio.currentTime;
      const ahead = () => { if (audio.currentTime > next - 2) { play(music, .55, 1, next); next += LOOP[world]; } };
      ahead(); timer = window.setInterval(ahead, 1000);
    },
    fly: () => play(fly, .4, .92 + Math.random() * .16),
    ding: (i) => play(ding, .6, 2 ** ((SCALE[i % SCALE.length] - 12) / 12)),
    finale: () => play(finale, .55),
    loud: (on) => volume.gain.setTargetAtTime(on ? 1 : 0, audio.currentTime, .12),
    stop: () => { clearInterval(timer); volume.gain.setTargetAtTime(0, audio.currentTime, .25); setTimeout(() => volume.disconnect(), 1500); },
  };
}
/** The way for the sound into a video. */
export const filmSound = () => (soundAwake() ? context!.createMediaStreamDestination() : null);
/** Silence while the page is not on the screen. */
export const pauseSound = (hidden: boolean) => { if (context) void (hidden ? context.suspend() : context.resume()); };
