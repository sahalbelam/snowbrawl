// All sounds are synthesized with plain Web Audio nodes: no files, and nothing that needs https.
import type { V3 } from "../shared/types";
import type { IAudio, Sfx } from "./contract";

const MAX_VOICES = 40;
/** How far a sound carries (reference distance, m) and how much it matters when voices run out. */
const INFO: Partial<Record<Sfx, { ref: number; prio: number }>> = {
  shot0: { ref: 9, prio: 2 }, shot1: { ref: 11, prio: 2 }, shot2: { ref: 15, prio: 3 }, shot3: { ref: 8, prio: 2 }, explosion: { ref: 18, prio: 5 },
  step: { ref: 3, prio: 0 }, stepIce: { ref: 3, prio: 0 }, impact: { ref: 3, prio: 0 }, zombie: { ref: 5, prio: 1 }, swing: { ref: 4, prio: 1 }, death: { ref: 7, prio: 2 },
};

export class GameAudio implements IAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode; private bus!: GainNode; private noiseBuf!: AudioBuffer; private crunchBuf!: AudioBuffer; private verb!: ConvolverNode;
  private volume = 0.7; private voices = 0; private lx = 0; private ly = 0; private lz = 0;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try { this.build(new AC({ latencyHint: "interactive" })); } catch { return; }
    }
    if (this.ctx!.state !== "running") void this.ctx!.resume().catch(() => {});
  }
  private build(ctx: AudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.14;
    this.master = ctx.createGain(); this.master.gain.value = this.volume;
    this.bus = ctx.createGain(); this.bus.gain.value = 0.8;
    this.bus.connect(comp).connect(this.master).connect(ctx.destination);
    const rate = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, rate * 2, rate);
    const n = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    // Sparse random grains: dry snow under a rolling ball.
    this.crunchBuf = ctx.createBuffer(1, rate, rate);
    const c = this.crunchBuf.getChannelData(0);
    for (let i = 0, amp = 0; i < c.length; i++) { if (Math.random() < 0.006) amp = 0.3 + Math.random() * 0.7; c[i] = (Math.random() * 2 - 1) * amp; amp *= 0.988; }
    // Short outdoor slap for loud sounds
    this.verb = ctx.createConvolver();
    const ir = ctx.createBuffer(2, rate * 0.9, rate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) { const t = i / d.length; d[i] = (Math.random() * 2 - 1) * (1 - t) ** 3.5 * (i < rate * 0.02 ? 0 : 1); } }
    this.verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.16;
    this.verb.connect(wet).connect(this.bus);
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }

  listener(p: V3, yaw: number, pitch: number) {
    this.lx = p.x; this.ly = p.y; this.lz = p.z;
    if (!this.ctx) return;
    const l = this.ctx.listener, cp = Math.cos(pitch), sp = Math.sin(pitch), s = Math.sin(yaw), c = Math.cos(yaw);
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = -s * cp; l.forwardY.value = sp; l.forwardZ.value = -c * cp;
      l.upX.value = s * sp; l.upY.value = cp; l.upZ.value = c * sp;
    } else { // Firefox
      l.setPosition(p.x, p.y, p.z); l.setOrientation(-s * cp, sp, -c * cp, s * sp, cp, c * sp);
    }
  }

  play(s: Sfx, p?: V3, gain = 1) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || gain <= 0) return;
    const info = INFO[s] ?? { ref: 6, prio: 2 };
    if (p) {
      const d = Math.hypot(p.x - this.lx, p.y - this.ly, p.z - this.lz);
      if (d > info.ref * 14) return;
      if (this.voices > MAX_VOICES * 0.6 && info.prio < 2) return;
    }
    if (this.voices >= MAX_VOICES && info.prio < 4) return;
    const t = ctx.currentTime, out = ctx.createGain();
    out.gain.value = gain;
    let end: AudioNode = out;
    if (p) {
      const pan = ctx.createPanner();
      pan.panningModel = this.voices < 14 ? "HRTF" : "equalpower"; pan.distanceModel = "inverse"; pan.refDistance = info.ref; pan.rolloffFactor = 1.5;
      pan.positionX ? ((pan.positionX.value = p.x), (pan.positionY.value = p.y), (pan.positionZ.value = p.z)) : pan.setPosition(p.x, p.y, p.z);
      out.connect(pan); end = pan;
    }
    end.connect(this.bus);
    if (s === "explosion" || s.startsWith("shot")) end.connect(this.verb);
    const len = this.synth(ctx, s, t, out);
    this.voices++;
    setTimeout(() => { this.voices--; end.disconnect(); out.disconnect(); }, len * 1000 + 120);
  }

  // ---- building blocks ----
  private env(ctx: AudioContext, t: number, peak: number, attack: number, decay: number): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }
  private tone(ctx: AudioContext, out: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, peak: number, decay: number, attack = 0.002) {
    const o = ctx.createOscillator(), g = this.env(ctx, t, peak, attack, decay);
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + attack + decay);
    o.connect(g).connect(out); o.start(t); o.stop(t + attack + decay + 0.02);
  }
  private noise(ctx: AudioContext, out: AudioNode, t: number, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, decay: number, attack = 0.001, buf = this.noiseBuf, rate = 1) {
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = this.env(ctx, t, peak, attack, decay);
    n.buffer = buf; n.playbackRate.value = rate; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + attack + decay);
    n.connect(f).connect(g).connect(out); n.start(t, Math.random() * (buf.duration - attack - decay - 0.05 > 0 ? buf.duration - attack - decay - 0.05 : 0)); n.stop(t + attack + decay + 0.02);
  }

  /** Schedules one sound and returns its length in seconds. */
  private synth(c: AudioContext, s: Sfx, t: number, o: AudioNode): number {
    const v = 0.94 + Math.random() * 0.12; // small pitch variation so repeats do not sound mechanical
    switch (s) {
      case "shot0": // crisp, tight crack
        this.noise(c, o, t, "highpass", 1900, 900, 0.7, 0.5, 0.07); this.noise(c, o, t, "lowpass", 3400 * v, 380, 1, 0.75, 0.13); this.tone(c, o, t, "triangle", 300 * v, 62, 0.8, 0.09); return 0.2;
      case "shot1": // heavy boom, then the pump
        this.noise(c, o, t, "lowpass", 2500, 140, 0.8, 1.2, 0.34); this.noise(c, o, t, "highpass", 1400, 700, 0.5, 0.4, 0.06); this.tone(c, o, t, "sine", 150 * v, 34, 1.2, 0.26);
        this.noise(c, o, t + 0.34, "bandpass", 1500, 900, 3, 0.22, 0.05); this.noise(c, o, t + 0.48, "bandpass", 2200, 1500, 3, 0.26, 0.05); return 0.62;
      case "shot2": // glassy, long tail
        this.noise(c, o, t, "highpass", 2600, 500, 0.6, 0.8, 0.12); this.noise(c, o, t, "lowpass", 4200, 170, 1, 0.95, 0.5); this.tone(c, o, t, "sawtooth", 210 * v, 38, 0.6, 0.16);
        this.tone(c, o, t, "sine", 2700 * v, 1250, 0.17, 0.4); this.tone(c, o, t + 0.01, "sine", 4100 * v, 2100, 0.08, 0.5); return 0.62;
      case "shot3": // bubbly pop
        this.tone(c, o, t, "square", 620 * v, 120, 0.32, 0.07); this.tone(c, o, t, "sine", 330 * v, 75, 0.8, 0.1); this.noise(c, o, t, "bandpass", 2600, 700, 0.8, 0.6, 0.08); return 0.16;
      case "dry": this.noise(c, o, t, "bandpass", 3200, 2600, 6, 0.35, 0.025); this.tone(c, o, t, "square", 900, 600, 0.05, 0.02); return 0.08;
      case "reload":
        this.noise(c, o, t, "bandpass", 1700, 900, 4, 0.4, 0.05); this.tone(c, o, t, "square", 240, 140, 0.07, 0.04);
        this.noise(c, o, t + 0.55, "bandpass", 1100, 1900, 4, 0.4, 0.05); this.tone(c, o, t + 0.56, "triangle", 200, 330, 0.18, 0.05);
        this.noise(c, o, t + 0.85, "bandpass", 2600, 2100, 5, 0.42, 0.035); return 0.95;
      case "switch": this.noise(c, o, t, "bandpass", 900, 2600, 2, 0.24, 0.09, 0.03); this.noise(c, o, t + 0.11, "bandpass", 2600, 2200, 6, 0.26, 0.03); return 0.18;
      case "hit": this.tone(c, o, t, "square", 1250, 900, 0.12, 0.035); this.noise(c, o, t, "bandpass", 3600, 2600, 2, 0.25, 0.03); return 0.08;
      case "headshot": this.tone(c, o, t, "sine", 2350, 2300, 0.32, 0.22); this.tone(c, o, t, "sine", 3520, 3500, 0.18, 0.3); this.noise(c, o, t, "highpass", 5000, 4000, 1, 0.22, 0.03); return 0.35;
      case "kill": this.tone(c, o, t, "triangle", 660, 660, 0.28, 0.09); this.tone(c, o, t + 0.08, "triangle", 990, 990, 0.3, 0.2); this.noise(c, o, t, "lowpass", 1200, 300, 1, 0.3, 0.09); return 0.32;
      case "hurt": this.tone(c, o, t, "sine", 190, 70, 0.7, 0.13); this.noise(c, o, t, "lowpass", 900, 250, 1, 0.55, 0.1); return 0.18;
      case "explosion":
        this.noise(c, o, t, "lowpass", 3800, 60, 0.7, 1.6, 1.0, 0.003); this.tone(c, o, t, "sine", 120 * v, 22, 1.7, 0.7); this.noise(c, o, t, "highpass", 1500, 500, 0.5, 0.6, 0.11);
        this.noise(c, o, t + 0.15, "bandpass", 700, 200, 0.8, 0.4, 0.9, 0.05, this.crunchBuf, 0.7); return 1.2;
      case "throw": this.noise(c, o, t, "bandpass", 500, 1700, 1.4, 0.4, 0.14, 0.05); return 0.22;
      case "jump": this.noise(c, o, t, "bandpass", 420, 950, 1, 0.24, 0.08, 0.015); this.tone(c, o, t, "sine", 170, 300, 0.2, 0.08, 0.01); return 0.14;
      case "land": this.tone(c, o, t, "sine", 125, 48, 0.6, 0.11); this.noise(c, o, t, "lowpass", 1700, 300, 0.7, 0.8, 0.15, 0.002, this.crunchBuf); return 0.2;
      case "step": this.noise(c, o, t, "bandpass", 1300 * v, 700, 0.6, 0.55, 0.11, 0.02, this.crunchBuf, 0.9 + Math.random() * 0.3); return 0.16;
      case "stepIce": this.noise(c, o, t, "highpass", 3000 * v, 4600, 1, 0.1, 0.12, 0.04); this.tone(c, o, t, "sine", 2100 * v, 1500, 0.025, 0.08); return 0.2;
      case "stepSoft": this.noise(c, o, t, "lowpass", 900 * v, 350, 0.6, 0.6, 0.12, 0.02, this.crunchBuf, 0.7 + Math.random() * 0.2); return 0.16;
      case "stepHard": this.tone(c, o, t, "sine", 190 * v, 90, 0.22, 0.05); this.noise(c, o, t, "bandpass", 2100 * v, 1200, 1, 0.3, 0.05, 0.002); return 0.12;
      case "stepWater": this.noise(c, o, t, "bandpass", 700 * v, 2200, 1.4, 0.45, 0.16, 0.03); this.tone(c, o, t + 0.03, "sine", 420 * v, 900, 0.05, 0.07); return 0.24;
      case "pickup": this.tone(c, o, t, "triangle", 520, 540, 0.26, 0.08); this.tone(c, o, t + 0.07, "triangle", 780, 800, 0.26, 0.08); this.tone(c, o, t + 0.14, "triangle", 1040, 1060, 0.28, 0.2); return 0.4;
      case "zombie": { // creaking ice, not a voice
        const f = 85 + Math.random() * 70, osc = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), bp = c.createBiquadFilter(), g = this.env(c, t, 0.45, 0.12, 0.65);
        osc.type = "sawtooth"; osc.frequency.setValueAtTime(f, t); osc.frequency.linearRampToValueAtTime(f * 0.62, t + 0.8);
        lfo.type = "square"; lfo.frequency.setValueAtTime(15 + Math.random() * 9, t); lfo.frequency.linearRampToValueAtTime(5, t + 0.8); lg.gain.value = f * 0.3; lfo.connect(lg).connect(osc.frequency);
        bp.type = "bandpass"; bp.Q.value = 5; bp.frequency.setValueAtTime(420, t); bp.frequency.linearRampToValueAtTime(950, t + 0.35); bp.frequency.linearRampToValueAtTime(330, t + 0.8);
        osc.connect(bp).connect(g).connect(o); osc.start(t); lfo.start(t); osc.stop(t + 0.82); lfo.stop(t + 0.82);
        this.noise(c, o, t + 0.05, "bandpass", 1900, 900, 3, 0.4, 0.5, 0.05, this.crunchBuf, 0.6); return 0.85;
      }
      case "swing": this.noise(c, o, t, "bandpass", 380, 1500, 1.6, 0.7, 0.12, 0.06); this.tone(c, o, t + 0.04, "sawtooth", 170, 80, 0.13, 0.12); return 0.24;
      case "splat": this.noise(c, o, t, "lowpass", 2400, 260, 1, 0.85, 0.18); this.noise(c, o, t, "bandpass", 1500, 600, 0.8, 0.7, 0.22, 0.002, this.crunchBuf); this.tone(c, o, t, "sine", 240, 70, 0.4, 0.09); return 0.28;
      case "wave": // low horn
        for (const [d, f] of [[0, 98], [0.42, 98], [0.84, 147]] as const) { this.tone(c, o, t + d, "sawtooth", f, f, 0.24, 0.42, 0.05); this.tone(c, o, t + d, "sawtooth", f * 1.503, f * 1.5, 0.15, 0.42, 0.05); this.tone(c, o, t + d, "sine", f / 2, f / 2, 0.4, 0.4, 0.04); } return 1.4;
      case "waveClear": [523, 659, 784, 1047].forEach((f, i) => { this.tone(c, o, t + i * 0.11, "triangle", f, f, 0.25, i === 3 ? 0.55 : 0.16); this.tone(c, o, t + i * 0.11, "sine", f * 2, f * 2, 0.07, 0.2); }); return 1;
      case "death": this.noise(c, o, t, "lowpass", 2600, 200, 0.9, 1, 0.28); this.noise(c, o, t, "bandpass", 1200, 500, 0.7, 0.9, 0.4, 0.002, this.crunchBuf); this.tone(c, o, t, "sine", 260, 60, 0.6, 0.16); this.tone(c, o, t + 0.03, "triangle", 900, 300, 0.12, 0.14); return 0.5;
      case "pad": this.tone(c, o, t, "sine", 170, 900, 0.5, 0.24, 0.01); this.tone(c, o, t, "square", 85, 420, 0.09, 0.2, 0.01); this.noise(c, o, t, "bandpass", 700, 3200, 1.2, 0.36, 0.26, 0.02); return 0.34;
      case "impact": this.noise(c, o, t, "bandpass", 2300 * v, 900, 1.2, 0.5, 0.06); this.tone(c, o, t, "triangle", 380 * v, 150, 0.16, 0.04); return 0.1;
      case "win": [392, 523, 659, 784, 659, 1047].forEach((f, i) => { this.tone(c, o, t + i * 0.13, "triangle", f, f, 0.27, i === 5 ? 0.9 : 0.2); this.tone(c, o, t + i * 0.13, "sawtooth", f / 2, f / 2, 0.08, i === 5 ? 0.7 : 0.18); }); return 1.7;
      case "ui": this.tone(c, o, t, "sine", 880, 1180, 0.16, 0.05); return 0.08;
    }
    return 0.1;
  }
  /** Release the audio device. */
  close() { void this.ctx?.close().catch(() => {}); this.ctx = null; }
}
