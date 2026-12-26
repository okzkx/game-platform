// L1 程序化治愈声景层：5 路零外链 Web Audio 合成音效、首次交互解锁与 DynamicsCompressorNode 防破音限幅

// 创建 2 秒循环粉红噪声缓冲区（Paul Kellet 近似滤波），供水流与海浪复用
function createPinkNoiseBuffer(ctx) {
  const len = Math.floor(ctx.sampleRate * 2.0);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
    b6 = white * 0.115926;
  }
  return buf;
}

// 创建果冻海屿治愈声景合成引擎（零 Three.js / 零 DOM 依赖）
export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let limiter = null;
  let stirFilter = null;
  let stirGain = null;
  let oceanFilter = null;
  let oceanGain = null;
  let stirSource = null;
  let oceanSource = null;

  let platformMuted = false;
  let localMuted = false;
  let platformVolume = 0.75;
  let paused = false;
  let lastWobbleAt = 0;
  let oceanPhase = 0;
  let stirTarget = 0;

  function effectiveGain() {
    if (paused || platformMuted || localMuted) return 0;
    return Math.max(0, Math.min(1, platformVolume)) * 0.85;
  }

  function applyMasterGain() {
    if (!ctx || !masterGain) return;
    const now = ctx.currentTime;
    masterGain.gain.setTargetAtTime(effectiveGain(), now, 0.03);
  }

  // 仅在首次真实用户交互时惰性创建并解锁 AudioContext
  function unlock() {
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();

        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -14;
        limiter.knee.value = 18;
        limiter.ratio.value = 8;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.18;

        masterGain = ctx.createGain();
        masterGain.gain.value = effectiveGain();
        limiter.connect(masterGain);
        masterGain.connect(ctx.destination);

        const pinkBuf = createPinkNoiseBuffer(ctx);

        // 连续划水粉红噪通道（零每帧节点分配）
        stirSource = ctx.createBufferSource();
        stirSource.buffer = pinkBuf;
        stirSource.loop = true;
        stirFilter = ctx.createBiquadFilter();
        stirFilter.type = 'bandpass';
        stirFilter.frequency.value = 640;
        stirFilter.Q.value = 1.6;
        stirGain = ctx.createGain();
        stirGain.gain.value = 0;
        stirSource.connect(stirFilter);
        stirFilter.connect(stirGain);
        stirGain.connect(limiter);
        stirSource.start();

        // 柔和呼吸感海浪环境底噪
        oceanSource = ctx.createBufferSource();
        oceanSource.buffer = pinkBuf;
        oceanSource.loop = true;
        oceanFilter = ctx.createBiquadFilter();
        oceanFilter.type = 'lowpass';
        oceanFilter.frequency.value = 360;
        oceanFilter.Q.value = 0.7;
        oceanGain = ctx.createGain();
        oceanGain.gain.value = 0.07;
        oceanSource.connect(oceanFilter);
        oceanFilter.connect(oceanGain);
        oceanGain.connect(limiter);
        oceanSource.start();
      }

      if (ctx.state === 'suspended' && !paused) {
        ctx.resume().catch(() => {});
      }
      applyMasterGain();
    } catch {
      // 无声卡或受限环境静默降级
    }
  }

  // 1. 果冻 Q 弹回弹音（95Hz → 145Hz → 110Hz 能量映射滑音 + 轻微颤音）
  function playWobble(energy = 0.5) {
    if (!ctx || effectiveGain() <= 0.001) return;
    const nowMs = performance.now();
    if (nowMs - lastWobbleAt < 75) return;
    lastWobbleAt = nowMs;

    try {
      const t = ctx.currentTime;
      const e = Math.max(0.15, Math.min(1.4, energy));
      const peakFreq = 132 + Math.min(34, e * 24);

      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const env = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(95, t);
      osc.frequency.exponentialRampToValueAtTime(peakFreq, t + 0.085);
      osc.frequency.exponentialRampToValueAtTime(110, t + 0.34);

      lfo.type = 'sine';
      lfo.frequency.value = 6.5;
      lfoGain.gain.value = 9 * e;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(Math.min(0.24, 0.1 + e * 0.11), t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0008, t + 0.38);

      osc.connect(env);
      env.connect(limiter);
      osc.start(t);
      lfo.start(t);
      osc.stop(t + 0.4);
      lfo.stop(t + 0.4);
    } catch {}
  }

  // 2. 水波搅动声（依据划水速度连续调制滤波频率与音量）
  function updateWaterStir(speedNorm) {
    stirTarget = Math.max(0, Math.min(1, speedNorm));
  }

  // 3. 椰子/鹅卵石落水“扑通 (Plop)”清脆水泡音
  function playPlop(intensity = 0.8) {
    if (!ctx || effectiveGain() <= 0.001) return;
    try {
      const t = ctx.currentTime;
      const s = Math.max(0.3, Math.min(1.2, intensity));

      // 入水闷响
      const sub = ctx.createOscillator();
      const subEnv = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(165, t);
      sub.frequency.exponentialRampToValueAtTime(72, t + 0.055);
      subEnv.gain.setValueAtTime(0.001, t);
      subEnv.gain.linearRampToValueAtTime(0.18 * s, t + 0.008);
      subEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.075);
      sub.connect(subEnv);
      subEnv.connect(limiter);
      sub.start(t);
      sub.stop(t + 0.085);

      // 延迟 18ms 上扬清脆水泡音
      const bub = ctx.createOscillator();
      const bubEnv = ctx.createGain();
      bub.type = 'sine';
      bub.frequency.setValueAtTime(310, t + 0.018);
      bub.frequency.exponentialRampToValueAtTime(860 + s * 140, t + 0.11);
      bubEnv.gain.setValueAtTime(0.0001, t + 0.018);
      bubEnv.gain.linearRampToValueAtTime(0.16 * s, t + 0.032);
      bubEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);
      bub.connect(bubEnv);
      bubEnv.connect(limiter);
      bub.start(t + 0.018);
      bub.stop(t + 0.15);
    } catch {}
  }

  // 4. 小螃蟹惊醒清脆双连喀哒声
  function playCrabClick() {
    if (!ctx || effectiveGain() <= 0.001) return;
    try {
      const t = ctx.currentTime;
      const freqs = [1480, 1940];
      freqs.forEach((f, idx) => {
        const start = t + idx * 0.058;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, start);
        osc.frequency.exponentialRampToValueAtTime(f * 0.62, start + 0.032);
        env.gain.setValueAtTime(0.001, start);
        env.gain.linearRampToValueAtTime(0.14, start + 0.004);
        env.gain.exponentialRampToValueAtTime(0.0008, start + 0.042);
        osc.connect(env);
        env.connect(limiter);
        osc.start(start);
        osc.stop(start + 0.048);
      });
    } catch {}
  }

  // 5. 轻柔沙沙摇树 / 灯塔拨钮提示音
  function playChime(isLightOn = true) {
    if (!ctx || effectiveGain() <= 0.001) return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isLightOn ? 523.25 : 392.0, t);
      osc.frequency.exponentialRampToValueAtTime(isLightOn ? 659.25 : 329.63, t + 0.12);
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.1, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0008, t + 0.22);
      osc.connect(env);
      env.connect(limiter);
      osc.start(t);
      osc.stop(t + 0.24);
    } catch {}
  }

  function update(dt) {
    if (!ctx || paused) return;
    const now = ctx.currentTime;

    // 划水声平滑回落，松手后自然消隐
    stirTarget = Math.max(0, stirTarget - dt * 2.8);
    if (stirFilter && stirGain) {
      stirFilter.frequency.setTargetAtTime(420 + stirTarget * 960, now, 0.05);
      stirGain.gain.setTargetAtTime(stirTarget * 0.26, now, 0.05);
    }

    // 海浪底噪 0.14Hz 缓慢呼吸起伏
    oceanPhase += dt * 0.14 * Math.PI * 2;
    if (oceanFilter && oceanGain) {
      const swell = 0.5 + 0.5 * Math.sin(oceanPhase);
      oceanFilter.frequency.setTargetAtTime(240 + swell * 330, now, 0.12);
      oceanGain.gain.setTargetAtTime(0.055 + swell * 0.045, now, 0.12);
    }
  }

  function setAudioState(next) {
    if (typeof next.platformMuted === 'boolean') platformMuted = next.platformMuted;
    if (typeof next.localMuted === 'boolean') localMuted = next.localMuted;
    if (typeof next.platformVolume === 'number' && Number.isFinite(next.platformVolume)) {
      platformVolume = Math.max(0, Math.min(1, next.platformVolume));
    }
    applyMasterGain();
  }

  function suspend() {
    paused = true;
    applyMasterGain();
    if (ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }
  }

  function resume() {
    paused = false;
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    applyMasterGain();
  }

  return {
    unlock,
    setAudioState,
    isEffectivelyMuted: () => platformMuted || localMuted,
    suspend,
    resume,
    playWobble,
    updateWaterStir,
    playPlop,
    playCrabClick,
    playChime,
    update,
    dispose() {
      try {
        stirSource?.stop();
        oceanSource?.stop();
        ctx?.close();
      } catch {}
      ctx = null;
    },
  };
}
