/**
 * L1 纯 Web Audio API 赛车动态引擎、三段漂移、道具音效与变速 BGM 合成器
 * 职责边界：零外部音频文件；首次用户手势惰性解锁；总线挂载 DynamicsCompressorNode 限幅防爆音。
 */
import { clamp } from './mathSpline.js';

const PALM_MELODY = [523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33];
const NEON_MELODY = [329.63, 392.0, 493.88, 587.33, 493.88, 440.0, 392.0, 329.63];
const STAR_MELODY = [659.25, 783.99, 880.0, 1046.5, 880.0, 1046.5, 1174.66, 1318.51];

/** 创建赛车声景引擎 */
export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineFilter = null;
  let engineGain = null;
  let driftNoise = null;
  let driftFilter = null;
  let driftGain = null;

  let muted = false;
  let volume = 0.72;
  let bgmAccum = 0;
  let bgmStep = 0;
  let unlocked = false;

  function applyGain() {
    if (!masterGain || !ctx) return;
    const target = muted ? 0.0001 : clamp(volume, 0, 1);
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
  }

  /** 在首次 pointerdown/keydown 时惰性初始化 AudioContext 与常驻引擎/胎噪节点 */
  function unlock() {
    if (unlocked && ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      ctx = new AudioCtor();
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.14;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0.0001 : volume;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      // 双谐波赛车引擎（锯齿主波 + 三角泛音 + 动态低通）
      engineOsc1 = ctx.createOscillator();
      engineOsc1.type = 'sawtooth';
      engineOsc1.frequency.value = 72;

      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'triangle';
      engineOsc2.frequency.value = 144;

      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 340;
      engineFilter.Q.value = 2.6;

      engineGain = ctx.createGain();
      engineGain.gain.value = 0.0001;

      engineOsc1.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(compressor);
      engineOsc1.start();
      engineOsc2.start();

      // 漂移轮胎带通高频噪声通道
      const bufSize = ctx.sampleRate;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      driftNoise = ctx.createBufferSource();
      driftNoise.buffer = noiseBuf;
      driftNoise.loop = true;

      driftFilter = ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.value = 1900;
      driftFilter.Q.value = 4.2;

      driftGain = ctx.createGain();
      driftGain.gain.value = 0.0001;

      driftNoise.connect(driftFilter);
      driftFilter.connect(driftGain);
      driftGain.connect(compressor);
      driftNoise.start();

      unlocked = true;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch {
      // 无音频硬件环境安全降级静音
    }
  }

  function playTone(freq, duration, type = 'triangle', gainPeak = 0.14, slideTo = null, delay = 0) {
    if (!ctx || !compressor || muted || ctx.state !== 'running') return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(compressor);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playNoiseBurst(duration, freq = 600, q = 1.2, gainPeak = 0.18) {
    if (!ctx || !compressor || muted || ctx.state !== 'running') return;
    const len = Math.max(256, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = freq;
    flt.Q.value = q;
    const g = ctx.createGain();
    const now = ctx.currentTime;
    g.gain.setValueAtTime(gainPeak, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(flt);
    flt.connect(g);
    g.connect(compressor);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  /** 每帧平滑调制引擎转速、闪电变尖嗓音、漂移胎噪与动态节拍 BGM */
  function updateEngineAndBgm(dt, state) {
    if (!ctx || !unlocked || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const {
      activeRace = false,
      speedRatio = 0,
      isAirborne = false,
      isDrifting = false,
      driftTier = 0,
      isBoosting = false,
      isShrunk = false,
      isStar = false,
      isFinalLap = false,
      isNight = false,
    } = state;

    // 引擎基频随车速、腾空、冲刺与闪电缩小(+700 cents ≈ 1.5x) 动态调制
    const pitchMult = isShrunk ? 1.5 : 1.0;
    const baseHz = (64 + speedRatio * 145 + (isAirborne ? 42 : 0) + (isBoosting ? 38 : 0)) * pitchMult;
    engineOsc1.frequency.setTargetAtTime(baseHz, now, 0.04);
    engineOsc2.frequency.setTargetAtTime(baseHz * 2.01, now, 0.04);
    engineFilter.frequency.setTargetAtTime((280 + speedRatio * 1200 + (isBoosting ? 500 : 0)) * pitchMult, now, 0.05);
    engineGain.gain.setTargetAtTime(activeRace ? 0.08 + speedRatio * 0.065 : 0.0001, now, 0.06);

    // 漂移轮胎摩擦高频啸叫
    const tireTarget = activeRace && isDrifting && !isAirborne ? 0.045 + driftTier * 0.014 : 0.0001;
    driftFilter.frequency.setTargetAtTime(1650 + driftTier * 340, now, 0.04);
    driftGain.gain.setTargetAtTime(tireTarget, now, 0.04);

    // 程序化动态电子/热带节拍 BGM（FINAL LAP +12% 提速，无敌星切高亢加速变奏）
    if (activeRace && !muted) {
      const baseBpm = isStar ? 168 : (isNight ? 132 : 126) * (isFinalLap ? 1.12 : 1.0);
      const stepDur = 60 / baseBpm / 2; // 八分音符步长
      bgmAccum += dt;
      if (bgmAccum >= stepDur) {
        bgmAccum -= stepDur;
        const notes = isStar ? STAR_MELODY : isNight ? NEON_MELODY : PALM_MELODY;
        const freq = notes[bgmStep % notes.length];
        playTone(freq, stepDur * 0.72, isStar ? 'square' : isNight ? 'sawtooth' : 'triangle', isStar ? 0.065 : 0.045);
        // 低音贝斯律动
        if (bgmStep % 2 === 0) {
          playTone(freq * 0.25, stepDur * 0.9, 'triangle', 0.065);
        }
        bgmStep = (bgmStep + 1) % 64;
      }
    }
  }

  /** 播放事件离散音效（倒计时、火箭起步、漂移三级提示、6 道具撞击与冲线欢呼） */
  function playSfx(name, arg = 0) {
    if (!ctx || !unlocked || muted) return;
    if (name === 'countdown') {
      playTone(arg >= 3 ? 880 : 440, arg >= 3 ? 0.36 : 0.16, 'square', 0.13);
    } else if (name === 'hop') {
      playTone(260, 0.09, 'triangle', 0.11, 520);
    } else if (name === 'drift_tier') {
      const f = arg === 3 ? 987.77 : arg === 2 ? 783.99 : 587.33;
      playTone(f, 0.13, 'triangle', 0.13);
      if (arg === 3) playTone(1318.5, 0.18, 'triangle', 0.11, null, 0.05);
    } else if (name === 'boost' || name === 'rocket_start') {
      playTone(210, 0.28, 'sawtooth', 0.14, 620);
      playNoiseBurst(0.24, 950, 1.4, 0.13);
    } else if (name === 'stall') {
      playTone(130, 0.32, 'sawtooth', 0.14, 52);
    } else if (name === 'box_pickup') {
      playTone(660, 0.09, 'triangle', 0.12);
      playTone(880, 0.11, 'triangle', 0.11, null, 0.05);
      playTone(1174, 0.14, 'triangle', 0.10, null, 0.10);
    } else if (name === 'item_ready') {
      playTone(1046.5, 0.15, 'triangle', 0.12);
    } else if (name === 'shell_launch') {
      playTone(540, 0.14, 'square', 0.12, 220);
    } else if (name === 'shell_hit') {
      playNoiseBurst(0.22, 420, 0.8, 0.22);
      playTone(280, 0.25, 'sawtooth', 0.16, 82);
    } else if (name === 'banana_hit') {
      playTone(680, 0.38, 'sine', 0.14, 150);
    } else if (name === 'lightning') {
      playNoiseBurst(0.55, 320, 0.6, 0.28);
      playTone(960, 0.45, 'sawtooth', 0.15, 95);
    } else if (name === 'star') {
      playTone(784, 0.1, 'square', 0.11);
      playTone(988, 0.1, 'square', 0.11, null, 0.07);
      playTone(1318, 0.18, 'square', 0.12, null, 0.14);
    } else if (name === 'lap_final') {
      playTone(587, 0.12, 'square', 0.12);
      playTone(740, 0.12, 'square', 0.12, null, 0.10);
      playTone(880, 0.25, 'square', 0.14, null, 0.20);
    } else if (name === 'finish') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        playTone(f, 0.28, 'triangle', 0.14, null, idx * 0.09);
      });
    }
  }

  function setAudioState({ muted: nextMuted, volume: nextVol }) {
    if (typeof nextMuted === 'boolean') muted = nextMuted;
    if (typeof nextVol === 'number' && Number.isFinite(nextVol)) volume = clamp(nextVol, 0, 1);
    applyGain();
  }

  function suspend() {
    if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function dispose() {
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    unlock,
    isMuted: () => muted,
    setAudioState,
    updateEngineAndBgm,
    playSfx,
    suspend,
    resume,
    dispose,
  };
}
