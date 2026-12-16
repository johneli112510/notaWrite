// Playback for phase one. Verovio's timemap supplies the schedule, so tempo,
// ties, dots and meter changes are already resolved before audio sees them.
//
// The voice here is a short additive patch, not a sampler. Swapping it for the
// sampled instruments is a change to `voice()` alone - nothing else moves.

import { midiOf, keySigAt } from '../model/score.js';

const A4 = 440;
export function midiToHz(midi) { return A4 * Math.pow(2, (midi - 69) / 12); }

// Rough timbres, enough to tell a soprano line from a trombone line while
// drafting. Each is a handful of partials plus an envelope - the shape the
// sampler will replace, not a claim to realism.
//
// sustain: how much of the peak is held (1 = organ, low = plucked)
// bright:  lowpass cutoff as a multiple of the fundamental
export const INSTRUMENTS = {
  voice:   { attack: 0.055, sustain: 0.78, release: 0.30, bright: 5,
             partials: [[1, 1, 'triangle'], [2, 0.34, 'sine'], [3, 0.17, 'sine'], [4, 0.07, 'sine']] },
  piano:   { attack: 0.004, sustain: 0.30, release: 0.45, bright: 7,
             partials: [[1, 1, 'triangle'], [2, 0.30, 'sine'], [3, 0.12, 'sine'], [4.01, 0.05, 'sine']] },
  organ:   { attack: 0.02, sustain: 1.0, release: 0.12, bright: 8,
             partials: [[1, 1, 'sine'], [2, 0.55, 'sine'], [3, 0.3, 'sine'], [4, 0.22, 'sine'], [8, 0.1, 'sine']] },
  strings: { attack: 0.09, sustain: 0.9, release: 0.35, bright: 4,
             partials: [[1, 1, 'sawtooth'], [2, 0.16, 'sine'], [3, 0.08, 'sine']] },
  winds:   { attack: 0.045, sustain: 0.88, release: 0.22, bright: 5,
             partials: [[1, 1, 'sine'], [2, 0.12, 'sine'], [3, 0.26, 'sine'], [5, 0.06, 'sine']] },
  brass:   { attack: 0.035, sustain: 0.85, release: 0.26, bright: 6,
             partials: [[1, 1, 'sawtooth'], [2, 0.3, 'sine'], [3, 0.18, 'sine']] },
  guitar:  { attack: 0.005, sustain: 0.22, release: 0.5, bright: 6,
             partials: [[1, 1, 'triangle'], [2, 0.22, 'sine'], [3, 0.1, 'sine'], [5, 0.04, 'sine']] },
  perc:    { attack: 0.002, sustain: 0.08, release: 0.3, bright: 9,
             partials: [[1, 1, 'square'], [2.7, 0.4, 'square'], [5.3, 0.2, 'sine']] },
};

export function instrumentFor(sound) {
  return INSTRUMENTS[sound] || INSTRUMENTS.piano;
}

