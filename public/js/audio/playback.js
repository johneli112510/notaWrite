// Playback for phase one. Verovio's timemap supplies the schedule, so tempo,
// ties, dots and meter changes are already resolved before audio sees them.
//
// The voice here is a short additive patch, not a sampler. Swapping it for the
// sampled instruments is a change to `voice()` alone - nothing else moves.

import { pianoWave } from './media.js';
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
    this.volume = .8;
    this.engine = 'live';
    this.serial = 0;
    this.ctx = null;
    this.master = null;
    this.playing = false;
    this.nodes = new Set();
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
    if (!this.ctx || this.ctx.state === 'closed') {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -10;
      this.limiter.ratio.value = 8;
      this.master.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);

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
      let timeout;
      try {
        await Promise.race([this.ctx.resume(), new Promise((_,reject)=>{
          timeout=setTimeout(()=>reject(new Error('Audio paused. Try Sound → Compatibility.')),2200);
        })]);
      } finally { clearTimeout(timeout); }
      if (this.ctx.state !== 'running') throw new Error('Audio suspended. Try Sound → Compatibility.');
    }
    return this.ctx;
  }

  /// iOS suspends the context when the app goes to the background and does not
  /// always bring it back, which looks exactly like playback being broken. A
  /// context that is awake again on return costs nothing; one that is not makes
  /// the next Play silent.
  watchForSuspension() {
    const wake = () => {
      if (this.ctx && ['suspended','interrupted'].includes(this.ctx.state)) this.ctx.resume().catch(() => {});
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
      this.nodes.add(osc); this.nodes.add(g);
      osc.onended = () => {
        osc.disconnect(); g.disconnect();
        this.nodes.delete(osc); this.nodes.delete(g);
      };
    }

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(Math.min(11000, freq * spec.bright), startAt);
    gain.connect(tone);
    tone.connect(this.master);

  }

  // Build note start and end times from the timemap, then schedule them.
  async play(score, timemap, { fromMs = 0 } = {}) {
    this.stop();
    const serial = this.serial;
    if (this.engine === 'live') {
      await this.unlock();
      if (serial !== this.serial) return 0;
    }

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

    const notes = [];
    for (const ev of events) {
      const hit = byId.get(ev.id);
      if (!hit || ev.end <= fromMs || ev.end <= ev.start) continue;
      const {el,part,keySig} = hit;
      for (const note of el.kind === 'chord' ? el.notes : el.kind === 'note' ? [el] : []) {
        notes.push({midi:midiOf(note,keySig)+(part.transpose||0), sound:part.sound,
          at:Math.max(0,ev.start-fromMs)/1000,length:(ev.end-Math.max(fromMs,ev.start))/1000});
      }
    }
    if (!notes.length) return 0;
    this.durationMs = notes.reduce((max,n)=>Math.max(max,(n.at+n.length)*1000),0)+fromMs;
    let now = 0;
    if (this.engine === 'media') {
      await this.playMedia(notes);
      if (serial !== this.serial) return 0;
    } else {
      now = this.ctx.currentTime + .05;
      for(const n of notes) this.voice(n.midi,now+n.at,n.length,.85,n.sound);
    }
    this.playing = true;
    this.startedAt = now;
    this.offsetMs = fromMs;
    this.tick();
    return notes.length;
  }

  async playMedia(notes) {
    const blob = pianoWave(notes,this.volume);
    this.mediaURL = URL.createObjectURL(blob);
    const audio = this.media = new Audio(this.mediaURL);
    audio.onended = () => {
      if (this.media === audio) { this.stop(); this.onEnd?.(); }
    };
    await audio.play();
  }

  async preview(notes) {
    if (this.playing || !notes.length) return;
    this.stop(true);
    const serial = this.serial;
    if (this.engine === 'media') return this.playMedia(notes);
    await this.unlock();
    if (serial !== this.serial) return;
    for(const n of notes) this.voice(n.midi,this.ctx.currentTime+.015+n.at,n.length,.85,n.sound);
  }

  tick() {
    if (!this.playing) return;
    const ms = this.offsetMs + (this.media ? this.media.currentTime : this.ctx.currentTime - this.startedAt) * 1000;
    if (this.onTick) this.onTick(Math.max(0, ms));
    if (ms > this.durationMs + 400) { this.stop(); if (this.onEnd) this.onEnd(); return; }
    this.raf = requestAnimationFrame(() => this.tick());
  }

  stop(silent = false) {
    this.serial++;
    if (this.media) {
      this.media.onended = null;
      this.media.pause();
      URL.revokeObjectURL(this.mediaURL);
      this.media = null;
    }
    this.playing = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    for (const node of this.nodes) {
      try { if (node.stop) node.stop(); node.disconnect(); } catch (_) { /* already gone */ }
    }
    this.nodes = new Set();
    if (!silent && this.onTick) this.onTick(null);
  }
}

