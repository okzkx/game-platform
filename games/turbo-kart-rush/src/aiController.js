/**
 * L3 七名差异化智能 AI 车手控制器
 * 职责边界：依据前方曲率预判减速/小跳漂移、动态错位超车、避香蕉皮、择机抄沙滩近道与克制橡皮筋机制。
 */
import * as THREE from 'three';
import { clamp, signedWrapDelta, wrap01 } from './mathSpline.js';
import { KART_COUNT } from './kartPhysics.js';

/** 为 7 名 AI 分配独立赛道偏好线、激进度与发道具节奏 */
export function createAiController() {
  const profiles = Array.from({ length: KART_COUNT }, (_, idx) => ({
    baseLine: ((idx % 5) - 2) * 1.95, // 错位赛线 -3.9 .. +3.9
    skill: 0.94 + ((idx * 17) % 10) * 0.011,
    laneTimer: 0.6 + idx * 0.35,
    desiredLine: ((idx % 5) - 2) * 1.8,
    itemCooldown: 1.5 + idx * 0.4,
  }));

  const pTmp = new THREE.Vector3();
  const tTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();
  const rTmp = new THREE.Vector3();

  function reset() {
    for (let i = 0; i < KART_COUNT; i++) {
      profiles[i].laneTimer = 0.5 + i * 0.3;
      profiles[i].desiredLine = profiles[i].baseLine;
      profiles[i].itemCooldown = 1.8 + i * 0.45;
    }
  }

  /**
   * 计算全部 AI（或选车台演示航拍模式下连同 0 号车）的操控输入与道具释放意图
   * 仅将释放决策写入 out.useItem，不直接调用道具或特效层，保持严格模块解耦。
   */
  function computeInputs(dt, physics, trackWorld, activeBananas, inputsOut, includePlayerAuto = false) {
    const karts = physics.karts;
    const player = karts[0];
    const activeTrack = trackWorld.getActiveTrack();
    const shortcuts = activeTrack.spec.shortcuts;
    const bananas = activeBananas;

    const startIdx = includePlayerAuto ? 0 : 1;

    for (let i = startIdx; i < KART_COUNT; i++) {
      const k = karts[i];
      const prof = profiles[i];
      const out = inputsOut[i];
      out.useItem = false;

      prof.laneTimer -= dt;
      prof.itemCooldown = Math.max(0, prof.itemCooldown - dt);

      // 1. 克制橡皮筋机制（[0.93, 1.08]）：防止领先拉爆或落后脱节，保证 3 圈胶着缠斗
      if (!includePlayerAuto && !k.isPlayer) {
        const gapToPlayer = k.raceProgress - player.raceProgress;
        const band = clamp(1.0 - gapToPlayer * 0.32, 0.93, 1.08);
        k.rubberBandScale = band * prof.skill;
      } else {
        k.rubberBandScale = 1.0;
      }

      // 2. 前瞻 3% 弧长曲率，决定目标横向切弯线与是否进入漂移
      const lookS = wrap01(k.s + 0.028);
      const aheadCurv = trackWorld.sampleFrameAtS(lookS, pTmp, tTmp, nTmp, rTmp);
      const farCurv = trackWorld.sampleFrameAtS(wrap01(k.s + 0.052), pTmp, tTmp, nTmp, rTmp);

      if (prof.laneTimer <= 0) {
        prof.laneTimer = 1.1 + ((i * 37) % 10) * 0.14;
        prof.desiredLine = prof.baseLine + (Math.random() - 0.5) * 3.2;
      }

      let targetLat = prof.desiredLine;
      // 入弯前贴内侧弯心
      if (Math.abs(aheadCurv) > 0.008) {
        targetLat = Math.sign(aheadCurv) * 4.4;
      }

      // 持有蘑菇或无敌星时择机切入左侧内湾沙滩近道（side = -1）
      if (shortcuts.length > 0 && (k.heldItem === 'mushroom' || k.starTimer > 0 || k.boostKind === 'mushroom')) {
        const sc = shortcuts[0];
        if (k.s >= sc.sStart - 0.02 && k.s <= sc.sEnd - 0.01) {
          targetLat = sc.side * 12.2;
          if (k.heldItem === 'mushroom' && k.s >= sc.sStart) {
            out.useItem = true;
          }
        }
      }

      // 3. 避让前方香蕉皮与错位超车
      for (let b = 0; b < bananas.length; b++) {
        const bn = bananas[b];
        if (!bn.active) continue;
        const ds = signedWrapDelta(k.s, bn.s);
        if (ds > 0.003 && ds < 0.045 && Math.abs(bn.lateral - k.lateralOffset) < 2.2) {
          targetLat = bn.lateral > 0 ? -4.5 : 4.5;
          break;
        }
      }

      for (let j = 0; j < KART_COUNT; j++) {
        if (j === i) continue;
        const other = karts[j];
        const ds = signedWrapDelta(k.s, other.s);
        if (ds > 0.003 && ds < 0.025 && Math.abs(other.lateralOffset - k.lateralOffset) < 2.0) {
          targetLat = other.lateralOffset > 0 ? other.lateralOffset - 3.4 : other.lateralOffset + 3.4;
          break;
        }
      }

      const minBound = shortcuts.length > 0 && shortcuts[0].side < 0 ? -13.0 : -6.5;
      const maxBound = shortcuts.length > 0 && shortcuts[0].side > 0 ? 13.0 : 6.5;
      targetLat = clamp(targetLat, minBound, maxBound);

      const latErr = targetLat - k.lateralOffset;
      const steerCmd = clamp(latErr * 0.24 + aheadCurv * 24.0, -1, 1);

      // 大曲率弯道自动小跳入漂移（并在出弯变直时松手喷射）
      const sharpBend = Math.abs(aheadCurv) > 0.010 || Math.abs(farCurv) > 0.011;
      const shouldDrift = sharpBend && k.forwardSpeed > 32 && Math.abs(steerCmd) > 0.38 && k.driftChargeSec < 2.4;

      out.throttle = 1.0;
      out.brake = 0.0;
      out.steer = steerCmd;
      out.drift = shouldDrift;

      // 4. 智能道具释放决策
      if (k.heldItem && k.rouletteTimer <= 0 && prof.itemCooldown <= 0) {
        const item = k.heldItem;
        let fire = out.useItem;
        if (item === 'mushroom' || item === 'star' || item === 'lightning') {
          fire = true;
        } else if (item === 'banana') {
          for (let j = 0; j < KART_COUNT; j++) {
            if (j === i) continue;
            const behind = signedWrapDelta(karts[j].s, k.s);
            if (behind > 0.004 && behind < 0.032) {
              fire = true;
              break;
            }
          }
        } else if (item === 'red_shell' || item === 'green_shell') {
          for (let j = 0; j < KART_COUNT; j++) {
            if (j === i) continue;
            const ahead = signedWrapDelta(k.s, karts[j].s);
            if (ahead > 0.008 && ahead < 0.095) {
              fire = true;
              break;
            }
          }
        }
        if (fire) {
          out.useItem = true;
          prof.itemCooldown = 2.6;
        }
      }
    }
  }

  return {
    reset,
    computeInputs,
  };
}
