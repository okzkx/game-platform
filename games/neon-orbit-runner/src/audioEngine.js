/**
 * 《霓虹轨道冲刺 V2》L1 纯离线 Web Audio 128 BPM 动态 Synthwave 声景引擎：
 * - 锯齿脉动低音贝斯 + 三空域渐进复调琶音 + 柔化电子鼓组（过载升八度展开滤波）
 * - 实时随航速/跃升扫频的磁浮涡轮底鸣
 * - 切道风切、跃升脉冲、砸地次声震波、擦身高压电弧、五声升调拾晶、护盾/破盾与过载撞碎爆裂 SFX
 * - 全链路挂 DynamicsCompressorNode 限幅防爆音，独立保留 rawVolume 响应平台静音/暂停
 */

const STEP_SEC = 60 / 128 / 4; // 128 BPM 十六分音符步长（0.1171875s）
const BASS_NOTES = [55.0, 55.0, 65.41, 55.0, 73.42, 73.42, 65.41, 49.0]; // A1 / C2 / D2 / G1
const ARP_NOTES = [220.0, 261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66];
const LEAD_NOTES = [440.0, 0, 523.25, 0, 659.25, 587.33, 523.25, 392.0];
const PENTA_CHIME = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let musicGain = null;
  let sfxGain = null;
  let turbineOsc = null;
  let turbineFilter = null;
  let turbineGain = null;
  let noiseBuf = null;

  let muted = false;
  let rawVolume = 0.72;
  let paused = false;
  let stepIndex = 0;
  let stepAccum = 0;
  let disposed = false;

  function buildNoiseBuffer(audioCtx) {
    const len = audioCtx.sampleRate;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function applyMasterVolume() {
    if (!masterGain || !ctx) return;
    const target = (muted || paused) ? 0.0001 : Math.max(0.0001, rawVolume);
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
  }

  function unlock() {
    if (disposed) return;
    if (!ctx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      ctx = new AudioCtor();

      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      masterGain = ctx.createGain();
      masterGain.gain.value = (muted || paused) ? 0.0001 : rawVolume;

      musicGain = ctx.createGain();
      musicGain.gain.value = 0.42;

      sfxGain = ctx.createGain();
      sfxGain.gain.value = 0.78;

      musicGain.connect(compressor);
      sfxGain.connect(compressor);
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      noiseBuf = buildNoiseBuffer(ctx);

      // 常驻磁浮涡轮持续底鸣（航速与跃升平滑扫频）
      turbineOsc = ctx.createOscillator();
      turbineOsc.type = 'sawtooth';
      turbineOsc.frequency.value = 82;
      turbineFilter = ctx.createBiquadFilter();
      turbineFilter.type = 'bandpass';
      turbineFilter.frequency.value = 210;
      turbineFilter.Q.value = 3.2;
      turbineGain = ctx.createGain();
      turbineGain.gain.value = 0.0001;
      turbineOsc.connect(turbineFilter);
      turbineFilter.connect(turbineGain);
      turbineGain.connect(sfxGain);
      turbineOsc.start();
    }
    if (ctx.state === 'suspended' && !paused) {
      ctx.resume().catch(() => {});
    }
    applyMasterVolume();
  }

  function setMutedAndVolume(isMuted, vol) {
    muted = Boolean(isMuted);
    if (typeof vol === 'number' && Number.isFinite(vol) && vol > 0) {
      rawVolume = Math.max(0, Math.min(1, vol));
    }
    applyMasterVolume();
  }

  function setPaused(isPaused) {
    paused = Boolean(isPaused);
    if (!ctx) return;
    if (paused) {
      applyMasterVolume();
      if (ctx.state === 'running') ctx.suspend().catch(() => {});
    } else {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      applyMasterVolume();
    }
  }

  function scheduleMusicStep(now, zoneIdx, overdriveMix, mode) {
    const bar = Math.floor(stepIndex / 16) % BASS_NOTES.length;
    const sub = stepIndex % 16;
    const isPlaying = mode === 'playing';
    const musicLevel = isPlaying ? 1.0 : 0.42;

    // 1. 脉冲低音贝斯（128 BPM 8 分音符驱动）
    if (sub % 2 === 0) {
      const osc = ctx.createOscillator();
      const flt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(BASS_NOTES[bar] * (overdriveMix > 0.35 ? 1.0 : 1.0), now);
      flt.type = 'lowpass';
      const cut = 260 + zoneIdx * 120 + overdriveMix * 980;
      flt.frequency.setValueAtTime(cut * 1.9, now);
      flt.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.55), now + STEP_SEC * 1.8);
      flt.Q.value = 3.8;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.24 * musicLevel, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + STEP_SEC * 1.9);
      osc.connect(flt);
      flt.connect(g);
      g.connect(musicGain);
      osc.start(now);
      osc.stop(now + STEP_SEC * 1.95);
    }

    // 2. 复调 Synthwave 琶音（过载升八度、Zone 3 高能织体）
    if (isPlaying && (sub % 2 === 0 || zoneIdx >= 2 || overdriveMix > 0.3)) {
      const arpFreq = ARP_NOTES[(stepIndex + bar) % ARP_NOTES.length] * (overdriveMix > 0.25 ? 2.0 : 1.0);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = overdriveMix > 0.3 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(arpFreq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime((0.085 + overdriveMix * 0.045) * musicLevel, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + STEP_SEC * 1.5);
      osc.connect(g);
      g.connect(musicGain);
      osc.start(now);
      osc.stop(now + STEP_SEC * 1.55);
    }

    // 3. Zone 2+ 解锁主旋律高音层
    if (isPlaying && zoneIdx >= 1 && sub % 4 === 0) {
      const note = LEAD_NOTES[(Math.floor(stepIndex / 4) + bar) % LEAD_NOTES.length];
      if (note > 0) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(note * (overdriveMix > 0.4 ? 1.5 : 1.0), now);
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.value = 1400 + overdriveMix * 1600;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.055 * musicLevel, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + STEP_SEC * 3.4);
        osc.connect(flt);
        flt.connect(g);
        g.connect(musicGain);
        osc.start(now);
        osc.stop(now + STEP_SEC * 3.5);
      }
    }

    // 4. 电子底鼓（4/4 正拍）与柔化军鼓（2/4 拍）
    if (isPlaying && sub % 4 === 0) {
      const kick = ctx.createOscillator();
      const kg = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(132, now);
      kick.frequency.exponentialRampToValueAtTime(42, now + 0.11);
      kg.gain.setValueAtTime(0.32, now);
      kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      kick.connect(kg);
      kg.connect(musicGain);
      kick.start(now);
      kick.stop(now + 0.15);
    }
    if (isPlaying && (sub === 4 || sub === 12) && noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = 1850;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.11, now);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      src.connect(flt);
      flt.connect(sg);
      sg.connect(musicGain);
      src.start(now);
      src.stop(now + 0.13);
    }
  }

  function updateLoop(speedNorm, hoverY, zoneIdx, overdriveMix, mode, dt) {
    if (!ctx || ctx.state !== 'running' || paused || muted || disposed) return;
    const now = ctx.currentTime;

    // 连续涡轮扫频底鸣
    if (turbineOsc && turbineFilter && turbineGain) {
      const targetFreq = 78 + speedNorm * 92 + hoverY * 14 + overdriveMix * 55;
      turbineOsc.frequency.setTargetAtTime(targetFreq, now, 0.04);
      turbineFilter.frequency.setTargetAtTime(190 + speedNorm * 420 + overdriveMix * 540, now, 0.05);
      const tLevel = mode === 'gameover' ? 0.0001 : (mode === 'hangar' ? 0.025 : (0.055 + overdriveMix * 0.04));
      turbineGain.gain.setTargetAtTime(tLevel, now, 0.06);
    }

    if (mode === 'gameover') return;
    stepAccum += dt;
    let guard = 0;
    while (stepAccum >= STEP_SEC && guard < 3) {
      stepAccum -= STEP_SEC;
      scheduleMusicStep(now, zoneIdx, overdriveMix, mode);
      stepIndex += 1;
      guard += 1;
    }
  }

  function playTone(type, f0, f1, dur, gainPeak, dest = sfxGain) {
    if (!ctx || ctx.state !== 'running' || muted || paused) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(24, f0), now);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  function playNoiseBurst(centerFreq, qVal, dur, gainPeak) {
    if (!ctx || ctx.state !== 'running' || muted || paused || !noiseBuf) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(centerFreq, now);
    flt.Q.value = qVal;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainPeak, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(sfxGain);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  function triggerSfx(kind, param = 1) {
    if (!ctx || ctx.state !== 'running' || muted || paused || disposed) return;
    switch (kind) {
      case 'laneSwitch':
        playNoiseBurst(1600, 3.2, 0.075, 0.16);
        playTone('triangle', 320, 480, 0.07, 0.12);
        break;
      case 'jump':
        playTone('sine', 240, 680, 0.18, 0.22);
        playTone('triangle', 480, 960, 0.14, 0.11);
        break;
      case 'rampLaunch':
        playTone('sawtooth', 260, 1180, 0.32, 0.22);
        playTone('sine', 520, 1560, 0.28, 0.15);
        break;
      case 'slamStart':
        playTone('triangle', 460, 120, 0.14, 0.18);
        break;
      case 'slamImpact':
        playTone('sine', 145, 36, 0.28, 0.38);
        playNoiseBurst(420, 1.4, 0.22, 0.26);
        break;
      case 'nearMiss':
        playNoiseBurst(3400, 4.5, 0.16, 0.26);
        playTone('sawtooth', 920, 1680, 0.12, 0.16);
        break;
      case 'collectCrystal': {
        const idx = Math.max(0, Math.min(PENTA_CHIME.length - 1, (param || 1) - 1));
        const f = PENTA_CHIME[idx];
        playTone('sine', f, f * 1.02, 0.14, 0.20);
        playTone('triangle', f * 2, f * 2, 0.11, 0.09);
        break;
      }
      case 'collectShield':
        playTone('triangle', 440, 660, 0.22, 0.20);
        playTone('sine', 660, 880, 0.26, 0.18);
        break;
      case 'collectMagnet':
        playTone('sine', 360, 740, 0.22, 0.18);
        playTone('triangle', 540, 1080, 0.20, 0.12);
        break;
      case 'overdriveStart':
        playTone('sawtooth', 180, 920, 0.42, 0.28);
        playTone('sine', 440, 1760, 0.48, 0.22);
        playNoiseBurst(2200, 1.2, 0.35, 0.24);
        break;
      case 'overdriveSmash':
        playNoiseBurst(2600, 1.8, 0.16, 0.28);
        playTone('triangle', 680, 210, 0.15, 0.22);
        break;
      case 'shieldBreak':
        playTone('sawtooth', 260, 58, 0.32, 0.34);
        playNoiseBurst(1200, 1.5, 0.28, 0.30);
        break;
      case 'crash':
        playTone('sawtooth', 160, 32, 0.55, 0.40);
        playNoiseBurst(620, 0.9, 0.48, 0.36);
        break;
      default:
        break;
    }
  }

  function dispose() {
    disposed = true;
    if (turbineOsc) {
      try { turbineOsc.stop(); } catch { /* 忽略已停振 */ }
      turbineOsc = null;
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    unlock,
    setMutedAndVolume,
    setPaused,
    isMuted: () => muted,
    getRawVolume: () => rawVolume,
    updateLoop,
    triggerSfx,
    dispose,
  };
}
