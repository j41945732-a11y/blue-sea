// 푸른 바다 · Web Audio 합성 효과음 (외부 파일 없음)
export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.ambient = null;
    this.ambGain = null;
    this.ready = false;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      this.ready = true;
      this._startAmbient();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    } catch (e) { this.ctx = null; return false; }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  _startAmbient() {
    if (!this.ctx || this.ambient) return;
    const ctx = this.ctx;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2 + white * 0.25;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.4;
    const g = ctx.createGain(); g.gain.value = 0.16;
    // 느린 파도 쓸렁임
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.075;
    lfo.connect(lfoG); lfoG.connect(g.gain);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(); lfo.start();
    this.ambient = src; this.ambGain = g;
  }

  setAmbientLevel(k) { // 0..1 (바다에 가까울수록 큼)
    if (this.ambGain && this.ctx) this.ambGain.gain.setTargetAtTime(0.08 + 0.14 * k, this.ctx.currentTime, 0.4);
  }

  _tone(freq, dur = 0.12, type = 'sine', gain = 0.18, when = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }

  _noise(dur = 0.25, freq = 1200, gain = 0.16, type = 'bandpass', when = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0);
  }

  button() { this._tone(620, 0.07, 'triangle', 0.14); this._tone(880, 0.05, 'sine', 0.08, 0.03); }
  cast() { this._noise(0.3, 900, 0.14, 'bandpass'); this._tone(420, 0.12, 'sine', 0.1, 0.02, 240); }
  bite() { this._tone(920, 0.09, 'square', 0.1); this._tone(1220, 0.09, 'square', 0.1, 0.12); }
  catch() { [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.18, 'triangle', 0.15, i * 0.075)); }
  miss() { this._tone(330, 0.22, 'sawtooth', 0.08, 0, 170); }
  collect() { this._tone(520, 0.09, 'sine', 0.16, 0, 860); this._tone(1040, 0.08, 'triangle', 0.08, 0.08); }
  chest() { [660, 880, 1320].forEach((f, i) => this._tone(f, 0.22, 'triangle', 0.14, i * 0.09)); }
  cook() { this._noise(0.5, 2600, 0.12, 'highpass'); this._tone(480, 0.1, 'triangle', 0.12, 0.12); this._tone(720, 0.14, 'triangle', 0.12, 0.24); }
  rest() { [392, 523, 659].forEach((f, i) => this._tone(f, 0.5, 'sine', 0.11, i * 0.16)); }
  hop() { this._tone(280, 0.12, 'sine', 0.14, 0, 520); }
  discover() { [392, 494, 587, 784].forEach((f, i) => this._tone(f, 0.3, 'triangle', 0.12, i * 0.11)); }
}
