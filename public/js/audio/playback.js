// Playback for phase one. Verovio's timemap supplies the schedule, so tempo,
// ties, dots and meter changes are already resolved before audio sees them.
//
// The voice here is a short additive patch, not a sampler. Swapping it for the
// sampled instruments is a change to `voice()` alone - nothing else moves.

import { midiOf } from '../model/score.js';

const A4 = 440;
export function midiToHz(midi) { return A4 * Math.pow(2, (midi - 69) / 12); }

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
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    return this.ctx;
  }

  // One sounding note. Replace the body to move to sampled instruments.
  voice(midi, startAt, durSec, velocity = 0.8) {
    const ctx = this.ctx;
    const freq = midiToHz(midi);
    const gain = ctx.createGain();
    const peak = Math.min(0.26, 0.3 * velocity);
    const attack = 0.012;
    const release = Math.min(0.5, Math.max(0.12, durSec * 0.45));

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(peak, startAt + attack);
    gain.gain.setTargetAtTime(peak * 0.62, startAt + attack, 0.22);
    gain.gain.setTargetAtTime(0.0001, startAt + durSec, release / 4);

    const stopAt = startAt + durSec + release;
    const partials = [
      { ratio: 1, level: 1, type: 'triangle' },
      { ratio: 2, level: 0.22, type: 'sine' },
      { ratio: 3, level: 0.09, type: 'sine' },
      { ratio: 4.01, level: 0.04, type: 'sine' },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = p.type;
      osc.frequency.value = freq * p.ratio;
      g.gain.value = p.level;
      osc.connect(g); g.connect(gain);
      osc.start(startAt);
      osc.stop(stopAt);
      this.nodes.push(osc);
    }

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(Math.min(9000, freq * 7), startAt);
    gain.connect(tone);
    tone.connect(this.master);
    this.nodes.push(gain, tone);
  }

  // Build note start and end times from the timemap, then schedule them.
  async play(score, timemap, { fromMs = 0 } = {}) {
    await this.unlock();
    this.stop(true);

    const byId = new Map();
    for (const part of score.parts) {
      for (const measure of part.measures) {
        for (const voice of measure.voices) {
          for (const el of voice.elements) {
            byId.set(el.id, el);
            // A chord is reported by Verovio one notehead at a time.
            if (el.kind === 'chord') for (const n of el.notes) byId.set(n.id, { ...n, kind: 'note' });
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
    const keySig = score.scoreDef.keySig || 0;
    let scheduled = 0;

    for (const ev of events) {
      if (ev.end <= fromMs) continue;
      const el = byId.get(ev.id);
      if (!el) continue;

      const startSec = now + Math.max(0, ev.start - fromMs) / 1000;
      const durSec = Math.max(0.05, (ev.end - ev.start) / 1000);

      if (el.kind === 'note') {
        this.voice(midiOf(el, keySig), startSec, durSec);
        scheduled++;
      } else if (el.kind === 'chord') {
        for (const n of el.notes) { this.voice(midiOf(n, keySig), startSec, durSec, 0.68); scheduled++; }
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
