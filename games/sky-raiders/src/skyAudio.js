/**
 * L3 Web Audio API 复古空战战场声景合成器（零外部音频文件）
 * 职责边界：油门俯冲变频螺旋桨轰鸣、金属机炮、红外锁敌滴滴与飞弹呼啸、桶滚破风、
 * 受击/擦碰金属撞击、来袭警报、Flak 闷雷、4 层爆炸与《利维坦号》深沉铜管汽笛；主链路挂限幅器防爆音。
 */
import { clamp } from './skyMath.js';

export function createSkyAudio() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let noiseBuffer = null;

  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineLfo = null;
  let engineFilter = null;
  let engineGain = null;

  let muted = false;
  let volume = 0.72;
  let paused = false;
  let unlocked = false;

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
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : volume;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      const len = Math.floor(ctx.sampleRate * 1.5);
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      engineOsc1 = ctx.createOscillator();
      engineOsc2 = ctx.createOscillator();
      engineOsc1.type = 'sawtooth';
      engineOsc2.type = 'triangle';
      engineOsc1.frequency.value = 54;
      engineOsc2.frequency.value = 108;

      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 210;
      engineFilter.Q.value = 1.6;

      engineGain = ctx.createGain();
      engineGain.gain.value = 0.0001;

      engineLfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      engineLfo.frequency.value = 16;
      lfoGain.gain.value = 0.018;
      engineLfo.connect(lfoGain);
      lfoGain.connect(engineGain.gain);

      engineOsc1.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(compressor);

      engineOsc1.start();
      engineOsc2.start();
      engineLfo.start();
      unlocked = ctx.state === 'running';
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function unlock() {
    if (!ensureContext()) return;
    if (ctx.state === 'suspended' && !paused) {
      ctx.resume().then(() => {
        if (paused && ctx) {
          ctx.suspend().catch(() => {});
          return;
        }
        unlocked = true;
      }).catch(() => {});
    } else if (ctx.state === 'running') {
      unlocked = true;
    }
  }

  function syncMasterGain() {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    const target = muted || paused ? 0 : clamp(volume, 0, 1);
    masterGain.gain.setTargetAtTime(target, now, 0.03);
  }

  function setMuted(flag) {
    muted = Boolean(flag);
    syncMasterGain();
  }

  function setVolume(vol) {
    volume = clamp(Number(vol) || 0, 0, 1);
    syncMasterGain();
  }

  function setPaused(flag) {
    paused = Boolean(flag);
    if (!ctx) return;
    syncMasterGain();
    if (paused && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    } else if (!paused && unlocked && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  function updateEngine(active, throttle01, boost01, pitchRad) {
    if (!ctx || !unlocked || !engineGain) return;
    const now = ctx.currentTime;
    if (!active || muted || paused) {
      engineGain.gain.setTargetAtTime(0.0001, now, 0.08);
      return;
    }
    const diveBonus = clamp(-pitchRad * 18, -6, 18);
    const baseFreq = 52 + throttle01 * 34 + boost01 * 24 + diveBonus;
    engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.06);
    engineOsc2.frequency.setTargetAtTime(baseFreq * 2.02, now, 0.06);
    engineLfo.frequency.setTargetAtTime(14 + throttle01 * 12 + boost01 * 10, now, 0.06);
    engineFilter.frequency.setTargetAtTime(190 + throttle01 * 180 + boost01 * 220, now, 0.06);
    engineGain.gain.setTargetAtTime(0.075 + throttle01 * 0.045 + boost01 * 0.04, now, 0.08);
  }

  function canPlay() {
    return Boolean(ctx && unlocked && !muted && !paused);
  }

  function playGunShot(heat = 0) {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(195 + heat * 65, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.055);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.065);

    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noiseBuffer;
    const nFilt = ctx.createBiquadFilter();
    nFilt.type = 'bandpass';
    nFilt.frequency.value = 1400;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.08, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    nSrc.connect(nFilt);
    nFilt.connect(nGain);
    nGain.connect(compressor);
    nSrc.start(now, Math.random() * 0.6, 0.05);
  }

  function playLockTick(locked = false) {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(locked ? 1320 : 880, now);
    g.gain.setValueAtTime(locked ? 0.09 : 0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /** 机体受击或擦碰礁石金属撞击闷响 */
  function playHitImpact() {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /** 红男爵追踪火箭来袭急促警报双音 */
  function playMissileWarning() {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t0 = now + i * 0.11;
      osc.type = 'square';
      osc.frequency.setValueAtTime(1040, t0);
      g.gain.setValueAtTime(0.08, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085);
      osc.connect(g);
      g.connect(compressor);
      osc.start(t0);
      osc.stop(t0 + 0.09);
    }
  }

  function playMissileLaunch() {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(650, now);
    filt.frequency.exponentialRampToValueAtTime(2200, now + 0.32);
    filt.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    nSrc.connect(filt);
    filt.connect(g);
    g.connect(compressor);
    nSrc.start(now, 0, 0.45);
  }

  function playBarrelRoll() {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(320, now);
    filt.frequency.exponentialRampToValueAtTime(1100, now + 0.25);
    filt.frequency.exponentialRampToValueAtTime(260, now + 0.52);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.16);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    nSrc.connect(filt);
    filt.connect(g);
    g.connect(compressor);
    nSrc.start(now, 0.1, 0.58);
  }

  function playFlakBoom() {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.28);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  function playExplosion(scale = 1.0) {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const dur = clamp(0.45 * Math.sqrt(scale), 0.35, 0.95);
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + dur);
    og.gain.setValueAtTime(clamp(0.28 * scale, 0.14, 0.38), now);
    og.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(og);
    og.connect(compressor);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noiseBuffer;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(1200, now);
    filt.frequency.exponentialRampToValueAtTime(180, now + dur);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(clamp(0.24 * scale, 0.12, 0.34), now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    nSrc.connect(filt);
    filt.connect(ng);
    ng.connect(compressor);
    nSrc.start(now, Math.random() * 0.4, dur + 0.04);
  }

  function playChime(isArch = false) {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const notes = isArch ? [523.25, 659.25, 783.99] : [587.33, 880.0];
    for (let i = 0; i < notes.length; i++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.055;
      osc.frequency.setValueAtTime(notes[i], t0);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      osc.connect(g);
      g.connect(compressor);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    }
  }

  function playBossHorn() {
    if (!canPlay()) return;
    const now = ctx.currentTime;
    const freqs = [65.41, 98.0, 130.81];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freqs[i] * (1 + (i - 1) * 0.004), now);
      osc.frequency.linearRampToValueAtTime(freqs[i] * 0.96, now + 1.85);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(340, now);
      filt.frequency.linearRampToValueAtTime(520, now + 0.5);
      filt.frequency.linearRampToValueAtTime(220, now + 1.9);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.25);
      g.gain.setValueAtTime(0.1, now + 1.35);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.05);
      osc.connect(filt);
      filt.connect(g);
      g.connect(compressor);
      osc.start(now);
      osc.stop(now + 2.1);
    }
  }

  function dispose() {
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    unlock,
    setMuted,
    setVolume,
    setPaused,
    isMuted: () => muted,
    updateEngine,
    playGunShot,
    playLockTick,
    playHitImpact,
    playMissileWarning,
    playMissileLaunch,
    playBarrelRoll,
    playFlakBoom,
    playExplosion,
    playChime,
    playBossHorn,
    dispose,
  };
}
