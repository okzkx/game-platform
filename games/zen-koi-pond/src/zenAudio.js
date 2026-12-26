/**
 * L3 Web Audio API 东方禅意治愈声景合成器（零外部音频文件）
 * 职责边界：惰性解锁 AudioContext 并挂载 DynamicsCompressorNode 限幅防爆音；合成竹泉细流、
 * 帧级对齐「鹿威し」竹筒敲石“笃——”、投食水滴、抢食拨水、拍水惊鱼、放水灯木韵、细雨夜庭雨声与五声音阶古筝泛音。
 */
import { clamp, expDamp } from './pondMath.js';

const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export function createZenAudio() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let springGain = null;
  let rainGain = null;
  let delayNode = null;
  let delayFeedback = null;
  let noiseBuf = null;

  let hostMuted = false;
  let hostVolume = 0.75;
  let localMuted = false;
  let unlocked = false;
  let suspendedByPause = false;
  let kotoCooldown = 4.5;

  function effectiveVolume() {
    if (hostMuted || localMuted) return 0;
    return clamp(hostVolume, 0, 1);
  }

  /** 生成可复用的 2 秒柔化粉红噪声缓冲（驱动竹泉细流、雨打水面与拨水水花） */
  function createNoiseBuffer(audioCtx) {
    const len = audioCtx.sampleRate * 2;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = clamp((b0 + b1 + b2 + white * 0.12) * 0.55, -1, 1);
    }
    return buf;
  }

  function applyMasterGain(rampSec = 0.08) {
    if (!ctx || !masterGain) return;
    const target = effectiveVolume();
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setTargetAtTime(target, now, Math.max(0.015, rampSec * 0.35));
  }

  /** 首次用户手势惰性初始化与解锁 AudioContext */
  function unlock() {
    if (unlocked) {
      if (ctx && ctx.state === 'suspended' && !suspendedByPause) {
        ctx.resume().catch(() => {});
      }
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
      compressor.release.value = 0.16;

      masterGain = ctx.createGain();
      masterGain.gain.value = effectiveVolume();

      // 极克制空灵空间短混响（给竹筒敲石与水琴泛音增添京都庭院空气感）
      delayNode = ctx.createDelay(0.6);
      delayNode.delayTime.value = 0.21;
      delayFeedback = ctx.createGain();
      delayFeedback.gain.value = 0.28;
      const wetFilter = ctx.createBiquadFilter();
      wetFilter.type = 'lowpass';
      wetFilter.frequency.value = 2400;

      delayNode.connect(wetFilter);
      wetFilter.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      wetFilter.connect(compressor);

      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      noiseBuf = createNoiseBuffer(ctx);

      // 1. 持续竹泉涓涓流水声（带通滤波 + 柔和微幅呼吸）
      const springSrc = ctx.createBufferSource();
      springSrc.buffer = noiseBuf;
      springSrc.loop = true;
      const springBand = ctx.createBiquadFilter();
      springBand.type = 'bandpass';
      springBand.frequency.value = 1050;
      springBand.Q.value = 1.6;
      springGain = ctx.createGain();
      springGain.gain.value = 0.065;
      springSrc.connect(springBand);
      springBand.connect(springGain);
      springGain.connect(compressor);
      springSrc.start();

      // 2. 细雨夜庭沙沙雨打水面声（按 curWeather.rainAmount 柔和淡入淡出）
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 2250;
      rainFilter.Q.value = 0.65;
      rainGain = ctx.createGain();
      rainGain.gain.value = 0.0001;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(compressor);
      rainSrc.start();

      unlocked = true;
      if (suspendedByPause && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    } catch {
      // 忽略受限宿主音频初始化失败
    }
  }

  function isReady() {
    return unlocked && ctx && ctx.state === 'running' && effectiveVolume() > 0.001;
  }

  /**
   * 帧级精确「鹿威し」竹筒敲石共鸣“笃——”（按子帧偏移 offsetSec 调度至 AudioContext 时钟）
   */
  function playBambooKnock(offsetSec = 0) {
    if (!isReady()) return;
    const t0 = ctx.currentTime + clamp(offsetSec, 0, 0.05);

    // 主空心竹管基频共振（~385Hz 迅速收尾，温润木质空腔感）
    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(418, t0);
    osc1.frequency.exponentialRampToValueAtTime(368, t0 + 0.055);
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(0.32, t0 + 0.003);
    g1.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.24);
    osc1.connect(g1);
    g1.connect(compressor);
    g1.connect(delayNode);
    osc1.start(t0);
    osc1.stop(t0 + 0.26);

    // 二次中空泛音（~890Hz）
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(896, t0);
    osc2.frequency.exponentialRampToValueAtTime(820, t0 + 0.04);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.linearRampToValueAtTime(0.14, t0 + 0.002);
    g2.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.12);
    osc2.connect(g2);
    g2.connect(compressor);
    g2.connect(delayNode);
    osc2.start(t0);
    osc2.stop(t0 + 0.14);

    // 短促青石撞击脆响瞬态
    const clickSrc = ctx.createBufferSource();
    clickSrc.buffer = noiseBuf;
    const clickBp = ctx.createBiquadFilter();
    clickBp.type = 'bandpass';
    clickBp.frequency.value = 1850;
    clickBp.Q.value = 3.2;
    const gClick = ctx.createGain();
    gClick.gain.setValueAtTime(0.22, t0);
    gClick.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.028);
    clickSrc.connect(clickBp);
    clickBp.connect(gClick);
    gClick.connect(compressor);
    clickSrc.start(t0, Math.random() * 0.8, 0.04);
  }

  /** 投食入水清脆水滴声（频率上挑气泡共鸣） */
  function playWaterDrop() {
    if (!isReady()) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const base = 540 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, t0);
    osc.frequency.exponentialRampToValueAtTime(base * 1.95, t0 + 0.068);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.14, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.085);
    osc.connect(g);
    g.connect(compressor);
    g.connect(delayNode);
    osc.start(t0);
    osc.stop(t0 + 0.095);
  }

  /** 锦鲤抢食水面轻盈拨水声 */
  function playKoiGulp() {
    if (!isReady()) return;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(780, t0);
    bp.frequency.exponentialRampToValueAtTime(1420, t0 + 0.09);
    bp.Q.value = 2.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.14);
    src.connect(bp);
    bp.connect(g);
    g.connect(compressor);
    src.start(t0, Math.random() * 0.9, 0.16);
  }

  /** 拍水受惊与竹筒倾水大水花声 */
  function playWaterSlap(scale = 1.0) {
    if (!isReady()) return;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(980, t0);
    bp.frequency.exponentialRampToValueAtTime(420, t0 + 0.24);
    bp.Q.value = 1.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.24 * clamp(scale, 0.4, 1.3), t0 + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.28);
    src.connect(bp);
    bp.connect(g);
    g.connect(compressor);
    src.start(t0, Math.random() * 0.7, 0.3);
  }

  /** 释放漂浮和纸水灯：温润木韵 + 五声音阶轻弦 */
  function playLanternPlace() {
    if (!isReady()) return;
    const t0 = ctx.currentTime;
    const freq = PENTATONIC_HZ[Math.floor(Math.random() * PENTATONIC_HZ.length)] * 0.5;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.11, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.65);
    osc.connect(g);
    g.connect(compressor);
    g.connect(delayNode);
    osc.start(t0);
    osc.stop(t0 + 0.68);
  }

  /** 偶发五声音阶古筝/水琴空灵泛音点缀 */
  function playPentatonicChime() {
    if (!isReady()) return;
    const t0 = ctx.currentTime;
    const freq = PENTATONIC_HZ[Math.floor(Math.random() * PENTATONIC_HZ.length)];
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.055, t0 + 0.016);
    g.gain.exponentialRampToValueAtTime(0.0004, t0 + 1.45);
    osc.connect(g);
    g.connect(compressor);
    g.connect(delayNode);
    osc.start(t0);
    osc.stop(t0 + 1.5);
  }

  /** 随 4 重天气实时平滑调节细雨白噪、竹泉强弱与偶发古筝泛音 */
  function updateAmbient(dt, curWeather) {
    if (!unlocked || !ctx || !rainGain || !springGain) return;
    const k = expDamp(2.4, dt);
    const tgtRain = 0.0001 + curWeather.rainAmount * 0.16;
    const tgtSpring = 0.055 + (1.0 - curWeather.rainAmount * 0.35) * 0.025;
    rainGain.gain.value += (tgtRain - rainGain.gain.value) * k;
    springGain.gain.value += (tgtSpring - springGain.gain.value) * k;

    if (isReady()) {
      kotoCooldown -= dt;
      if (kotoCooldown <= 0) {
        playPentatonicChime();
        kotoCooldown = 6.5 + Math.random() * 6.0;
      }
    }
  }

  function setAudioState({ muted, volume, local }) {
    if (typeof local === 'boolean') {
      localMuted = local;
    } else {
      if (typeof muted === 'boolean') hostMuted = muted;
      if (typeof volume === 'number') hostVolume = clamp(volume, 0, 1);
    }
    applyMasterGain(0.08);
  }

  function suspend() {
    suspendedByPause = true;
    if (ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }
  }

  function resume() {
    suspendedByPause = false;
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  function dispose() {
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
    unlocked = false;
  }

  return {
    unlock,
    isMuted: () => hostMuted || localMuted,
    isLocalMuted: () => localMuted,
    setAudioState,
    suspend,
    resume,
    updateAmbient,
    playBambooKnock,
    playWaterDrop,
    playKoiGulp,
    playWaterSlap,
    playLanternPlace,
    dispose,
  };
}
