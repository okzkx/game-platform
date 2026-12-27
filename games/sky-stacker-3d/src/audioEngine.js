/**
 * 全离线五声音阶马林巴、日本筝/卡林巴递增和声与海拔呼吸微风音频引擎（含限幅防破音）。
 */

// 宫商角徵羽五声音阶频率表（C4 -> E6，跨两个多八度平滑盘旋）
const PENTATONIC_HZ = [
  261.63, 293.66, 329.63, 392.00, 440.00,
  523.25, 587.33, 659.25, 783.99, 880.00,
  1046.50, 1174.66, 1318.51,
];

/** 创建 Web Audio 治愈声景合成引擎（首次交互惰性解锁，主链路挂载压缩限幅器） */
export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let breezeGain = null;
  let breezeFilter = null;
  let breezeSrc = null;
  let feverGain = null;
  let feverOscA = null;
  let feverOscB = null;
  let muted = false;
  let volume = 0.78;
  let paused = false;
  let lastBreezeGain = -1;
  let lastBreezeFreq = -1;
  let lastFeverGain = -1;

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
      compressor.release.value = 0.14;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : volume;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      // 连续海拔微风底噪（极轻音量 <= 0.024，随海拔滤亮）
      const bufLen = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufLen; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.015) * 0.45;
      }
      breezeSrc = ctx.createBufferSource();
      breezeSrc.buffer = noiseBuf;
      breezeSrc.loop = true;

      breezeFilter = ctx.createBiquadFilter();
      breezeFilter.type = 'bandpass';
      breezeFilter.frequency.value = 420;
      breezeFilter.Q.value = 1.6;

      breezeGain = ctx.createGain();
      breezeGain.gain.value = 0.0;
      breezeSrc.connect(breezeFilter);
      breezeFilter.connect(breezeGain);
      breezeGain.connect(compressor);
      breezeSrc.start();

      // 8 连黄金共鸣空灵和弦垫音（随 feverFactor 平滑起伏，常规态归 0）
      feverGain = ctx.createGain();
      feverGain.gain.value = 0.0;
      feverOscA = ctx.createOscillator();
      feverOscB = ctx.createOscillator();
      feverOscA.type = 'sine';
      feverOscB.type = 'triangle';
      feverOscA.frequency.value = 523.25;
      feverOscB.frequency.value = 783.99;

      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 1400;

      feverOscA.connect(padFilter);
      feverOscB.connect(padFilter);
      padFilter.connect(feverGain);
      feverGain.connect(compressor);
      feverOscA.start();
      feverOscB.start();
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function unlock() {
    if (!ensureContext()) return;
    if (ctx.state === 'suspended' && !paused) {
      ctx.resume().catch(() => {});
    }
  }

  function playTone(freq, { type = 'sine', startOffset = 0, duration = 0.28, gainPeak = 0.16, filterHz = 2800 } = {}) {
    if (!ctx || muted || paused) return;
    const t0 = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(filterHz, t0);
    filt.frequency.exponentialRampToValueAtTime(Math.max(320, filterHz * 0.32), t0 + duration);

    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(filt);
    filt.connect(g);
    g.connect(compressor);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function playNormalDrop(layerIdx = 0) {
    unlock();
    const base = PENTATONIC_HZ[layerIdx % 5];
    // 温润马林巴木琴基频 + 木腔 4× 短敲泛音
    playTone(base, { type: 'sine', duration: 0.22, gainPeak: 0.18, filterHz: 1800 });
    playTone(base * 4.0, { type: 'triangle', duration: 0.055, gainPeak: 0.045, filterHz: 3200 });
  }

  function playGreatDrop(harmonyHeat = 0) {
    unlock();
    const base = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, 2 + (harmonyHeat % 8))];
    playTone(base, { type: 'sine', duration: 0.28, gainPeak: 0.19, filterHz: 2400 });
    playTone(base * 1.5, { type: 'triangle', startOffset: 0.015, duration: 0.20, gainPeak: 0.075, filterHz: 2800 });
  }

  function playPerfectDrop(harmonyHeat = 1, streak = 1) {
    unlock();
    const idx = Math.min(PENTATONIC_HZ.length - 1, (Math.max(1, harmonyHeat) - 1) % PENTATONIC_HZ.length);
    const freq = PENTATONIC_HZ[idx];
    // 日本筝 / 卡林巴拨弦主音 + 八度清澈泛音
    playTone(freq, { type: 'triangle', duration: 0.46, gainPeak: 0.20, filterHz: 3400 });
    playTone(freq * 2.0, { type: 'sine', startOffset: 0.012, duration: 0.34, gainPeak: 0.085, filterHz: 4200 });
    if (streak >= 4) {
      // 高连击追加微弱空灵风铃闪烁
      playTone(freq * 3.0, { type: 'sine', startOffset: 0.032, duration: 0.26, gainPeak: 0.038, filterHz: 5200 });
    }
  }

  function playMilestoneChime(lit = true) {
    unlock();
    const chord = lit ? [523.25, 659.25, 783.99] : [392.00, 440.00];
    for (let i = 0; i < chord.length; i += 1) {
      playTone(chord[i], {
        type: 'sine',
        startOffset: 0.04 + i * 0.055,
        duration: 0.65,
        gainPeak: 0.11,
        filterHz: 3600,
      });
    }
  }

  function playWidenArpeggio() {
    unlock();
    const notes = [523.25, 659.25, 783.99, 1046.50];
    for (let i = 0; i < notes.length; i += 1) {
      playTone(notes[i], {
        type: 'triangle',
        startOffset: i * 0.048,
        duration: 0.42,
        gainPeak: 0.10,
        filterHz: 3800,
      });
    }
  }

  function playDebrisDrop(massRatio = 0.25) {
    unlock();
    const f = 185 - Math.min(1, Math.max(0, massRatio)) * 75;
    playTone(f, { type: 'sine', startOffset: 0.04, duration: 0.16, gainPeak: 0.09, filterHz: 680 });
  }

  function playGameOverChord() {
    unlock();
    const notes = [440.00, 392.00, 329.63, 261.63];
    for (let i = 0; i < notes.length; i += 1) {
      playTone(notes[i], {
        type: 'triangle',
        startOffset: i * 0.09,
        duration: 0.55,
        gainPeak: 0.11,
        filterHz: 1800,
      });
    }
  }

  /** 按当前海拔与黄金共鸣系数平滑调制微风滤波与风铃垫音（带阈值去重，避免重复写入时间线） */
  function syncAmbience(altitudeLayer, feverFactor, isPlaying) {
    if (!ctx || !breezeGain || !feverGain) return;
    const now = ctx.currentTime;
    const altNorm = Math.min(1, Math.max(0, altitudeLayer / 52));
    const targetBreeze = (!muted && !paused && isPlaying) ? (0.009 + altNorm * 0.015) : 0.0;
    const targetFreq = 380 + altNorm * 560;
    const targetFever = (!muted && !paused) ? Math.max(0, feverFactor) * 0.036 : 0.0;

    if (Math.abs(targetBreeze - lastBreezeGain) > 1e-4) {
      lastBreezeGain = targetBreeze;
      breezeGain.gain.setTargetAtTime(targetBreeze, now, 0.25);
    }
    if (Math.abs(targetFreq - lastBreezeFreq) > 0.5) {
      lastBreezeFreq = targetFreq;
      breezeFilter.frequency.setTargetAtTime(targetFreq, now, 0.35);
    }
    if (Math.abs(targetFever - lastFeverGain) > 1e-4) {
      lastFeverGain = targetFever;
      feverGain.gain.setTargetAtTime(targetFever, now, 0.12);
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.04);
    }
  }

  function setVolume(nextVol) {
    if (Number.isFinite(Number(nextVol))) {
      volume = Math.max(0, Math.min(1, Number(nextVol)));
      if (masterGain && ctx && !muted) {
        masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.04);
      }
    }
  }

  function setPaused(nextPaused) {
    paused = Boolean(nextPaused);
    if (!ctx) return;
    if (paused && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    } else if (!paused && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  function dispose() {
    try {
      breezeSrc?.stop();
      feverOscA?.stop();
      feverOscB?.stop();
    } catch {
      // 忽略已停止振荡器异常
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    unlock,
    playNormalDrop,
    playGreatDrop,
    playPerfectDrop,
    playMilestoneChime,
    playWidenArpeggio,
    playDebrisDrop,
    playGameOverChord,
    syncAmbience,
    setMuted,
    setVolume,
    setPaused,
    isMuted: () => muted,
    dispose,
  };
}
