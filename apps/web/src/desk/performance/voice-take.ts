import { transcribeSinging, type Command, type SingTranscription, type Song } from "@creation-studio/synth";
import { tonicClass } from "../../pages/Synth/roll.ts";
import { prepareTake } from "./model.ts";

export type AudibleClock = { beat: number; time: number };
/** Worklet sample 0 on the audible clock. Message delivery time never becomes note time. */
export function voiceOriginBeat(clock: AudibleClock, frame: number, sampleRate: number, bpm: number, inputLatency = 0.01): number {
  return clock.beat + (frame / sampleRate - clock.time - inputLatency) * bpm / 60;
}

export type KeyOffer = { song: string; name: string; key: NonNullable<Song["key"]> };
export function voiceKeyOffer(song: Song, result: SingTranscription): KeyOffer | undefined {
  if (song.key || !result.notes.length || !result.key) return undefined;
  const best = result.key.best;
  return { song: song.id, name: best.name, key: { tonic: best.name.split(" ")[0]!, mode: best.mode, origin: "take", uncertainty: 1 - Math.max(0, Math.min(1, best.score)) } };
}
/** The offer is stale if a key has since been set, or the player opened another song. */
export function acceptVoiceKey(song: Song, offer: KeyOffer): Command[] {
  return song.id === offer.song && !song.key ? [{ op: "set", field: "key", value: offer.key }] : [];
}

/** Freeze the destination, tempo and key at Record; commit nothing until the PCM has been transcribed. */
export function prepareVoiceTake(song: Song, channel: string, beat: number, bpm: number, selection?: Parameters<typeof prepareTake>[4]) {
  const destination = prepareTake(song, channel, beat, { grid: 0.25, strength: 1, bpm }, selection);
  const tonic = song.key && tonicClass(song.key.tonic);
  if (song.key && tonic === undefined) throw new Error(`The song key ${song.key.tonic} is not a note name. Choose a song key before recording Voice.`);
  const snapScale = song.key && tonic !== undefined ? { tonic, mode: song.key.mode } : "key";
  return {
    destination,
    stop(pcm: Float32Array, sampleRate: number, originBeat: number) {
      const result = transcribeSinging(pcm, sampleRate, { bpm, originBeat, grid: 0.25, strength: 1, snapScale });
      // Feed unfolded song beats through the SAME recorder as MIDI: block offsets, overdub ids,
      // loop folding and notes cut at the end of a pass all belong to that recorder.
      for (const note of result.notes) {
        destination.recorder.noteOn(note.pitch, note.velocity, note.start, note.accent);
        destination.recorder.noteOff(note.pitch, note.start + note.duration);
      }
      return { commands: destination.stop(originBeat + pcm.length / sampleRate * bpm / 60), offer: voiceKeyOffer(song, result), notes: result.notes.length };
    },
  };
}
