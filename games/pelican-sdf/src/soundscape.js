/**
 * L3 克制极客声景合成器（默认静音，首次交互惰性解锁 AudioContext + DynamicsCompressorNode 限幅）
 * 职责边界：提供视效/机位切换清脆微电子点击音，以及用户开启后的轻柔海风与随转速映射单车链条律动。
 */
import { clamp } from './kinematicsConfig.js';

export function createSoundscape() {
  let ctx = null;
  let masterGain = null;
  let breezeGain = null;
  let breezeFilter = null;
  let userEnabled = false;
  let hostMuted = false;
  let hostVolume = 0.7;
  let hostSuspended = false;
  let tickAccum = 0;
  let disposed = false;

  function ensureContext() {
    if (disposed || ctx) return Boolean(ctx);
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    ctx = new AudioCtx();

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.12;

    masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // 柔和低通滤波海风白噪（开启声音后作为极轻底噪）
    const sampleRate = ctx.sampleRate;
    const noiseBuf = ctx.createBuffer(1, sampleRate * 2, sampleRate);
    const data = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 1.8;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'lowpass';
    breezeFilter.frequency.value = 340;

    breezeGain = ctx.createGain();
    breezeGain.gain.value = 0;

    noiseSrc.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(masterGain);
    noiseSrc.start();

    applyGain();
    return true;
  }

  function isActive() {
    return userEnabled && !hostMuted && !hostSuspended && hostVolume > 0.001;
  }

  function applyGain() {
    if (!ctx || !masterGain) return;
    const target = isActive() ? clamp(hostVolume, 0, 1) * 0.42 : 0;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
  }

  function unlock() {
    if (disposed || hostSuspended) return;
    if (!ensureContext()) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  function setUserEnabled(enabled, unlockNow = true) {
    userEnabled = Boolean(enabled);
    if (userEnabled && unlockNow && !hostSuspended) unlock();
    applyGain();
  }

  function setHostAudio({ muted, volume }) {
    if (typeof muted === 'boolean') hostMuted = muted;
    if (typeof volume === 'number') hostVolume = clamp(volume, 0, 1);
    applyGain();
  }

  /** 清脆克制的微电子切换提示音（视效视图/基准机位切换时触发） */
  function playClick(pitchHz = 780) {
    if (!isActive()) return;
    if (!ensureContext()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitchHz, now);
    osc.frequency.exponentialRampToValueAtTime(pitchHz * 1.28, now + 0.038);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.12, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** 随转速平滑更新海风强度与极轻单车棘轮节拍 */
  function update(dt, speedMult, paused) {
    if (!ctx || !breezeGain || !breezeFilter) return;
    const effSpeed = paused ? 0 : clamp(speedMult, 0, 2.5);
    const windLevel = isActive() ? 0.05 + effSpeed * 0.045 : 0;
    breezeGain.gain.setTargetAtTime(windLevel, ctx.currentTime, 0.08);
    breezeFilter.frequency.setTargetAtTime(260 + effSpeed * 180, ctx.currentTime, 0.08);

    if (!isActive() || effSpeed < 0.02) {
      tickAccum = 0;
      return;
    }
    tickAccum += dt * effSpeed * 5.2;
    if (tickAccum >= 1.0) {
      tickAccum -= 1.0;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1450 + effSpeed * 160, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.016);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.035, now + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.022);
    }
  }

  function suspend() {
    hostSuspended = true;
    applyGain();
    if (ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }
  }

  function resume() {
    hostSuspended = false;
    applyGain();
    if (ctx && ctx.state === 'suspended' && isActive()) {
      ctx.resume().catch(() => {});
    }
  }

  function dispose() {
    disposed = true;
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    unlock,
    setUserEnabled,
    setHostAudio,
    playClick,
    update,
    suspend,
    resume,
    isUserEnabled: () => userEnabled,
    dispose,
  };
}
