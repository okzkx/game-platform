/**
 * L3 Web Audio API 离线航天声场合成器（随海拔大气密度动态低通衰减至太空静谧）
 * 职责边界：首次交互惰性解锁 AudioContext，主链路挂 DynamicsCompressorNode 限幅防爆音；
 * 合成梅林主引擎低频轰鸣+次低音共振、水冷蒸汽、倒计时哔音、夹具爆破、Max-Q 呼啸、冷氮气 RCS 短喷与着陆和弦，
 * 时间轴任意跳段时以 20ms 平滑斜坡同步滤波器与增益零爆音。
 */
import { clamp, smoothstep } from './f9Constants.js';

export function createSpaceAudio() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let roarGain = null;
  let roarFilter = null;
  let subOsc = null;
  let subGain = null;
  let delugeGain = null;
  let delugeFilter = null;
  let aeroGain = null;
  let aeroFilter = null;
  let noiseBuffer = null;

  let muted = false;
  let hostVolume = 0.75;
  let paused = false;
  let lastBeepSec = -99;
  let lastRcsMask = 0;
  let prevSeparated = false;
  let prevLanded = false;
  let prevMissionTime = -10.0;

  function createNoiseBuffer(audioCtx) {
    const len = audioCtx.sampleRate * 2;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const ch = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      ch[i] = clamp((b0 + b1 + b2 + white * 0.14) * 0.72, -1, 1);
    }
    return buf;
  }

  function ensureUnlocked() {
    if (ctx) {
      if (ctx.state === 'suspended' && !paused) {
        ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 18;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0.0001 : hostVolume;
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    noiseBuffer = createNoiseBuffer(ctx);

    // 1. 梅林主引擎低频轰鸣噪声通道 + 随海拔低通滤波器
    const roarSrc = ctx.createBufferSource();
    roarSrc.buffer = noiseBuffer;
    roarSrc.loop = true;
    roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.value = 260;
    roarFilter.Q.value = 1.4;
    roarGain = ctx.createGain();
    roarGain.gain.value = 0.0001;
    roarSrc.connect(roarFilter);
    roarFilter.connect(roarGain);
    roarGain.connect(compressor);
    roarSrc.start();

    // 次低音引擎燃烧室共振
    subOsc = ctx.createOscillator();
    subOsc.type = 'sawtooth';
    subOsc.frequency.value = 46;
    const subLp = ctx.createBiquadFilter();
    subLp.type = 'lowpass';
    subLp.frequency.value = 110;
    subGain = ctx.createGain();
    subGain.gain.value = 0.0001;
    subOsc.connect(subLp);
    subLp.connect(subGain);
    subGain.connect(compressor);
    subOsc.start();

    // 2. 发射台水冷雨淋蒸汽噪声通道
    const delugeSrc = ctx.createBufferSource();
    delugeSrc.buffer = noiseBuffer;
    delugeSrc.loop = true;
    delugeFilter = ctx.createBiquadFilter();
    delugeFilter.type = 'bandpass';
    delugeFilter.frequency.value = 1150;
    delugeFilter.Q.value = 0.7;
    delugeGain = ctx.createGain();
    delugeGain.gain.value = 0.0001;
    delugeSrc.connect(delugeFilter);
    delugeFilter.connect(delugeGain);
    delugeGain.connect(compressor);
    delugeSrc.start();

    // 3. Max-Q 气动呼啸风噪通道
    const aeroSrc = ctx.createBufferSource();
    aeroSrc.buffer = noiseBuffer;
    aeroSrc.loop = true;
    aeroFilter = ctx.createBiquadFilter();
    aeroFilter.type = 'bandpass';
    aeroFilter.frequency.value = 540;
    aeroFilter.Q.value = 1.8;
    aeroGain = ctx.createGain();
    aeroGain.gain.value = 0.0001;
    aeroSrc.connect(aeroFilter);
    aeroFilter.connect(aeroGain);
    aeroGain.connect(compressor);
    aeroSrc.start();
  }

  function playTone(freq, duration, gainPeak, type = 'sine', delay = 0) {
    if (!ctx || muted || paused) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** 压紧夹具解锁 / 级间分离气动爆破音 */
  function playPyroBurst(strength = 0.35) {
    if (!ctx || muted || paused || !noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(920, now);
    filt.frequency.exponentialRampToValueAtTime(95, now + 0.28);
    const g = ctx.createGain();
    g.gain.setValueAtTime(strength, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    src.connect(filt);
    filt.connect(g);
    g.connect(compressor);
    src.start(now);
    src.stop(now + 0.35);
  }

  /** 高空冷氮气 RCS“嗤——嗤——”短喷气脉冲声 */
  function playRcsHiss() {
    if (!ctx || muted || paused || !noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2200, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    src.connect(hp);
    hp.connect(g);
    g.connect(compressor);
    src.start(now);
    src.stop(now + 0.16);
  }

  /** 着陆成功温暖欢呼三和弦 */
  function playLandingChord() {
    playTone(261.63, 1.15, 0.14, 'triangle', 0.0);
    playTone(329.63, 1.15, 0.13, 'triangle', 0.08);
    playTone(392.0, 1.35, 0.15, 'triangle', 0.16);
    playTone(523.25, 1.55, 0.16, 'sine', 0.25);
  }

  function applyContinuousMix(snap, camId, rampSec) {
    if (!ctx || !roarGain) return;
    const now = ctx.currentTime;
    const atmo = clamp(snap.atmoDensityRatio, 0, 1);
    const engineActive = clamp(snap.s1Throttle * (0.45 + 0.55 * (snap.s1ActiveEngines / 9)), 0, 1);
    // 随海拔大气密度平滑低通衰减：穿出大气层后转为高空深邃静谧（仅留极微结构传导低频）
    const atmoGain = 0.03 + 0.97 * Math.pow(atmo, 0.55);
    const camGain = camId === 2 ? 0.65 : camId === 3 ? 0.82 : 1.0;

    const targetRoar = paused ? 0.0001 : Math.max(0.0001, engineActive * atmoGain * camGain * 0.52);
    const targetCutoff = 110 + 1850 * Math.pow(atmo, 0.7) * (0.4 + 0.6 * engineActive);
    roarGain.gain.setTargetAtTime(targetRoar, now, rampSec);
    roarFilter.frequency.setTargetAtTime(targetCutoff, now, rampSec);

    const targetSub = paused ? 0.0001 : Math.max(0.0001, engineActive * (0.14 + 0.32 * atmo) * 0.34);
    subGain.gain.setTargetAtTime(targetSub, now, rampSec);
    subOsc.frequency.setTargetAtTime(42 + 24 * engineActive, now, rampSec);

    // 发射台水冷雨淋蒸汽声
    const targetDeluge = paused ? 0.0001 : Math.max(0.0001, snap.delugeMix * atmo * 0.24);
    delugeGain.gain.setTargetAtTime(targetDeluge, now, rampSec);

    // Max-Q 气动呼啸
    const aeroAmt = clamp(smoothstep(10, 26, snap.qDynamicKpa) * 0.65 + snap.vaporConeMix * 0.55, 0, 1);
    const targetAero = paused ? 0.0001 : Math.max(0.0001, aeroAmt * atmo * 0.28);
    aeroGain.gain.setTargetAtTime(targetAero, now, rampSec);
    aeroFilter.frequency.setTargetAtTime(420 + 520 * snap.mach, now, rampSec);
  }

  function update(snap, camId) {
    if (!ctx) {
      prevMissionTime = snap.missionTime;
      prevSeparated = snap.separated;
      prevLanded = snap.landed;
      lastRcsMask = snap.rcsMask;
      return;
    }

    applyContinuousMix(snap, camId, 0.045);

    if (!paused) {
      // T-10 到 T-1 倒计时电子哔音
      if (snap.missionTime < -0.05 && snap.missionTime >= -10.0) {
        const secInt = Math.ceil(snap.missionTime);
        if (secInt !== lastBeepSec && secInt <= -1 && secInt >= -10) {
          lastBeepSec = secInt;
          playTone(secInt === -1 ? 1046 : 784, 0.09, 0.12, 'sine');
        }
      }
      // T=0 夹具解锁爆破音
      if (prevMissionTime < 0 && snap.missionTime >= 0) {
        playPyroBurst(0.42);
      }
      // 级间推杆分离音
      if (!prevSeparated && snap.separated) {
        playPyroBurst(0.24);
      }
      // 冷氮气 RCS 脉冲上升沿触发短喷声
      if (snap.rcsMask !== 0 && lastRcsMask === 0) {
        playRcsHiss();
      }
      // 一级着陆成功欢呼和弦
      if (!prevLanded && snap.landed) {
        playLandingChord();
      }
    }

    prevMissionTime = snap.missionTime;
    prevSeparated = snap.separated;
    prevLanded = snap.landed;
    lastRcsMask = snap.rcsMask;
  }

  /** 时间轴跳段时以 20ms 平滑斜坡同步声场，不触发误报脉冲音、零爆音 */
  function syncOnSeek(snap, camId) {
    prevMissionTime = snap.missionTime;
    prevSeparated = snap.separated;
    prevLanded = snap.landed;
    lastRcsMask = snap.rcsMask;
    lastBeepSec = Math.ceil(snap.missionTime);
    if (ctx) {
      applyContinuousMix(snap, camId, 0.02);
    }
  }

  function setAudioOptions({ muted: nextMuted, volume: nextVolume }) {
    if (typeof nextMuted === 'boolean') muted = nextMuted;
    if (typeof nextVolume === 'number') hostVolume = clamp(nextVolume, 0, 1);
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(muted ? 0.0001 : hostVolume, ctx.currentTime, 0.025);
    }
  }

  function setPaused(nextPaused) {
    paused = Boolean(nextPaused);
    if (!ctx) return;
    if (paused) {
      ctx.suspend().catch(() => {});
    } else {
      ctx.resume().catch(() => {});
    }
  }

  function dispose() {
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    ensureUnlocked,
    update,
    syncOnSeek,
    setAudioOptions,
    setPaused,
    isMuted: () => muted,
    dispose,
  };
}
