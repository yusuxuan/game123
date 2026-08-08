/* ------------------------------------------------------------------ */
/*  程序化音效引擎（WebAudio 合成，无需任何外部音频文件）              */
/* ------------------------------------------------------------------ */
export class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  enabled = true;

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    // 预制白噪声缓冲
    const len = this.ctx.sampleRate * 1.0;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  resume() {
    if (this.ctx?.state === "suspended") this.ctx.resume();
  }

  private noise(dur: number, vol: number, filterFreq: number, filterType: BiquadFilterType = "lowpass", q = 1) {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.value = filterFreq;
    filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = "sine", slideTo?: number) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur);
  }

  /** 开枪：由武器类型决定音色 —— 步枪脆、狙沉重、霰弹爆、手枪锐 */
  shoot(weaponId: string) {
    if (!this.enabled) return;
    this.resume();
    switch (weaponId) {
      case "sniper":
        this.tone(140, 0.32, 0.9, "sawtooth", 45);
        this.noise(0.3, 0.85, 2600, "lowpass", 1);
        this.noise(0.12, 0.5, 6000, "highpass");
        this.tone(60, 0.4, 0.7, "sine", 30); // 巨大低频冲击
        break;
      case "shotgun":
        this.tone(90, 0.28, 0.85, "square", 40);
        this.noise(0.26, 0.9, 1800, "lowpass", 0.7);
        this.noise(0.16, 0.6, 4500, "bandpass", 1.2);
        this.tone(55, 0.35, 0.6, "sine", 28);
        break;
      case "pistol":
        this.tone(320, 0.12, 0.7, "square", 90);
        this.noise(0.14, 0.7, 3800, "lowpass");
        this.noise(0.06, 0.4, 7000, "highpass");
        break;
      case "smg":
        this.tone(280, 0.07, 0.5, "sawtooth", 110);
        this.noise(0.08, 0.55, 3400, "lowpass");
        this.noise(0.04, 0.3, 6500, "highpass");
        break;
      default: // ar
        this.tone(220, 0.1, 0.6, "sawtooth", 80);
        this.noise(0.11, 0.65, 3200, "lowpass", 0.9);
        this.noise(0.05, 0.4, 6800, "highpass");
        this.tone(80, 0.14, 0.4, "sine", 40);
    }
  }

  /** 空仓击发（干打）*/
  dryFire() {
    if (!this.enabled) return;
    this.resume();
    this.noise(0.04, 0.35, 5000, "highpass");
    this.tone(1800, 0.03, 0.2, "square");
  }

  /** 换弹相关的机械声 */
  magOut() {
    if (!this.enabled) return;
    this.resume();
    this.tone(400, 0.08, 0.3, "square", 200);
    this.noise(0.06, 0.25, 2000, "bandpass", 3);
  }
  magIn() {
    if (!this.enabled) return;
    this.resume();
    this.tone(180, 0.06, 0.35, "square", 320);
    this.noise(0.05, 0.3, 1500, "lowpass");
  }
  boltRack() {
    if (!this.enabled) return;
    this.resume();
    this.noise(0.05, 0.4, 3000, "bandpass", 4);
    this.tone(600, 0.05, 0.25, "square", 300);
    setTimeout(() => this.tone(900, 0.04, 0.2, "square", 500), 60);
  }

  /** 检视 —— 轻微金属摩挲 */
  inspect() {
    if (!this.enabled) return;
    this.resume();
    this.noise(0.12, 0.15, 2500, "bandpass", 2);
  }

  /** 脚步 */
  footstep(sprint: boolean) {
    if (!this.enabled) return;
    this.noise(sprint ? 0.09 : 0.07, sprint ? 0.28 : 0.18, sprint ? 900 : 700, "lowpass", 1.5);
  }

  /** 跳跃与落地 */
  jump() {
    if (!this.enabled) return;
    this.resume();
    this.noise(0.08, 0.2, 1200, "lowpass");
    this.tone(300, 0.1, 0.15, "sine", 500);
  }
  land() {
    if (!this.enabled) return;
    this.noise(0.12, 0.4, 500, "lowpass", 1);
    this.tone(120, 0.14, 0.3, "sine", 60);
  }

  /** 滑铲 —— 摩擦长音 */
  slide() {
    if (!this.enabled) return;
    this.resume();
    this.noise(0.7, 0.4, 1400, "bandpass", 1.5);
  }

  /** 击中靶标 —— 清脆命中反馈 */
  hitmarker(bull = false) {
    if (!this.enabled) return;
    this.tone(bull ? 1400 : 1000, 0.06, 0.3, "square", bull ? 1800 : 1200);
  }

  /** 切枪 */
  switchWeapon() {
    if (!this.enabled) return;
    this.resume();
    this.noise(0.1, 0.25, 2200, "bandpass", 2);
    this.tone(500, 0.08, 0.2, "square", 800);
  }

  /** 轮盘唤起 */
  wheelOpen() {
    if (!this.enabled) return;
    this.resume();
    this.tone(600, 0.12, 0.18, "sine", 1000);
  }
}

export const audio = new AudioEngine();
