/**
 * 桌上手作工坊程序化音效引擎：连续滚木/双轨金属滑声、胡桃木撞击、黄铜铃柱、齿轮木闸、星盘与落井空腔回声。
 */

export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let noiseBuf = null;

  // 连续滚动音轨节点（木板滚声 + 悬桥黄铜轨轻吟）
  let rollSrc = null;
  let woodFilter = null;
  let woodGain = null;
  let railFilter = null;
  let railGain = null;

  let muted = false;
  let volume = 0.72;
  let paused = false;
  let disposed = false;

  let lastWoodGain = -1;
  let lastWoodFreq = -1;
  let lastRailGain = -1;
  let lastWallMs = 0;
  let lastTurnMs = 0;

  function buildPinkNoiseBuffer(audioCtx) {
    const sr = audioCtx.sampleRate;
    const len = Math.floor(sr * 2.0);
    const buf = audioCtx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.06) * 1.45));
    }
    return buf;
  }

  function applyMasterGain() {
    if (!ctx || !masterGain) return;
    const target = (muted || paused) ? 0 : Math.max(0, Math.min(1, volume)) * 0.85;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.025);
  }

  function ensureContext() {
    if (disposed) return false;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        ctx = new AC();
      } catch {
        return false;
      }
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4.5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      masterGain = ctx.createGain();
      masterGain.gain.value = (muted || paused) ? 0 : volume * 0.85;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      noiseBuf = buildPinkNoiseBuffer(ctx);

      // 常驻循环滚动噪声源
      rollSrc = ctx.createBufferSource();
      rollSrc.buffer = noiseBuf;
      rollSrc.loop = true;

      woodFilter = ctx.createBiquadFilter();
      woodFilter.type = 'bandpass';
      woodFilter.frequency.value = 380;
      woodFilter.Q.value = 1.65;
      woodGain = ctx.createGain();
      woodGain.gain.value = 0;

      railFilter = ctx.createBiquadFilter();
      railFilter.type = 'bandpass';
      railFilter.frequency.value = 1850;
      railFilter.Q.value = 5.5;
      railGain = ctx.createGain();
      railGain.gain.value = 0;

      rollSrc.connect(woodFilter);
      woodFilter.connect(woodGain);
      woodGain.connect(compressor);

      rollSrc.connect(railFilter);
      railFilter.connect(railGain);
      railGain.connect(compressor);

      rollSrc.start();
    }
    if (ctx.state === 'suspended' && !paused) {
      ctx.resume().catch(() => {});
    }
    return ctx.state === 'running';
  }

  function unlock() {
    ensureContext();
    applyMasterGain();
  }

  function setMuted(m) {
    muted = Boolean(m);
    applyMasterGain();
  }

  function setVolume(v) {
    const n = Number(v);
    if (Number.isFinite(n)) {
      volume = Math.max(0, Math.min(1, n));
      applyMasterGain();
    }
  }

  function setPaused(p) {
    paused = Boolean(p);
    if (paused && woodGain && railGain && ctx) {
      woodGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      railGain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      lastWoodGain = 0;
      lastRailGain = 0;
    }
    applyMasterGain();
  }

  /** 按滚球速度与是否处于双轨悬桥阈值去重驱动连续滚动音 */
  function updateRoll(speed, onBridge, active) {
    if (!ctx || ctx.state !== 'running' || !woodGain || !railGain) return;
    const now = ctx.currentTime;
    if (!active || muted || paused || speed < 0.09) {
      if (lastWoodGain > 0.001) {
        woodGain.gain.setTargetAtTime(0, now, 0.04);
        lastWoodGain = 0;
      }
      if (lastRailGain > 0.001) {
        railGain.gain.setTargetAtTime(0, now, 0.04);
        lastRailGain = 0;
      }
      return;
    }
    const norm = Math.min(1, speed / 7.0);
    const targetWoodG = onBridge ? norm * 0.05 : norm * 0.24;
    const targetWoodF = 300 + norm * 620;
    const targetRailG = onBridge ? norm * 0.14 : 0;

    if (Math.abs(targetWoodG - lastWoodGain) > 0.008) {
      woodGain.gain.setTargetAtTime(targetWoodG, now, 0.035);
      lastWoodGain = targetWoodG;
    }
    if (Math.abs(targetWoodF - lastWoodFreq) > 18) {
      woodFilter.frequency.setTargetAtTime(targetWoodF, now, 0.04);
      lastWoodFreq = targetWoodF;
    }
    if (Math.abs(targetRailG - lastRailGain) > 0.008) {
      railGain.gain.setTargetAtTime(targetRailG, now, 0.03);
      lastRailGain = targetRailG;
    }
  }

  /** 胡桃木挡墙速度映射叩击声（按滚珠材质微调明亮系数） */
  function playWallHit(impact = 1.5, hitBright = 1.0) {
    if (muted || paused || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - lastWallMs < 38) return;
    lastWallMs = nowMs;

    const now = ctx.currentTime;
    const str = Math.max(0.15, Math.min(1, impact / 5.5));
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const baseF = (145 + str * 65) * hitBright;
    osc.frequency.setValueAtTime(baseF, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.075);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.28 * str, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.095);

    // 叠一层短木敲瞬态噪声
    if (noiseBuf) {
      const ns = ctx.createBufferSource();
      ns.buffer = noiseBuf;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 620 * hitBright;
      flt.Q.value = 2.8;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.16 * str, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      ns.connect(flt);
      flt.connect(ng);
      ng.connect(compressor);
      ns.start(now, Math.random() * 0.8, 0.05);
    }
  }

  /** 弹性黄铜碰撞柱清脆金属钟吟 */
  function playBumperHit(impact = 3.5) {
    if (muted || paused || !ensureContext()) return;
    const now = ctx.currentTime;
    const str = Math.max(0.35, Math.min(1, impact / 6.0));
    const partials = [
      [784, 0.22 * str, 0.28],
      [1568, 0.12 * str, 0.19],
      [2489, 0.06 * str, 0.11],
    ];
    for (const [freq, amp, dur] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.992, now + dur);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(compressor);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    }
  }

  /** 压力黄铜踏板清脆按扣 + 齿轮升降木闸咬合沉降声 */
  function playPadAndGate() {
    if (muted || paused || !ensureContext()) return;
    const now = ctx.currentTime;
    // 铜扣按压
    const click = ctx.createOscillator();
    const cg = ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1040, now);
    click.frequency.exponentialRampToValueAtTime(520, now + 0.06);
    cg.gain.setValueAtTime(0.22, now);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    click.connect(cg);
    cg.connect(compressor);
    click.start(now);
    click.stop(now + 0.08);

    // 齿轮下沉低鸣
    const gear = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const gg = ctx.createGain();
    gear.type = 'sawtooth';
    gear.frequency.setValueAtTime(190, now + 0.04);
    gear.frequency.linearRampToValueAtTime(112, now + 0.36);
    flt.type = 'lowpass';
    flt.frequency.value = 460;
    gg.gain.setValueAtTime(0.0001, now + 0.04);
    gg.gain.linearRampToValueAtTime(0.11, now + 0.08);
    gg.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    gear.connect(flt);
    flt.connect(gg);
    gg.connect(compressor);
    gear.start(now + 0.04);
    gear.stop(now + 0.40);
  }

  /** 阻尼十字木叶轮转轴棘轮轻叩 */
  function playTurnstileTick(impact = 1.2) {
    if (muted || paused || !ensureContext()) return;
    const nowMs = performance.now();
    if (nowMs - lastTurnMs < 70) return;
    lastTurnMs = nowMs;

    const now = ctx.currentTime;
    const str = Math.max(0.2, Math.min(1, impact / 4.0));
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.055);
    g.gain.setValueAtTime(0.16 * str, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    osc.connect(g);
    g.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** 坠入古铜陷阱井或悬桥深峡的空腔下落回声 */
  function playFall(kind = 'hole') {
    if (muted || paused || !ensureContext()) return;
    const now = ctx.currentTime;
    if (kind === 'hole') {
      // 轻碰古铜井缘的微清脆金属沿声
      const rim = ctx.createOscillator();
      const rg = ctx.createGain();
      rim.type = 'sine';
      rim.frequency.setValueAtTime(1180, now);
      rim.frequency.exponentialRampToValueAtTime(840, now + 0.07);
      rg.gain.setValueAtTime(0.12, now);
      rg.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      rim.connect(rg);
      rg.connect(compressor);
      rim.start(now);
      rim.stop(now + 0.09);
    }

    const drop = ctx.createOscillator();
    const dg = ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(300, now + 0.02);
    drop.frequency.exponentialRampToValueAtTime(76, now + 0.38);
    dg.gain.setValueAtTime(0.0001, now + 0.02);
    dg.gain.linearRampToValueAtTime(0.20, now + 0.05);
    dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.40);
    drop.connect(dg);
    dg.connect(compressor);
    drop.start(now + 0.02);
    drop.stop(now + 0.42);
  }

  /** 拾取压花黄金 Bonus 晶币的双音轻铃 */
  function playCoin() {
    if (muted || paused || !ensureContext()) return;
    const now = ctx.currentTime;
    const notes = [1046.5, 1567.98];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(g);
      g.connect(compressor);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** 拾取翡翠八面密钥的晶石清越琶音 */
  function playKey(portalUnlocked = false) {
    if (muted || paused || !ensureContext()) return;
    const now = ctx.currentTime;
    const seq = portalUnlocked ? [659.25, 987.77, 1318.51, 1975.53] : [659.25, 880, 1174.66];
    seq.forEach((f, idx) => {
      const t = now + idx * 0.06;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.30);
      osc.connect(g);
      g.connect(compressor);
      osc.start(t);
      osc.stop(t + 0.32);
    });
  }

  /** 过关瑞士工坊八音盒温暖和弦 */
  function playWin(stars = 3) {
    if (muted || paused || !ensureContext()) return;
    const now = ctx.currentTime;
    const chord = stars >= 3
      ? [523.25, 659.25, 783.99, 987.77, 1046.5]
      : [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, idx) => {
      const t = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.17, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.58);
      osc.connect(g);
      g.connect(compressor);
      osc.start(t);
      osc.stop(t + 0.62);
    });
  }

  function dispose() {
    disposed = true;
    try {
      if (rollSrc) rollSrc.stop();
    } catch {
      // 忽略
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
    masterGain = null;
    compressor = null;
    rollSrc = null;
    woodFilter = null;
    woodGain = null;
    railFilter = null;
    railGain = null;
  }

  return {
    unlock,
    setMuted,
    setVolume,
    setPaused,
    updateRoll,
    playWallHit,
    playBumperHit,
    playPadAndGate,
    playTurnstileTick,
    playFall,
    playCoin,
    playKey,
    playWin,
    dispose,
  };
}
