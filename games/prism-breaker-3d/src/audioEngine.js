/**
 * 《星际棱镜弹球 V2》L1 离线 Web Audio 晶体折射声景与限幅引擎（零外部音频）：
 * - 五声音阶玻璃木琴连击链（三角波 + 高频泛音金属共鸣）
 * - 12 类差异化机关/猛击/超新星/激光/胶囊/Boss 解体合成 SFX + 克制电子星际底拍
 * - 主总线 DynamicsCompressorNode 硬限幅 + 28ms 同标签并发节流防 9 球连撞炸音
 */

const PENTATONIC_HZ = [
  523.25, 587.33, 659.25, 783.99, 880.00,
  1046.50, 1174.66, 1318.51, 1567.98, 1760.00,
];

export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let muted = false;
  let volume = 0.72;
  let paused = false;
  let beatTimer = 0;
  let beatStep = 0;

  const lastTagTime = new Map();

  function ensureContext() {
    if (ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      ctx = new AudioCtx();
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.14;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : volume;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function unlock() {
    if (!ensureContext()) return;
    if (ctx && ctx.state === 'suspended' && !paused) {
      ctx.resume().catch(() => {});
    }
  }

  function applyGain() {
    if (!masterGain || !ctx) return;
    const target = muted ? 0 : Math.max(0, Math.min(1, volume));
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.015);
  }

  function setMuted(v) {
    muted = Boolean(v);
    applyGain();
  }

  function setVolume(v) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      volume = Math.max(0, Math.min(1, v));
      applyGain();
    }
  }

  function setPaused(p) {
    paused = Boolean(p);
    if (!ctx) return;
    if (paused && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    } else if (!paused && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  /** 28ms 同标签并发节流，防 9 球同帧多撞爆音 */
  function canTrigger(tag, minGapMs = 28) {
    if (muted || paused || !ctx || ctx.state !== 'running') return false;
    const now = performance.now();
    const prev = lastTagTime.get(tag) || 0;
    if (now - prev < minGapMs) return false;
    lastTagTime.set(tag, now);
    return true;
  }

  function playTone({ type = 'triangle', freq = 440, endFreq = null, gain = 0.18, dur = 0.14, delay = 0 }) {
    if (!ctx || !compressor) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freq), t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(compressor);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** 五声音阶玻璃木琴连击折射音 */
  function playBrickBreak(combo, kind) {
    if (!canTrigger(`brick_${kind}`, 26)) return;
    const idx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, combo - 1));
    const base = PENTATONIC_HZ[idx];
    playTone({ type: 'triangle', freq: base, gain: 0.16, dur: 0.16 });
    // 高频晶体泛音共鸣
    playTone({ type: 'sine', freq: base * 2.0, gain: combo >= 5 ? 0.09 : 0.055, dur: 0.11, delay: 0.006 });
    if (kind === 1) {
      // 钛银加固砖清亮金属尾鸣
      playTone({ type: 'square', freq: base * 1.5, gain: 0.045, dur: 0.09 });
    }
  }

  function playBrickCrack() {
    if (!canTrigger('crack', 32)) return;
    playTone({ type: 'square', freq: 920, endFreq: 680, gain: 0.08, dur: 0.07 });
    playTone({ type: 'sine', freq: 1840, gain: 0.06, dur: 0.09 });
  }

  function playPrismSplit() {
    if (!canTrigger('split', 45)) return;
    playTone({ type: 'sine', freq: 1174.66, endFreq: 1760, gain: 0.14, dur: 0.18 });
    playTone({ type: 'triangle', freq: 1567.98, endFreq: 2093, gain: 0.08, dur: 0.22, delay: 0.03 });
  }

  function playSupernova() {
    if (!canTrigger('supernova', 70)) return;
    playTone({ type: 'sawtooth', freq: 145, endFreq: 48, gain: 0.24, dur: 0.36 });
    playTone({ type: 'triangle', freq: 523.25, endFreq: 1046.5, gain: 0.12, dur: 0.28, delay: 0.02 });
    playTone({ type: 'sine', freq: 783.99, endFreq: 1567.98, gain: 0.10, dur: 0.30, delay: 0.05 });
  }

  function playWallHit() {
    if (!canTrigger('wall', 35)) return;
    playTone({ type: 'sine', freq: 390, endFreq: 310, gain: 0.08, dur: 0.06 });
  }

  function playPaddleHit() {
    if (!canTrigger('paddle', 35)) return;
    playTone({ type: 'triangle', freq: 280, endFreq: 420, gain: 0.15, dur: 0.09 });
  }

  function playBumperHit() {
    if (!canTrigger('bumper', 32)) return;
    playTone({ type: 'sine', freq: 440, endFreq: 880, gain: 0.16, dur: 0.11 });
    playTone({ type: 'triangle', freq: 660, endFreq: 990, gain: 0.08, dur: 0.09 });
  }

  function playPulseSwing() {
    if (!canTrigger('pulseSwing', 60)) return;
    playTone({ type: 'triangle', freq: 190, endFreq: 320, gain: 0.14, dur: 0.11 });
  }

  function playPulseIgnite() {
    if (!canTrigger('pulseIgnite', 80)) return;
    playTone({ type: 'sawtooth', freq: 165, endFreq: 68, gain: 0.26, dur: 0.26 });
    playTone({ type: 'triangle', freq: 587.33, endFreq: 1318.5, gain: 0.16, dur: 0.24 });
    playTone({ type: 'sine', freq: 1174.66, endFreq: 1760, gain: 0.10, dur: 0.22, delay: 0.03 });
  }

  function playLaser() {
    if (!canTrigger('laser', 50)) return;
    playTone({ type: 'sawtooth', freq: 1240, endFreq: 420, gain: 0.075, dur: 0.08 });
  }

  function playCapsule() {
    if (!canTrigger('capsule', 50)) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i += 1) {
      playTone({ type: 'triangle', freq: notes[i], gain: 0.11, dur: 0.13, delay: i * 0.045 });
    }
  }

  function playBossHit(isBladeBreak = false) {
    if (!canTrigger('bossHit', 40)) return;
    playTone({ type: 'sawtooth', freq: isBladeBreak ? 240 : 180, endFreq: 95, gain: isBladeBreak ? 0.22 : 0.14, dur: isBladeBreak ? 0.24 : 0.12 });
    if (isBladeBreak) {
      playTone({ type: 'sine', freq: 1046.5, endFreq: 523.25, gain: 0.14, dur: 0.26 });
    }
  }

  function playBossDefeat() {
    if (!canTrigger('bossDefeat', 120)) return;
    playTone({ type: 'sawtooth', freq: 160, endFreq: 42, gain: 0.28, dur: 0.62 });
    const chimes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    for (let i = 0; i < chimes.length; i += 1) {
      playTone({ type: 'sine', freq: chimes[i], gain: 0.11, dur: 0.34, delay: i * 0.075 });
    }
  }

  function playLifeLost() {
    if (!canTrigger('lifeLost', 100)) return;
    playTone({ type: 'sawtooth', freq: 210, endFreq: 72, gain: 0.22, dur: 0.34 });
  }

  function playWaveClear() {
    if (!canTrigger('waveClear', 120)) return;
    const arp = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    for (let i = 0; i < arp.length; i += 1) {
      playTone({ type: 'triangle', freq: arp[i], gain: 0.12, dur: 0.22, delay: i * 0.065 });
    }
  }

  /** 克制极低音量的电子星际脉冲底拍（Boss 波切换紧张低音律动） */
  function updatePulseBeat(dt, playing, isBossWave) {
    if (!playing || muted || paused || !ctx || ctx.state !== 'running') return;
    const stepInterval = isBossWave ? 0.23 : 0.26;
    beatTimer += dt;
    if (beatTimer < stepInterval) return;
    beatTimer -= stepInterval;

    const bassPattern = isBossWave
      ? [110, 110, 130.81, 98, 110, 146.83, 130.81, 98]
      : [130.81, 0, 164.81, 0, 196.0, 0, 164.81, 146.83];
    const hz = bassPattern[beatStep % bassPattern.length];
    beatStep += 1;
    if (hz > 0) {
      playTone({
        type: isBossWave ? 'sawtooth' : 'sine',
        freq: hz,
        endFreq: hz * 0.96,
        gain: isBossWave ? 0.036 : 0.026,
        dur: 0.14,
      });
    }
  }

  function dispose() {
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
      masterGain = null;
      compressor = null;
    }
  }

  return {
    unlock,
    setMuted,
    setVolume,
    setPaused,
    isMuted: () => muted,
    playBrickBreak,
    playBrickCrack,
    playPrismSplit,
    playSupernova,
    playWallHit,
    playPaddleHit,
    playBumperHit,
    playPulseSwing,
    playPulseIgnite,
    playLaser,
    playCapsule,
    playBossHit,
    playBossDefeat,
    playLifeLost,
    playWaveClear,
    updatePulseBeat,
    dispose,
  };
}
