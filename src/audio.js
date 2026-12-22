// Procedural Web Audio API sound engine for tactile physics feedback

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.lastImpactTime = 0;
    this.lastLaserTime = 0;
    this.lastThrusterTime = 0;
    this.lastSizzleTime = 0;
    this.lastFireTime = 0;
    this.lastZapTime = 0;
    this.lastSolidifyTime = 0;
    this.activeVoices = 0;
    this.maxVoices = 24;
    this.viewportProvider = null;
  }

  setViewportProvider(fn) {
    this.viewportProvider = fn;
  }

  // Returns spatial proximity [0..1] based on viewport visibility, camera distance & zoom.
  // When (x, y) is omitted (UI clicks, tool feedback), returns 1.0.
  getSpatialProximity(x, y) {
    if (x === undefined || y === undefined || !this.viewportProvider) return 1.0;
    const { camX, camY, zoom, viewW, viewH } = this.viewportProvider();
    const z = Math.max(0.18, zoom || 1);
    const sx = (x - camX) * z + viewW * 0.5;
    const sy = (y - camY) * z + viewH * 0.5;
    const outX = Math.max(0, -sx, sx - viewW);
    const outY = Math.max(0, -sy, sy - viewH);
    const outDist = Math.hypot(outX, outY);

    const edgeFactor = Math.max(0, 1 - outDist / 420);
    if (edgeFactor <= 0) return 0;

    const worldDist = Math.hypot(x - camX, y - camY);
    const refDist = Math.max(460, 740 / Math.max(0.55, Math.min(1.4, z)));
    const normD = worldDist / refDist;
    const distFactor = 1 / (1 + 0.36 * normD * normD);
    const zoomGain = Math.min(1.0, Math.pow(Math.max(0.22, z), 0.65));
    return Math.min(1.0, edgeFactor * edgeFactor * distFactor * zoomGain);
  }

  // Returns output destination node (adds subtle distance low-pass muffling when far from camera)
  _spatialOut(prox, now) {
    if (prox >= 0.86) return this.masterGain;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(360 + prox * prox * 9200, now);
    lp.connect(this.masterGain);
    return lp;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;

      // Soft limiter / compressor to keep chain explosions punchy without clipping
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;

      this.masterGain.connect(comp);
      comp.connect(this.ctx.destination);
      this._buildNoiseBuffer();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _buildNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 1.5;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.02);
    }
  }

  _canPlay() {
    return this.ctx && !this.muted && this.ctx.state === 'running' && this.activeVoices < this.maxVoices;
  }

  _trackVoice(durationSec) {
    this.activeVoices++;
    setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, durationSec * 1000 + 30);
  }

  playImpact(material = 'wood', intensity = 0.5, x, y) {
    if (!this._canPlay()) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpactTime < 0.025) return;
    this.lastImpactTime = now;

    const clamped = Math.min(1, Math.max(0.06, intensity));
    const vol = clamped * 0.42 * prox;
    const out = this._spatialOut(prox, now);

    if (material === 'metal' || material === 'gear') {
      this._trackVoice(0.22);
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const baseFreq = 520 + Math.random() * 240;
      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(baseFreq, now);
      osc2.frequency.setValueAtTime(baseFreq * 2.41, now);
      osc1.frequency.exponentialRampToValueAtTime(baseFreq * 0.85, now + 0.18);

      gain.gain.setValueAtTime(Math.max(0.002, vol * 0.7), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(out);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.21);
      osc2.stop(now + 0.21);
      return;
    }

    if (material === 'glass') {
      this._trackVoice(0.14);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const freq = 1400 + Math.random() * 900;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.12);
      gain.gain.setValueAtTime(Math.max(0.002, vol * 0.5), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.14);
      return;
    }

    if (material === 'rubber') {
      this._trackVoice(0.16);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const startF = 160 + clamped * 160;
      osc.frequency.setValueAtTime(startF, now);
      osc.frequency.exponentialRampToValueAtTime(startF * 1.9, now + 0.07);
      osc.frequency.exponentialRampToValueAtTime(startF * 0.9, now + 0.14);
      gain.gain.setValueAtTime(Math.max(0.002, vol * 0.7), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.16);
      return;
    }

    // Wood / default thud
    this._trackVoice(0.12);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const baseF = material === 'wood' ? 170 + Math.random() * 80 : 120 + Math.random() * 60;
    osc.frequency.setValueAtTime(baseF * (0.9 + clamped * 0.4), now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);

    gain.gain.setValueAtTime(Math.max(0.002, vol), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playExplosion(power = 1.0, proximity = 1.0) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = Math.min(1, Math.max(0, proximity));
    if (prox <= 0.04) return;

    const now = this.ctx.currentTime;
    const dur = 0.55 + Math.min(0.6, power * 0.35);
    this._trackVoice(dur);

    // 1. Sub punch boom (attenuated by distance)
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125 + Math.random() * 25, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + dur * 0.75);
    subGain.gain.setValueAtTime(Math.min(0.9, 0.68 * power * prox), now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.8);
    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + dur * 0.82);

    // 2. Filtered roar noise (distant blasts sound more low-passed / muffled)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const startCutoff = (320 + 1100 * prox) + power * 450 * prox;
    filter.frequency.setValueAtTime(startCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(95, now + dur);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(Math.min(0.8, 0.58 * power * prox), now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + dur);
  }

  playShatter(material = 'glass', x, y) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.32);

    if (material === 'glass') {
      // Shimmering high-pass burst + glass tinkle tones
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2800, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(Math.max(0.002, 0.36 * prox), now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      noise.connect(hp);
      hp.connect(nGain);
      nGain.connect(out);
      noise.start(now);
      noise.stop(now + 0.23);

      for (let i = 0; i < 3; i++) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const t = now + i * 0.025;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2200 + Math.random() * 2400, t);
        g.gain.setValueAtTime(Math.max(0.002, 0.14 * prox), t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        osc.connect(g);
        g.connect(out);
        osc.start(t);
        osc.stop(t + 0.15);
      }
      return;
    }

    // Wood crack / splinter
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(750 + Math.random() * 300, now);
    bp.Q.value = 1.6;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(Math.max(0.002, 0.45 * prox), now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(out);
    noise.start(now);
    noise.stop(now + 0.17);
  }

  playBounce(x, y) {
    if (!this._canPlay()) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.24);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    gain.gain.setValueAtTime(Math.max(0.002, 0.35 * prox), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  playLaserTick(x, y) {
    if (!this._canPlay()) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLaserTime < 0.085) return;
    this.lastLaserTime = now;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.08);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(840 + Math.random() * 320, now);
    gain.gain.setValueAtTime(Math.max(0.002, 0.07 * prox), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  playThrusterTick(power = 1.0, x, y) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    if (now - this.lastThrusterTime < 0.065) return;
    this.lastThrusterTime = now;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.11);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340 + Math.random() * 140, now);
    bp.Q.value = 0.8;

    const gain = this.ctx.createGain();
    const vol = Math.max(0.002, Math.min(0.22, 0.12 * Math.max(0.4, power)) * prox);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(out);
    noise.start(now);
    noise.stop(now + 0.105);
  }

  playSpawn(x, y) {
    if (!this._canPlay()) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.1);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + 0.065);
    gain.gain.setValueAtTime(Math.max(0.002, 0.18 * prox), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playAttach(x, y) {
    if (!this._canPlay()) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.12);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.07);
    gain.gain.setValueAtTime(Math.max(0.002, 0.22 * prox), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  // Heavy forged-iron solidification sound: thermal quench hiss + metallic cast ingot thud/clank!
  playMetalSolidify(x, y) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSolidifyTime < 0.09) return;
    this.lastSolidifyTime = now;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.32);

    // 1. Hot metal quench hiss (cooling steam / crusting crackle)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2200 + Math.random() * 500, now);
    bp.frequency.exponentialRampToValueAtTime(620, now + 0.22);
    bp.Q.value = 1.1;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(Math.max(0.002, 0.17 * prox), now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(out);
    noise.start(now);
    noise.stop(now + 0.25);

    // 2. Heavy cast-iron metallic clank + low ingot thud (inharmonic partials)
    const base = 185 + Math.random() * 45;
    const partials = [
      [base, 'triangle', 0.18, 0.22],
      [base * 1.78, 'triangle', 0.11, 0.19],
      [base * 3.16, 'sine', 0.07, 0.15],
    ];
    for (const [freq, type, amp, dur] of partials) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + 0.015);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.015 + dur);
      g.gain.setValueAtTime(Math.max(0.002, amp * prox), now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.015 + dur);
      osc.connect(g);
      g.connect(out);
      osc.start(now + 0.015);
      osc.stop(now + 0.025 + dur);
    }

    const thud = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(112, now + 0.01);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    tGain.gain.setValueAtTime(Math.max(0.002, 0.24 * prox), now + 0.01);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    thud.connect(tGain);
    tGain.connect(out);
    thud.start(now + 0.01);
    thud.stop(now + 0.16);
  }

  // Crisp crystalline crackle when supercooled water freezes into solid ice
  playIceFreeze(x, y) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.18);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3600, now);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(Math.max(0.002, 0.16 * prox), now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(out);
    noise.start(now);
    noise.stop(now + 0.11);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1950 + Math.random() * 450, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.12);
    g.gain.setValueAtTime(Math.max(0.002, 0.11 * prox), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playFuseBeep(urgent = false, x, y) {
    if (!this._canPlay()) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.08);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(urgent ? 1320 : 880, now);
    gain.gain.setValueAtTime(Math.max(0.002, 0.1 * prox), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  playSnap(x, y) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.14);

    // Crisp whip-snap noise burst + quick pitch drop
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1850, now);
    bp.Q.value = 2.0;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(Math.max(0.002, 0.38 * prox), now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(out);
    noise.start(now);
    noise.stop(now + 0.1);

    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.08);
    oGain.gain.setValueAtTime(Math.max(0.002, 0.24 * prox), now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(oGain);
    oGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playSizzle(intensity = 0.6, x, y) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSizzleTime < 0.08) return;
    this.lastSizzleTime = now;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.16);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2600 + Math.random() * 1400, now);
    const gain = this.ctx.createGain();
    const vol = Math.max(0.002, Math.min(0.24, 0.08 + intensity * 0.14) * prox);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(out);
    noise.start(now);
    noise.stop(now + 0.15);
  }

  playFireTick(isCooler = false, x, y) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    if (now - this.lastFireTime < 0.075) return;
    this.lastFireTime = now;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.11);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isCooler ? 2200 + Math.random() * 700 : 380 + Math.random() * 260, now);
    bp.Q.value = isCooler ? 1.8 : 0.9;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.002, (isCooler ? 0.09 : 0.12) * prox), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    noise.connect(bp);
    bp.connect(gain);
    gain.connect(out);
    noise.start(now);
    noise.stop(now + 0.1);
  }

  playElectricZap(intensity = 0.7, x, y) {
    if (!this._canPlay() || !this.noiseBuffer) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    if (now - this.lastZapTime < 0.085) return;
    this.lastZapTime = now;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.11);

    // High-voltage crackle + brief 120Hz/sawtooth electric buzz
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3400 + Math.random() * 1800, now);
    hp.Q.value = 1.4;
    const nGain = this.ctx.createGain();
    const vol = Math.max(0.002, Math.min(0.24, 0.08 + intensity * 0.14) * prox);
    nGain.gain.setValueAtTime(vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(out);
    noise.start(now);
    noise.stop(now + 0.09);

    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115 + Math.random() * 65, now);
    oGain.gain.setValueAtTime(Math.max(0.002, vol * 0.45), now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(oGain);
    oGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playClick(x, y) {
    if (!this._canPlay()) return;
    const prox = this.getSpatialProximity(x, y);
    if (prox <= 0.04) return;
    const now = this.ctx.currentTime;
    const out = this._spatialOut(prox, now);
    this._trackVoice(0.05);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    gain.gain.setValueAtTime(Math.max(0.002, 0.1 * prox), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.045);
  }
}