export class Playback {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.playing = false;
    this.nodes = [];
    this.startedAt = 0;
    this.offsetMs = 0;
    this.onTick = null;
    this.onEnd = null;
    this.raf = null;
    this.durationMs = 0;
  }

  // iOS will not start audio outside a real gesture, so this is called from
  // the transport button rather than on load.
  async unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;

      this.reverb = this.ctx.createConvolver();
      this.reverb.buffer = makeImpulse(this.ctx, 1.6, 2.4);
      this.wet = this.ctx.createGain();
      this.wet.gain.value = 0.22;

      this.master.connect(this.ctx.destination);
      this.master.connect(this.wet);
      this.wet.connect(this.reverb);
      this.reverb.connect(this.ctx.destination);

      // A WKWebView does not always bring its audio unit up for a Web Audio
      // graph alone. Playing one silent sample inside the gesture that created
      // the context does bring it up, and costs nothing when it was not needed.
      try {
        const source = this.ctx.createBufferSource();
        source.buffer = this.ctx.createBuffer(1, 1, 22050);
        source.connect(this.ctx.destination);
        source.start(0);
      } catch (_) { /* older engines refuse a one-frame buffer */ }

      this.watchForSuspension();
    }

    // resume() must be called in the same task as the gesture, so it is not
    // awaited behind anything else.
    if (this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch (_) { /* reported by audioState */ }
    }
    return this.ctx;
  }

  /// iOS suspends the context when the app goes to the background and does not
  /// always bring it back, which looks exactly like playback being broken. A
  /// context that is awake again on return costs nothing; one that is not makes
  /// the next Play silent.
  watchForSuspension() {
    const wake = () => {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
    window.addEventListener('pageshow', wake);
    window.addEventListener('focus', wake);
  }

  /// What the audio engine is actually doing, for the diagnostics line. The
  /// native shell cannot be debugged from here, so the app has to be able to
  /// say where it got stuck.
  get audioState() {
    if (!this.ctx) return 'not started';
    return `${this.ctx.state} @ ${Math.round(this.ctx.sampleRate)}Hz`;
  }

  // One sounding note. Replace the body to move to sampled instruments: the
  // signature stays the same, so nothing else has to change.
  voice(midi, startAt, durSec, velocity = 0.8, sound = 'piano') {
    const ctx = this.ctx;
    const spec = instrumentFor(sound);
    const freq = midiToHz(midi);

    const gain = ctx.createGain();
    const peak = Math.min(0.26, 0.3 * velocity);
    const release = Math.min(0.6, Math.max(0.1, spec.release));

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(peak, startAt + spec.attack);
    gain.gain.setTargetAtTime(peak * spec.sustain, startAt + spec.attack, 0.22);
    gain.gain.setTargetAtTime(0.0001, startAt + durSec, release / 4);

    const stopAt = startAt + durSec + release;

    for (const [ratio, level, type] of spec.partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq * ratio;
      g.gain.value = level;
      osc.connect(g); g.connect(gain);
      osc.start(startAt);
      osc.stop(stopAt);
      this.nodes.push(osc, g);
    }

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(Math.min(11000, freq * spec.bright), startAt);
    gain.connect(tone);
    tone.connect(this.master);
    this.nodes.push(gain, tone);
  }

  // Build note start and end times from the timemap, then schedule them.
  async play(score, timemap, { fromMs = 0 } = {}) {
    await this.unlock();
    this.stop(true);

    // Each id remembers the part it came from, so the right timbre and the
    // right transposition follow it to the sampler.
    const byId = new Map();
    for (const part of score.parts) {
      for (let mi = 0; mi < part.measures.length; mi++) {
        // The key in force at this bar, not the one the score opened with.
        const keySig = keySigAt(score, part, mi);
        for (const voice of part.measures[mi].voices) {
          for (const el of voice.elements) {
            byId.set(el.id, { el, part, keySig });
            // A chord is reported by Verovio one notehead at a time.
            if (el.kind === 'chord') {
              for (const n of el.notes) byId.set(n.id, { el: { ...n, kind: 'note' }, part, keySig });
            }
          }
        }
      }
    }

    const open = new Map();
    const events = [];
    let lastMs = 0;

    for (const entry of timemap) {
      const t = entry.tstamp || 0;
      lastMs = Math.max(lastMs, t);
      for (const id of entry.off || []) {
        if (open.has(id)) { events.push({ id, start: open.get(id), end: t }); open.delete(id); }
      }
      for (const id of entry.on || []) open.set(id, t);
    }
    for (const [id, start] of open) events.push({ id, start, end: lastMs });

    this.durationMs = Math.max(lastMs, ...events.map((e) => e.end), 0);

    const now = this.ctx.currentTime + 0.08;
    let scheduled = 0;

    for (const ev of events) {
      if (ev.end <= fromMs) continue;
      const hit = byId.get(ev.id);
      if (!hit) continue;

      const { el, part, keySig } = hit;
      const startSec = now + Math.max(0, ev.start - fromMs) / 1000;
      const durSec = Math.max(0.05, (ev.end - ev.start) / 1000);
      // A transposing instrument is written in one key and sounds in another.
      const shift = part.transpose || 0;
      const sound = part.sound || 'piano';

      if (el.kind === 'note') {
        this.voice(midiOf(el, keySig) + shift, startSec, durSec, 0.8, sound);
        scheduled++;
      } else if (el.kind === 'chord') {
        for (const n of el.notes) {
          this.voice(midiOf(n, keySig) + shift, startSec, durSec, 0.68, sound);
          scheduled++;
        }
      }
    }

    this.playing = true;
    this.startedAt = now;
    this.offsetMs = fromMs;
    this.tick();
    return scheduled;
  }

  tick() {
    if (!this.playing) return;
    const ms = this.offsetMs + (this.ctx.currentTime - this.startedAt) * 1000;
    if (this.onTick) this.onTick(Math.max(0, ms));
    if (ms > this.durationMs + 400) { this.stop(); if (this.onEnd) this.onEnd(); return; }
    this.raf = requestAnimationFrame(() => this.tick());
  }

  stop(silent = false) {
    this.playing = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    for (const node of this.nodes) {
      try { if (node.stop) node.stop(); node.disconnect(); } catch (_) { /* already gone */ }
    }
    this.nodes = [];
    if (!silent && this.onTick) this.onTick(null);
  }
}

// A cheap decaying-noise impulse. Replace with a real recorded response
// (OpenAIR has free ones) when the sampled instruments land.
function makeImpulse(ctx, seconds, decay) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return buffer;
}
