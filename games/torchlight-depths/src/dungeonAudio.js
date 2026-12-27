/**
 * L3 零外部音频 WebAudio 暗黑地牢声景合成器
 * 职责边界：首次交互惰性解锁 AudioContext，挂 DynamicsCompressorNode 限幅防群战爆音；
 * 持续合成火把噼啪与石室幽风底噪；按仿真事件精准触发铁剑挥砍/击骨/黏液/爆燃/火盆/宝箱竖琴与下潜石门回响，
 * 完整响应平台 onAudioChange、onPause、onResume 与 pagehide 释放。
 */
import { clamp } from './tdConstants.js';

export function createDungeonAudio() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let noiseBuf = null;
  let windNode = null;
  let windGain = null;
  let muted = false;
  let masterVolume = 0.72;
  let paused = false;
  let crackleAccum = 0;

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended' && !paused) {
        ctx.resume().catch(() => {});
      }
      return true;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      ctx = new AudioCtx();
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      masterGain = ctx.createGain();
      masterGain.gain.value = muted || paused ? 0 : masterVolume;
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      // 预生成 2 秒白噪声缓存供火把噼啪、幽风、剑风与碎桶复用
      const len = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // 空旷石室低沉幽风持续底噪
      windNode = ctx.createBufferSource();
      windNode.buffer = noiseBuf;
      windNode.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 135;
      windFilter.Q.value = 2.6;
      windGain = ctx.createGain();
      windGain.gain.value = 0.055;
      windNode.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(masterGain);
      windNode.start();
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function applyGain() {
    if (!ctx || !masterGain) return;
    const target = muted || paused ? 0 : clamp(masterVolume, 0, 1);
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
  }

  function unlock() {
    ensureContext();
    applyGain();
  }

  function playNoiseBurst(dur, freq, q, gainVal, filterType = 'bandpass', freqEnd = freq) {
    if (!ctx || muted || paused || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);
    if (freqEnd !== freq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + dur);
    }
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainVal, now + Math.min(0.015, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(now, Math.random() * 1.4, dur + 0.02);
  }

  function playTone(type, freqStart, freqEnd, dur, gainVal, delay = 0) {
    if (!ctx || muted || paused || ctx.state !== 'running') return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainVal, now + Math.min(0.012, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function updateAmbient(dt) {
    if (!ctx || muted || paused || ctx.state !== 'running') return;
    crackleAccum += dt;
    if (crackleAccum >= 0.16 + Math.random() * 0.24) {
      crackleAccum = 0;
      playNoiseBurst(0.024, 1800 + Math.random() * 1600, 4.5, 0.032, 'highpass');
    }
  }

  function handleEvents(events) {
    if (!ctx || muted || paused || ctx.state !== 'running') return;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'slash') {
        const pitch = ev.stage === 3 ? 620 : ev.stage === 2 ? 780 : 700;
        playNoiseBurst(ev.stage === 3 ? 0.2 : 0.13, pitch, 1.8, 0.18, 'bandpass', 240);
        playTone('triangle', pitch * 0.55, 160, 0.11, 0.08);
      } else if (ev.type === 'hit' || ev.type === 'crit') {
        const boost = ev.type === 'crit' ? 1.4 : 1.0;
        if (ev.enemyKind === 'slime') {
          playTone('sine', 290, 120, 0.14, 0.14 * boost);
          playNoiseBurst(0.09, 650, 2.5, 0.1 * boost, 'bandpass', 320);
        } else if (ev.enemyKind === 'mage') {
          playTone('triangle', 540, 260, 0.16, 0.13 * boost);
        } else {
          // 骷髅骨头咔嚓打击声
          playNoiseBurst(0.06, 1500, 3.0, 0.16 * boost, 'bandpass', 420);
          playTone('square', 220, 75, 0.09, 0.1 * boost);
        }
      } else if (ev.type === 'dash') {
        playNoiseBurst(0.14, 520, 1.2, 0.12, 'lowpass', 180);
      } else if (ev.type === 'burst') {
        playNoiseBurst(0.55, 380, 0.9, 0.32, 'lowpass', 110);
        playTone('sawtooth', 165, 52, 0.42, 0.2);
        playTone('triangle', 520, 880, 0.3, 0.1, 0.04);
      } else if (ev.type === 'brazierLit') {
        playNoiseBurst(0.28, 720, 1.4, 0.16, 'bandpass', 260);
        playTone('sine', 330, 520, 0.22, 0.09);
      } else if (ev.type === 'propBreak') {
        playNoiseBurst(0.12, 920, 2.0, 0.14, 'bandpass', 280);
      } else if (ev.type === 'orbBreak') {
        playTone('sine', 780, 1240, 0.12, 0.11);
      } else if (ev.type === 'chestOpen') {
        // 宝箱开启暖金竖琴四音和弦
        const notes = [523.25, 659.25, 783.99, 987.77];
        notes.forEach((f, idx) => playTone('triangle', f, f, 0.55, 0.09, idx * 0.065));
      } else if (ev.type === 'upgradePick') {
        playTone('triangle', 440, 660, 0.24, 0.11);
        playTone('sine', 660, 880, 0.3, 0.09, 0.08);
      } else if (ev.type === 'descend') {
        // 下潜螺旋阶梯低沉石门回响
        playTone('sine', 96, 44, 0.72, 0.24);
        playNoiseBurst(0.65, 220, 1.1, 0.18, 'lowpass', 90);
      } else if (ev.type === 'potion') {
        playTone('sine', 420, 740, 0.18, 0.11);
      } else if (ev.type === 'heroHit') {
        playTone('sawtooth', 140, 58, 0.16, 0.18);
      }
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    applyGain();
  }

  function setMasterVolume(vol) {
    if (typeof vol === 'number' && Number.isFinite(vol)) {
      masterVolume = clamp(vol, 0, 1);
      applyGain();
    }
  }

  function setPaused(nextPaused) {
    paused = Boolean(nextPaused);
    applyGain();
    if (ctx) {
      if (paused && ctx.state === 'running') ctx.suspend().catch(() => {});
      else if (!paused && ctx.state === 'suspended') ctx.resume().catch(() => {});
    }
  }

  function dispose() {
    if (windNode) {
      try {
        windNode.stop();
      } catch {
        /* 已停止 */
      }
      windNode = null;
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    unlock,
    updateAmbient,
    handleEvents,
    setMuted,
    setMasterVolume,
    setPaused,
    isMuted: () => muted,
    dispose,
  };
}
