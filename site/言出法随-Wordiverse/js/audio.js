/* ============================================================
 * 言出法随 · Wordiverse —— audio.js
 * 生成式氛围音乐：
 *   - 恒星 → 低音持续音（drone），音高由恒星光谱型决定
 *   - 行星 → 五声音阶拨音，聚焦行星时整体系转移到
 *     该行星的「轨道音」（五度圈）
 *   - 程序化脉冲响应混响，无任何音频素材
 * ============================================================ */
'use strict';

const STAR_ROOT = { M: 49.0, K: 55.0, G: 61.74, F: 65.41, A: 73.42, B: 82.41 };
const PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22];

class Ambience {
  constructor() {
    this.ready = false;
    this.on = false;
    this.root = 61.74;
    this.root0 = 61.74;      // 未选恒星时的默认根音，避免聚焦行星时出现 NaN
    this.targetRoot = 61.74;
    this.density = 1;
    this._timer = null;
    this._nextTime = 0;
  }

  init() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = this.ac = new AC();

    this.master = ac.createGain();
    this.master.gain.value = 0;
    this.master.connect(ac.destination);

    /* 程序化混响：立体声噪声 + 指数衰减 */
    const irLen = Math.floor(ac.sampleRate * 2.6);
    const ir = ac.createBuffer(2, irLen, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.6);
      }
    }
    this.verb = ac.createConvolver();
    this.verb.buffer = ir;
    this.wet = ac.createGain(); this.wet.gain.value = 0.42;
    this.verb.connect(this.wet); this.wet.connect(this.master);
    this.dry = ac.createGain(); this.dry.gain.value = 0.75;
    this.dry.connect(this.master);

    /* 低音持续音 */
    this.droneGain = ac.createGain();
    this.droneGain.gain.value = 0.05;
    this.droneFilter = ac.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 320;
    this.droneFilter.Q.value = 0.6;
    this.droneGain.connect(this.droneFilter);
    this.droneFilter.connect(this.dry);
    this.droneFilter.connect(this.verb);

    this.osc1 = ac.createOscillator(); this.osc1.type = 'sine';
    this.osc2 = ac.createOscillator(); this.osc2.type = 'triangle';
    const g2 = ac.createGain(); g2.gain.value = 0.35;
    this.osc1.frequency.value = this.root;
    this.osc2.frequency.value = this.root * 2.004;
    this.osc1.connect(this.droneGain);
    this.osc2.connect(g2); g2.connect(this.droneGain);
    this.osc1.start(); this.osc2.start();

    /* 缓慢的滤波呼吸 */
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.05;
    const lfoG = ac.createGain(); lfoG.gain.value = 140;
    lfo.connect(lfoG); lfoG.connect(this.droneFilter.frequency);
    lfo.start();

    this.ready = true;
  }

  toggle() {
    if (!this.ready) this.init();
    if (!this.ready) return false;
    const ac = this.ac;
    if (ac.state === 'suspended') ac.resume();
    this.on = !this.on;
    const t = ac.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(this.on ? 0.85 : 0, t + 1.6);
    if (this.on && !this._timer) {
      this._nextTime = ac.currentTime + 0.4;
      this._timer = setInterval(() => this._schedule(), 240);
    } else if (!this.on && this._timer) {
      clearInterval(this._timer); this._timer = null;
    }
    return this.on;
  }

  /* 聚焦行星：音高迁移到五度圈上的「轨道音」 */
  setFocusPlanet(idx) {
    if (!this.ready) return;
    const semis = ((idx * 7) % 12);
    const f = this.root0 * Math.pow(2, semis / 12);
    this._glideRoot(f);
  }
  setStar(cls) {
    this.root0 = STAR_ROOT[cls] || 61.74;
    this._glideRoot(this.root0);
  }
  _glideRoot(f) {
    if (!this.ready) return;
    this.targetRoot = f;
    const t = this.ac.currentTime;
    for (const [osc, mul] of [[this.osc1, 1], [this.osc2, 2.004]]) {
      osc.frequency.cancelScheduledValues(t);
      osc.frequency.setValueAtTime(osc.frequency.value, t);
      osc.frequency.exponentialRampToValueAtTime(f * mul, t + 3.2);
    }
  }
  setDensity(d) { this.density = d; }
  setDark(mode) { this._dark = mode; }

  /* 立即拨一声（聚焦行星的触键反馈） */
  pluckNow(freq) {
    if (!this.ready || !this.on) return;
    this._pluck(freq, this.ac.currentTime + 0.02, 1.5);
  }

  _schedule() {
    const ac = this.ac;
    const horizon = ac.currentTime + 0.55;
    while (this._nextTime < horizon) {
      const t = this._nextTime;
      const dens = this.density * (this._dark ? 0.45 : 1);
      if (Math.random() < 0.62 * dens) {
        const dark = this._dark;
        const deg = PENTA[Math.floor(Math.random() * PENTA.length)];
        const oct = dark ? (Math.random() < 0.7 ? 2 : 3) : (Math.random() < 0.5 ? 3 : 4);
        const f = this.targetRoot * Math.pow(2, deg / 12) * oct;
        this._pluck(f, t, dark ? 2.8 : 1.9);
        if (!dark && Math.random() < 0.18) {
          this._pluck(f * 2, t + 0.06, 2.6);   // 高八度微光
        }
      }
      this._nextTime += 0.42 + Math.random() * 1.5;
    }
  }

  _pluck(freq, t, dur) {
    const ac = this.ac;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.075, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const o1 = ac.createOscillator(); o1.type = 'sine'; o1.frequency.value = freq;
    const o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2.01;
    const g2 = ac.createGain(); g2.gain.value = 0.22;
    let node = g;
    if (ac.createStereoPanner) {
      const pan = ac.createStereoPanner();
      pan.pan.value = Math.random() * 1.4 - 0.7;
      g.connect(pan); node = pan;
    }
    o1.connect(g); o2.connect(g2); g2.connect(g);
    node.connect(this.dry); node.connect(this.verb);
    o1.start(t); o2.start(t);
    o1.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
  }
}
