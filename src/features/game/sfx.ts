import { usePrefs } from '../settings/usePrefs'

/** Tiny synthesized sound effects (no audio files). Off unless the user turns them on in Settings. */
export type Sfx = 'hit' | 'crit' | 'win' | 'lose' | 'reward' | 'levelup' | 'roll' | 'reveal' | 'quest'

/** [frequency Hz, start s, length s] */
const NOTES: Record<Sfx, { wave: OscillatorType; vol: number; notes: [number, number, number][] }> = {
  hit: { wave: 'square', vol: 0.05, notes: [[170, 0, 0.06], [110, 0.05, 0.05]] },
  crit: { wave: 'square', vol: 0.07, notes: [[330, 0, 0.05], [220, 0.05, 0.05], [120, 0.1, 0.1]] },
  win: { wave: 'triangle', vol: 0.12, notes: [[523, 0, 0.1], [659, 0.1, 0.1], [784, 0.2, 0.18]] },
  lose: { wave: 'triangle', vol: 0.1, notes: [[330, 0, 0.14], [262, 0.14, 0.14], [196, 0.28, 0.24]] },
  reward: { wave: 'triangle', vol: 0.12, notes: [[659, 0, 0.09], [880, 0.09, 0.2]] },
  levelup: { wave: 'triangle', vol: 0.14, notes: [[523, 0, 0.1], [659, 0.1, 0.1], [784, 0.2, 0.1], [1047, 0.3, 0.35]] },
  roll: { wave: 'square', vol: 0.03, notes: [[420, 0, 0.03]] },
  reveal: { wave: 'triangle', vol: 0.12, notes: [[440, 0, 0.08], [660, 0.08, 0.08], [990, 0.16, 0.25]] },
  quest: { wave: 'triangle', vol: 0.1, notes: [[784, 0, 0.08], [1047, 0.08, 0.16]] },
}

let ctx: AudioContext | null = null

export function playSfx(name: Sfx): void {
  if (!usePrefs.getState().gameSounds || typeof AudioContext === 'undefined') return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const { wave, vol, notes } = NOTES[name]
    for (const [freq, at, len] of notes) {
      const osc = ctx.createOscillator(), gain = ctx.createGain()
      const t = ctx.currentTime + at
      osc.type = wave
      osc.frequency.value = freq
      gain.gain.setValueAtTime(vol, t)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + len)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + len)
    }
  } catch { /* sound is decoration: never let it break the screen */ }
}
