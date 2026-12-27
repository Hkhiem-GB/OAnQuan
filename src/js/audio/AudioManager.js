/**
 * Hệ thống âm thanh tuổi thơ tổng hợp hoàn toàn bằng Web Audio API.
 * Không phát tự động trước khi người dùng tương tác với trang.
 */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.soundEnabled = true;
    this.bgmEnabled = false;
    this.volume = 0.7;
    this._bgmTimer = null;
    this._bgmStep = 0;
  }

  _ensureContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.soundEnabled ? this.volume : 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this._ensureContext();
  }

  setSoundEnabled(enabled) {
    this.soundEnabled = Boolean(enabled);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.soundEnabled ? this.volume : 0,
        this.ctx.currentTime,
        0.02
      );
    }
    if (!this.soundEnabled) {
      this._stopBgmLoop();
    } else if (this.bgmEnabled) {
      this._startBgmLoop();
    }
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, Number(value)));
    if (this.masterGain && this.ctx && this.soundEnabled) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setBgmEnabled(enabled) {
    this.bgmEnabled = Boolean(enabled);
    if (this.bgmEnabled && this.soundEnabled) {
      this._ensureContext();
      this._startBgmLoop();
    } else {
      this._stopBgmLoop();
    }
  }

  /**
   * Tạo tiếng sỏi gõ nhẹ lên mặt gỗ tự nhiên.
   */
  _playPebbleTap(delay = 0, baseFreq = 680, gainLevel = 0.22) {
    if (!this.soundEnabled) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const jitter = (Math.random() - 0.5) * 90;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq + jitter, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.055);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainLevel, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  _playTone(freq, delay = 0, duration = 0.18, type = 'sine', peak = 0.18) {
    if (!this.soundEnabled) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playClick() {
    this._playPebbleTap(0, 520, 0.14);
  }

  playPickup() {
    this._playPebbleTap(0, 740, 0.16);
    this._playPebbleTap(0.055, 860, 0.13);
    this._playPebbleTap(0.11, 700, 0.14);
  }

  playPickupStone(index = 0) {
    this._playPebbleTap(0, 710 + (index % 4) * 38, 0.12);
  }

  playSowStep(stepIndex = 0) {
    // Tiếng chạm nhẹ đúng lúc viên sỏi tiếp xúc mặt gỗ
    const scale = [590, 625, 665, 705, 645];
    this._playPebbleTap(0, scale[stepIndex % scale.length], 0.21);
  }

  playCaptureStone(index = 0) {
    this._playPebbleTap(0, 820 + (index % 4) * 45, 0.15);
  }

  playCapture() {
    this._playTone(523.25, 0, 0.15, 'triangle', 0.2);    // C5
    this._playTone(659.25, 0.08, 0.19, 'triangle', 0.2); // E5
  }

  playCaptureQuan() {
    // Chuỗi âm ngân ấm áp khi thu được Quân Quan
    this._playTone(523.25, 0, 0.24, 'triangle', 0.25);     // C5
    this._playTone(659.25, 0.08, 0.24, 'triangle', 0.25);  // E5
    this._playTone(783.99, 0.16, 0.28, 'triangle', 0.26);  // G5
    this._playTone(1046.5, 0.24, 0.42, 'sine', 0.24);      // C6
  }

  playResow() {
    for (let i = 0; i < 5; i++) {
      this._playPebbleTap(i * 0.065, 600 + i * 35, 0.14);
    }
  }

  playTurnChange() {
    this._playTone(440, 0, 0.12, 'sine', 0.1);
  }

  playVictory() {
    // Giai điệu ngũ cung rộn ràng tuổi thơ
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    notes.forEach((f, idx) => {
      this._playTone(f, idx * 0.09, 0.32, 'triangle', 0.2);
    });
  }

  playDefeat() {
    const notes = [440, 392, 329.63, 293.66];
    notes.forEach((f, idx) => {
      this._playTone(f, idx * 0.13, 0.34, 'sine', 0.16);
    });
  }

  _startBgmLoop() {
    if (this._bgmTimer) return;
    // Chuỗi nốt ngũ cung nhẹ nhàng gợi nhớ buổi chiều sân trường (C - D - E - G - A)
    const melody = [
      392.0, 440.0, 523.25, 0, 440.0, 392.0, 329.63, 0,
      293.66, 329.63, 392.0, 440.0, 329.63, 0, 293.66, 0
    ];

    this._bgmTimer = setInterval(() => {
      if (!this.bgmEnabled || !this.soundEnabled || !this.ctx || this.ctx.state !== 'running') {
        return;
      }
      const freq = melody[this._bgmStep % melody.length];
      this._bgmStep++;
      if (freq > 0) {
        this._playTone(freq, 0, 0.55, 'sine', 0.045);
      }
    }, 520);
  }

  _stopBgmLoop() {
    if (this._bgmTimer) {
      clearInterval(this._bgmTimer);
      this._bgmTimer = null;
    }
  }

  destroy() {
    this._stopBgmLoop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
