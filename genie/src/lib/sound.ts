/** Small sounds made in the browser, so there are no audio files. Off until the user turns them on. */
type Sound = "add" | "remove" | "placed" | "delivered";
/** [frequency in Hz, start in s, length in s] */
const NOTES: Record<Sound, [number, number, number][]> = {
  add: [[587, 0, 0.09], [880, 0.07, 0.14]],
  remove: [[440, 0, 0.09], [330, 0.07, 0.13]],
  placed: [[523, 0, 0.16], [659, 0.11, 0.16], [784, 0.22, 0.34]],
  delivered: [[784, 0, 0.2], [1047, 0.16, 0.2], [784, 0.38, 0.2], [1047, 0.54, 0.5]],
};
const KEY = "twiggy-sound";
let audio: AudioContext | undefined;

export const soundIsOn = () => typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "on";
export function setSound(on: boolean) {
  localStorage.setItem(KEY, on ? "on" : "off");
  if (on) play("add");
}

export function play(sound: Sound) {
  if (!soundIsOn()) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    for (const [frequency, start, length] of NOTES[sound]) {
      const at = audio.currentTime + start;
      const note = audio.createOscillator();
      const volume = audio.createGain();
      note.type = "triangle";
      note.frequency.value = frequency;
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(0.16, at + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
      note.connect(volume).connect(audio.destination);
      note.start(at);
      note.stop(at + length + 0.02);
    }
  } catch { /* a page without sound still works */ }
}
