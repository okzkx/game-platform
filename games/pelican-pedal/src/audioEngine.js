/**
 * L3 纯 Web Audio API 海岸与机械趣味声景引擎（零外部音频文件）
 * 职责边界：FM 双响黄铜车铃、后轮飞轮棘轮咔哒、胶皮刹车、接鱼吞咽打嗝、海鸥交警急哨、海浪环境声与 DynamicsCompressorNode 限幅。
 */
import { clamp } from './mathKinematics.js';

export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let noiseBuf = null;
  let surfGain = null;
  let surfFilter = null;
  let brakeGain = null;

  let muted = false;
  let volume = 0.75;
  let gullCallAccum = 4.2;

  function ensureContext() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();

    // 挂载限幅压缩器杜绝多音效叠加破音
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.15;

    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : volume;
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    // 共享 2 秒粉白噪声缓冲（供海浪拍岸与胶皮刹车复用）
    const sr = ctx.sampleRate;
    noiseBuf = ctx.createBuffer(1, sr * 2, sr);
    const data = noiseBuf.getChannelData(0);
    let b0 = 0;
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.96 * b0 + 0.04 * w;
      data[i] = b0 * 3.5;
    }

    // 持续海岸轻拍海浪环境层
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = noiseBuf;
    surfSrc.loop = true;
    surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 420;
    surfGain = ctx.createGain();
    surfGain.gain.value = 0.075;
    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(compressor);
    surfSrc.start();

    // 刹车胶皮轻响循环层
    const brkSrc = ctx.createBufferSource();
    brkSrc.buffer = noiseBuf;
    brkSrc.loop = true;
    const brkFilter = ctx.createBiquadFilter();
    brkFilter.type = 'bandpass';
    brkFilter.frequency.value = 1480;
    brkFilter.Q.value = 5.5;
    brakeGain = ctx.createGain();
    brakeGain.gain.value = 0.0;
    brkSrc.connect(brkFilter);
    brkFilter.connect(brakeGain);
    brakeGain.connect(compressor);
    brkSrc.start();

    return ctx;
  }

  function unlock() {
    const c = ensureContext();
    if (c && c.state === 'suspended') {
      c.resume().catch(() => {});
    }
  }

  function setAudioState({ muted: nextMuted, volume: nextVol }) {
    if (typeof nextMuted === 'boolean') muted = nextMuted;
    if (typeof nextVol === 'number' && Number.isFinite(nextVol)) volume = clamp(nextVol, 0, 1);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.02);
    }
  }

  function suspend() {
    if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  /** FM 金属非谐泛音双响黄铜车铃（1 : 2.76 载波/调制比，65ms 双击锤） */
  function playBrassBell() {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const strikes = [
      { t: now, freq: 1480 },
      { t: now + 0.068, freq: 1760 },
    ];
    for (const s of strikes) {
      const car = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      const env = ctx.createGain();

      car.type = 'sine';
      mod.type = 'sine';
      car.frequency.setValueAtTime(s.freq, s.t);
      mod.frequency.setValueAtTime(s.freq * 2.76, s.t);
      modGain.gain.setValueAtTime(s.freq * 0.55, s.t);
      modGain.gain.exponentialRampToValueAtTime(12, s.t + 0.35);

      env.gain.setValueAtTime(0.0001, s.t);
      env.gain.linearRampToValueAtTime(0.24, s.t + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0005, s.t + 1.05);

      mod.connect(modGain);
      modGain.connect(car.frequency);
      car.connect(env);
      env.connect(compressor);

      car.start(s.t);
      mod.start(s.t);
      car.stop(s.t + 1.1);
      mod.stop(s.t + 1.1);
    }
  }

  /** 滑行后轮飞轮棘轮“咔哒”脉冲（与车轮角度同步触发） */
  function playFreewheelClick(speed = 4) {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(3200 + clamp(speed * 110, 0, 900), now);
    filt.type = 'bandpass';
    filt.frequency.value = 3400;
    filt.Q.value = 2.4;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.065, now + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0004, now + 0.015);
    osc.connect(filt);
    filt.connect(env);
    env.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.018);
  }

  /** 张嘴接飞鱼“啊呜”清脆水花与气泡叮音 */
  function playFishCatch(golden = false) {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const notes = golden ? [587.3, 880, 1174.6] : [523.2, 784.0];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * 0.85, t);
      osc.frequency.exponentialRampToValueAtTime(f, t + 0.04);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.18, t + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0005, t + 0.24);
      osc.connect(env);
      env.connect(compressor);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  /** 满 3 条仰头“咕咚”吞咽 + 满意小嗝 */
  function playGulpAndBurp() {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // 咕咚低频下潜滑音
    const gulp = ctx.createOscillator();
    const gEnv = ctx.createGain();
    gulp.type = 'sine';
    gulp.frequency.setValueAtTime(270, now);
    gulp.frequency.exponentialRampToValueAtTime(92, now + 0.22);
    gEnv.gain.setValueAtTime(0.0001, now);
    gEnv.gain.linearRampToValueAtTime(0.26, now + 0.025);
    gEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.26);
    gulp.connect(gEnv);
    gEnv.connect(compressor);
    gulp.start(now);
    gulp.stop(now + 0.28);

    // 0.34s 后轻快俏皮小嗝共振峰
    const bt = now + 0.34;
    const burp = ctx.createOscillator();
    const bFilt = ctx.createBiquadFilter();
    const bEnv = ctx.createGain();
    burp.type = 'sawtooth';
    burp.frequency.setValueAtTime(145, bt);
    burp.frequency.linearRampToValueAtTime(195, bt + 0.14);
    bFilt.type = 'bandpass';
    bFilt.frequency.setValueAtTime(520, bt);
    bFilt.Q.value = 3.8;
    bEnv.gain.setValueAtTime(0.0001, bt);
    bEnv.gain.linearRampToValueAtTime(0.16, bt + 0.02);
    bEnv.gain.exponentialRampToValueAtTime(0.0005, bt + 0.19);
    burp.connect(bFilt);
    bFilt.connect(bEnv);
    bEnv.connect(compressor);
    burp.start(bt);
    burp.stop(bt + 0.22);
  }

  /** 文明等红灯金星和弦 */
  function playPoliteChime() {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((freq, i) => {
      const t = now + i * 0.06;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.16, t + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0005, t + 0.48);
      osc.connect(env);
      env.connect(compressor);
      osc.start(t);
      osc.stop(t + 0.50);
    });
  }

  /** 闯红灯海鸥交警 2.9kHz 滚珠急促哨声 */
  function playCopWhistle() {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    for (let k = 0; k < 2; k++) {
      const t = now + k * 0.24;
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2880, t);
      lfo.frequency.value = 24;
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.18, t + 0.012);
      env.gain.setValueAtTime(0.16, t + 0.15);
      env.gain.exponentialRampToValueAtTime(0.0005, t + 0.20);

      osc.connect(env);
      env.connect(compressor);
      osc.start(t);
      lfo.start(t);
      osc.stop(t + 0.21);
      lfo.stop(t + 0.21);
    }
  }

  /** 远方海鸥鸣叫与沙滩球轻弹音 */
  function playGullCry() {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(1620, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.28);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.065, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0004, now + 0.30);
    osc.connect(env);
    env.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  function playBallBump() {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.14);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.22, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0005, now + 0.16);
    osc.connect(env);
    env.connect(compressor);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  /** 每帧更新海岸海浪起伏、胶皮刹车音量与偶发远方海鸥鸣叫 */
  function updateAmbient(dt, state) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (surfFilter && surfGain) {
      const wave = 0.5 + 0.5 * Math.sin(state.elapsed * 0.72);
      surfFilter.frequency.setTargetAtTime(320 + wave * 280, now, 0.08);
      surfGain.gain.setTargetAtTime(0.05 + wave * 0.045, now, 0.08);
    }
    if (brakeGain) {
      const targetBrk = state.brakingActive ? clamp(state.speed / 8, 0.03, 0.11) : 0.0;
      brakeGain.gain.setTargetAtTime(targetBrk, now, 0.04);
    }
    gullCallAccum -= dt;
    if (gullCallAccum <= 0) {
      gullCallAccum = 7.5 + Math.random() * 6.5;
      playGullCry();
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
    setAudioState,
    suspend,
    resume,
    playBrassBell,
    playFreewheelClick,
    playFishCatch,
    playGulpAndBurp,
    playPoliteChime,
    playCopWhistle,
    playGullCry,
    playBallBump,
    updateAmbient,
    dispose,
  };
}
