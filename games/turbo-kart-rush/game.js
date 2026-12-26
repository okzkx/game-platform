/**
 * L4 超级卡丁车大奖赛（Turbo Kart Rush）应用主编排入口
 * 当前阶段（8.1.1）：双立体样条赛道、常驻光源、显示空间晴空/星夜与离线渲染底座验证入口。
 */
import * as THREE from 'three';
import { createProceduralTextures } from './src/proceduralTextures.js';
import { createStageAndPost } from './src/stageAndPost.js';
import { createTrackWorld } from './src/trackBuilder.js';

const container = document.getElementById('canvas-wrap');
const stage = createStageAndPost(container);
const texBundle = createProceduralTextures(stage.renderer.capabilities.getMaxAnisotropy());
const trackWorld = createTrackWorld(texBundle.textures);
stage.scene.add(trackWorld.group);

let activeTrackId = 'palm_cove';
stage.setTrackMood(activeTrackId);
trackWorld.setActiveTrack(activeTrackId);

// 临时占位巡航标架，用于 8.1.1 赛道接缝与晴空/夜景底座实跑巡检
const p = new THREE.Vector3();
const t = new THREE.Vector3();
const n = new THREE.Vector3();
const r = new THREE.Vector3();
let previewS = 0.0;
let lastNow = performance.now();
let elapsed = 0;

stage.warmupPipeline(trackWorld.warmupObjects);

// 绑定选车台赛道按钮以便立即实测双赛道秒切零卡顿
document.querySelectorAll('.track-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    activeTrackId = btn.dataset.track || 'palm_cove';
    trackWorld.setActiveTrack(activeTrackId);
    stage.setTrackMood(activeTrackId);
    document.querySelectorAll('.track-pill').forEach((el) => {
      el.classList.toggle('active', el === btn);
    });
  });
});

function onResize() {
  stage.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
}
window.addEventListener('resize', onResize);

let rafId = 0;
function tick(now) {
  rafId = window.requestAnimationFrame(tick);
  const dt = Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  elapsed += dt;
  previewS = (previewS + dt * 0.032) % 1;

  trackWorld.sampleFrameAtS(previewS, p, t, n, r);
  trackWorld.updateDynamicTrack(dt, elapsed);
  const anchors = trackWorld.getNearestLightAnchors(p);
  stage.updateDynamicLights(p, t, anchors, false);
  stage.updateCamera(dt, {
    mode: 'racing',
    camViewIndex: 0,
    pos: p,
    forward: t,
    right: r,
    up: n,
    speedRatio: 0.65,
    elapsed,
    snap: elapsed < 0.05,
  });
  stage.renderFrame(dt, elapsed);
}
rafId = window.requestAnimationFrame(tick);

window.addEventListener('pagehide', () => {
  window.cancelAnimationFrame(rafId);
  window.removeEventListener('resize', onResize);
  trackWorld.dispose();
  texBundle.dispose();
  stage.dispose();
});
