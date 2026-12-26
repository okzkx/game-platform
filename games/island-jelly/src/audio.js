// L1 程序化 6 路治愈与生态声景层：零外链 WebAudio 合成、首次手势解锁、DynamicsCompressorNode 防破音限幅
// 6 通道：1) 0.13Hz 双滤波海浪潮汐呼吸 2) 划水白沫与上升水泡 3) 88→136→102Hz 果冻 Q 弹 FM 4) 五声音阶博物小卡与双击和弦 5) 远空/惊飞海鸥鸣叫 6) 巨蟹苏醒地鸣/木桥碎裂溅水/复眠回落

function createPinkNoiseBuffer(ctx) {
  const len = Math.floor(ctx.sampleRate * 2.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < len; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.088;
    b6 = white * 0.115926;
  }
  return buf;
}

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0];

export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let limiter = null;
  let pinkBuf = null;

  // 持续零分配环境节点（通道 1 海浪 + 通道 2 划水）
  let oceanSource = null;
  let oceanLP = null;
  let oceanBP = null;
  let oceanGain = null;
  let stirSource = null;
  let stirFilter = null;
  let stirGain = null;

  let platformMuted = false;
  let localMuted = false;
  let platformVolume = 0.75;
  let paused = false;
  let userPaused = false;

  let oceanPhase = 0;
  let stirTarget = 0;
  let lastWobbleAt = 0;
  let ambientGullTimer = 11.5;
  let chimeCursor = 0;

  function effectiveGain() {
    if (paused || userPaused || platformMuted || localMuted) return 0;
    return Math.max(0, Math.min(1, platformVolume)) * 0.86;
  }

  function applyMasterGain() {
    if (!ctx || !masterGain) return;
    masterGain.gain.setTargetAtTime(effectiveGain(), ctx.currentTime, 0.035);
  }

  function unlock() {
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();

        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -13;
        limiter.knee.value = 18;
        limiter.ratio.value = 9;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.18;

        masterGain = ctx.createGain();
        masterGain.gain.value = effectiveGain();
        limiter.connect(masterGain);
        masterGain.connect(ctx.destination);

        pinkBuf = createPinkNoiseBuffer(ctx);

        // 通道 1：双滤波海浪呼吸底噪（0.13 Hz 缓慢涨落）
        oceanSource = ctx.createBufferSource();
        oceanSource.buffer = pinkBuf;
        oceanSource.loop = true;
        oceanLP = ctx.createBiquadFilter();
        oceanLP.type = 'lowpass';
        oceanLP.frequency.value = 340;
        oceanLP.Q.value = 0.75;
        oceanBP = ctx.createBiquadFilter();
        oceanBP.type = 'peaking';
        oceanBP.frequency.value = 520;
        oceanBP.gain.value = 2.5;
        oceanGain = ctx.createGain();
        oceanGain.gain.value = 0.068;
        oceanSource.connect(oceanLP);
        oceanLP.connect(oceanBP);
        oceanBP.connect(oceanGain);
        oceanGain.connect(limiter);
        oceanSource.start();

        // 通道 2：划水带通滤噪（随指针划水速度连续调制）
        stirSource = ctx.createBufferSource();
        stirSource.buffer = pinkBuf;
        stirSource.loop = true;
        stirFilter = ctx.createBiquadFilter();
        stirFilter.type = 'bandpass';
        stirFilter.frequency.value = 620;
        stirFilter.Q.value = 1.7;
        stirGain = ctx.createGain();
        stirGain.gain.value = 0;
        stirSource.connect(stirFilter);
        stirFilter.connect(stirGain);
        stirGain.connect(limiter);
        stirSource.start();
      }

      if (ctx.state === 'suspended' && !paused) {
        ctx.resume().catch(() => {});
      }
      applyMasterGain();
    } catch {}
  }

  // 通道 2a：划水速度映射连续水花声
  function updateWaterStir(speedNorm) {
    stirTarget = Math.max(stirTarget, Math.max(0, Math.min(1, speedNorm)));
  }

  // 通道 2b：点水清脆上扬水泡音
  function playPlop(intensity = 0.7) {
    if (!ctx || effectiveGain() <= 0.001) return;
    try {
      const t = ctx.currentTime;
      const s = Math.max(0.25, Math.min(1.2, intensity));
      const sub = ctx.createOscillator();
      const subEnv = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(158, t);
      sub.frequency.exponentialRampToValueAtTime(68, t + 0.055);
      subEnv.gain.setValueAtTime(0.001, t);
      subEnv.gain.linearRampToValueAtTime(0.16 * s, t + 0.008);
      subEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.075);
      sub.connect(subEnv);
      subEnv.connect(limiter);
      sub.start(t);
      sub.stop(t + 0.085);

      const bub = ctx.createOscillator();
      const bubEnv = ctx.createGain();
      bub.type = 'sine';
      bub.frequency.setValueAtTime(320, t + 0.018);
      bub.frequency.exponentialRampToValueAtTime(880 + s * 150, t + 0.115);
      bubEnv.gain.setValueAtTime(0.0001, t + 0.018);
      bubEnv.gain.linearRampToValueAtTime(0.15 * s, t + 0.032);
      bubEnv.gain.exponentialRampToValueAtTime(0.0008, t + 0.14);
      bub.connect(bubEnv);
      bubEnv.connect(limiter);
      bub.start(t + 0.018);
      bub.stop(t + 0.15);
    } catch {}
  }

  // 通道 3：果冻 Q 弹 FM 回弹音（88Hz → 136Hz → 102Hz）
  function playWobble(energy = 0.5) {
    if (!ctx || effectiveGain() <= 0.001) return;
    const nowMs = performance.now();
    if (nowMs - lastWobbleAt < 80) return;
    lastWobbleAt = nowMs;
    try {
      const t = ctx.currentTime;
      const e = Math.max(0.18, Math.min(1.3, energy));
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const env = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(88, t);
      osc.frequency.exponentialRampToValueAtTime(126 + Math.min(32, e * 22), t + 0.085);
      osc.frequency.exponentialRampToValueAtTime(102, t + 0.34);

      lfo.type = 'sine';
      lfo.frequency.value = 6.2;
      lfoGain.gain.value = 8.5 * e;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(Math.min(0.22, 0.09 + e * 0.1), t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0008, t + 0.38);

      osc.connect(env);
      env.connect(limiter);
      osc.start(t);
      lfo.start(t);
      osc.stop(t + 0.4);
      lfo.stop(t + 0.4);
    } catch {}
  }

  // 通道 4a：点击博物物种 / 随机生态柔和五声音阶马林巴泛音
  function playChime(bright = true) {
    if (!ctx || effectiveGain() <= 0.001) return;
    try {
      const t = ctx.currentTime;
      const base = PENTATONIC[chimeCursor % PENTATONIC.length];
      chimeCursor += 1;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(bright ? base : base * 0.75, t);
      osc.frequency.exponentialRampToValueAtTime((bright ? base : base * 0.75) * 1.008, t + 0.16);
      env.gain.setValueAtTime(0.0008, t);
      env.gain.linearRampToValueAtTime(0.11, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0006, t + 0.32);
      osc.connect(env);
      env.connect(limiter);
      osc.start(t);
      osc.stop(t + 0.34);
    } catch {}
  }

  // 通道 4b：双击全员软弹温暖三和弦轻拨
  function playDoubleTapChord() {
    if (!ctx || effectiveGain() <= 0.001) return;
    try {
      const t = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99];
      for (let i = 0; i < notes.length; i += 1) {
        const start = t + i * 0.032;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(notes[i], start);
        env.gain.setValueAtTime(0.0008, start);
        env.gain.linearRampToValueAtTime(0.068, start + 0.014);
        env.gain.exponentialRampToValueAtTime(0.0006, start + 0.36);
        osc.connect(env);
        env.connect(limiter);
        osc.start(start);
        osc.stop(start + 0.38);
      }
    } catch {}
  }

  // 通道 5：远空治愈海鸥鸣叫 / 巨蟹苏醒惊飞双连鸥鸣
  function playSeagullCry(startled = false) {
    if (!ctx || effectiveGain() <= 0.001) return;
    try {
      const t = ctx.currentTime;
      const count = startled ? 2 : 1;
      for (let i = 0; i < count; i += 1) {
        const s = t + i * 0.24;
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const env = ctx.createGain();
        osc.type = 'sawtooth';
        const hi = startled ? 1480 + i * 180 : 1180;
        const lo = startled ? 820 : 680;
        osc.frequency.setValueAtTime(hi * 0.85, s);
        osc.frequency.exponentialRampToValueAtTime(hi, s + 0.07);
        osc.frequency.exponentialRampToValueAtTime(lo, s + 0.34);

        filt.type = 'bandpass';
        filt.frequency.value = startled ? 1320 : 980;
        filt.Q.value = 3.2;

        env.gain.setValueAtTime(0.0005, s);
        env.gain.linearRampToValueAtTime(startled ? 0.085 : 0.038, s + 0.045);
        env.gain.exponentialRampToValueAtTime(0.0006, s + 0.38);

        osc.connect(filt);
        filt.connect(env);
        env.connect(limiter);
        osc.start(s);
        osc.stop(s + 0.4);
      }
    } catch {}
  }

  // 通道 6a：巨型岛蟹苏醒深海低频地鸣 + 泥沙翻涌
  function playCrabRumble() {
    if (!ctx || effectiveGain() <= 0.001 || !pinkBuf) return;
    try {
      const t = ctx.currentTime;
      const sub = ctx.createOscillator();
      const subEnv = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(52, t);
      sub.frequency.exponentialRampToValueAtTime(34, t + 1.55);
      subEnv.gain.setValueAtTime(0.001, t);
      subEnv.gain.linearRampToValueAtTime(0.32, t + 0.24);
      subEnv.gain.exponentialRampToValueAtTime(0.0008, t + 1.8);
      sub.connect(subEnv);
      subEnv.connect(limiter);
      sub.start(t);
      sub.stop(t + 1.85);

      const mud = ctx.createBufferSource();
      mud.buffer = pinkBuf;
      const mudFilt = ctx.createBiquadFilter();
      mudFilt.type = 'lowpass';
      mudFilt.frequency.setValueAtTime(280, t);
      mudFilt.frequency.exponentialRampToValueAtTime(110, t + 1.6);
      const mudEnv = ctx.createGain();
      mudEnv.gain.setValueAtTime(0.001, t);
      mudEnv.gain.linearRampToValueAtTime(0.28, t + 0.18);
      mudEnv.gain.exponentialRampToValueAtTime(0.0008, t + 1.75);
      mud.connect(mudFilt);
      mudFilt.connect(mudEnv);
      mudEnv.connect(limiter);
      mud.start(t);
      mud.stop(t + 1.8);
    } catch {}
  }

  // 通道 6b：旧木栈桥震散脆裂 + 多重落水溅花
  function playWoodShatter() {
    if (!ctx || effectiveGain() <= 0.001 || !pinkBuf) return;
    try {
      const t = ctx.currentTime;
      for (let i = 0; i < 4; i += 1) {
        const s = t + i * 0.075;
        const crack = ctx.createBufferSource();
        crack.buffer = pinkBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 680 + i * 240;
        bp.Q.value = 2.8;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, s);
        env.gain.linearRampToValueAtTime(0.22 - i * 0.03, s + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0008, s + 0.14);
        crack.connect(bp);
        bp.connect(env);
        env.connect(limiter);
        crack.start(s);
        crack.stop(s + 0.16);
      }
      playPlop(1.0);
    } catch {}
  }

  // 通道 6c：巨蟹复眠柔和下潜沉稳余音
  function playCrabSettle() {
    if (!ctx || effectiveGain() <= 0.001) return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 1.15);
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(0.16, t + 0.18);
      env.gain.exponentialRampToValueAtTime(0.0008, t + 1.3);
      osc.connect(env);
      env.connect(limiter);
      osc.start(t);
      osc.stop(t + 1.35);
    } catch {}
  }

  function update(dt, snap) {
    if (!ctx || paused) return;
    const now = ctx.currentTime;

    // 划水声平滑回落
    stirTarget = Math.max(0, stirTarget - dt * 2.8);
    if (stirFilter && stirGain) {
      stirFilter.frequency.setTargetAtTime(420 + stirTarget * 1020, now, 0.05);
      stirGain.gain.setTargetAtTime(stirTarget * 0.25, now, 0.05);
    }

    // 通道 1：0.13 Hz 柔和海浪潮汐呼吸（随潮高与浪强微调音色亮度）
    oceanPhase += dt * 0.13 * Math.PI * 2;
    if (oceanLP && oceanGain) {
      const swell = 0.5 + 0.5 * Math.sin(oceanPhase);
      const waveBoost = snap ? snap.waveStrength * 140 : 40;
      oceanLP.frequency.setTargetAtTime(230 + swell * 310 + waveBoost, now, 0.14);
      oceanGain.gain.setTargetAtTime(0.05 + swell * 0.044, now, 0.14);
    }

    // 通道 5：日间偶发柔和远空海鸥声（每 14–22 秒一次，夜间静谧不扰）
    const isDay = !snap || snap.nightFactor < 0.45;
    if (isDay && effectiveGain() > 0.01) {
      ambientGullTimer -= dt;
      if (ambientGullTimer <= 0) {
        ambientGullTimer = 15 + Math.random() * 9;
        playSeagullCry(false);
      }
    }
  }

  function setAudioState(next) {
    if (typeof next.platformMuted === 'boolean') platformMuted = next.platformMuted;
    if (typeof next.localMuted === 'boolean') localMuted = next.localMuted;
    if (typeof next.userPaused === 'boolean') {
      userPaused = next.userPaused;
      if (userPaused) {
        stirTarget = 0;
        if (ctx && stirGain) stirGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      }
    }
    if (typeof next.platformVolume === 'number' && Number.isFinite(next.platformVolume)) {
      platformVolume = Math.max(0, Math.min(1, next.platformVolume));
    }
    applyMasterGain();
  }

  function suspend() {
    paused = true;
    applyMasterGain();
    if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  }

  function resume() {
    paused = false;
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    applyMasterGain();
  }

  return {
    unlock,
    setAudioState,
    suspend,
    resume,
    updateWaterStir,
    playPlop,
    playWobble,
    playChime,
    playDoubleTapChord,
    playSeagullCry,
    playCrabRumble,
    playWoodShatter,
    playCrabSettle,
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
