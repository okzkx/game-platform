/**
 * L4 禅意锦鲤庭院主编排入口
 * 职责边界：组装 L0–L3 全模块、驱动 1/120s 固定子步、帧级消费竹筒敲石与水庭音效事件、
 * 管理三级指针分区隔离、暂停态按需刷新、带宿主三主题保护的版本化存档与 GP_GAME_SDK v1 全钩子闭环。
 */
import { installAutotestHook } from './src/autotestHook.js';
import { createGardenLife } from './src/gardenLife.js';
import { createKoiSchool } from './src/koiSchool.js';
import { createOrbitCamera } from './src/orbitCamera.js';
import { createPondGarden } from './src/pondGarden.js';
import { FIXED_DT, pondRho } from './src/pondMath.js';
import { createRippleField } from './src/rippleField.js';
import { createStageLighting } from './src/stageLighting.js';
import { createZenAudio } from './src/zenAudio.js';
import { createZenHud } from './src/zenHud.js';

const SAVE_SCHEMA_VERSION = 1;
const sdk = typeof window !== 'undefined' ? window.GamePlatform : null;

const wrap = document.getElementById('canvas-wrap');
const orbit = createOrbitCamera(window.innerWidth / Math.max(1, window.innerHeight));
const stage = createStageLighting(wrap, orbit.camera);
const ripples = createRippleField();
const garden = createPondGarden(ripples.texture, stage.renderer.capabilities.getMaxAnisotropy());
const koiSchool = createKoiSchool(
  garden.sharedCausticUniforms,
  stage.renderer.capabilities.getMaxAnisotropy(),
);
const life = createGardenLife(garden.glowTex);
const audio = createZenAudio();

stage.scene.add(garden.group);
stage.scene.add(koiSchool.group);
stage.scene.add(life.group);

let hostTheme = (sdk && typeof sdk.getTheme === 'function' ? sdk.getTheme() : 'light') || 'light';
let activeTool = 'feed';
let pureMode = false;
let userPaused = false;
let hostPaused = Boolean(sdk && typeof sdk.isPaused === 'function' && sdk.isPaused());
let totalFeeds = 0;
let totalLanterns = 0;
let bestHarmonyScore = 0;
let dirtyRender = true;
let weatherTransitionLeft = 0;
let saveTimerId = 0;
let lastScoreSubmitted = 0;
let savedWeatherPref = null;
let userChangedWeather = false;

/** 按平台三主题映射默认禅意天气（确保深色主题不开出刺眼白屏） */
function defaultWeatherForTheme(theme) {
  if (theme === 'dark') return 3; // 细雨夜庭
  if (theme === 'warm_beige') return 1; // 朝雾禅庭
  return 0; // 晴日流金
}

function isPausedNow() {
  return userPaused || hostPaused;
}

function currentHarmonyScore() {
  return totalFeeds * 25 + totalLanterns * 40;
}

function scheduleSaveState() {
  if (!sdk || typeof sdk.saveState !== 'function') return;
  if (saveTimerId) window.clearTimeout(saveTimerId);
  saveTimerId = window.setTimeout(() => {
    saveTimerId = 0;
    const score = currentHarmonyScore();
    if (score > bestHarmonyScore) bestHarmonyScore = score;
    sdk
      .saveState({
        v: SAVE_SCHEMA_VERSION,
        weatherIdx: stage.getWeatherIndex(),
        savedTheme: hostTheme,
        activeTool,
        localMuted: audio.isLocalMuted(),
        totalFeeds,
        totalLanterns,
        bestHarmonyScore,
      })
      .catch(() => {});
  }, 450);
}

function maybeSubmitHarmonyScore() {
  const score = currentHarmonyScore();
  if (score > bestHarmonyScore) bestHarmonyScore = score;
  if (sdk && typeof sdk.submitScore === 'function' && score >= lastScoreSubmitted + 100) {
    lastScoreSubmitted = score;
    sdk
      .submitScore(score, `投喂 ${totalFeeds} · 水灯 ${totalLanterns}`, {
        feeds: totalFeeds,
        lanterns: totalLanterns,
        weather: stage.curWeather.id,
      })
      .catch(() => {});
  }
}

const hud = createZenHud({
  onWeatherSelect(idx) {
    audio.unlock();
    userChangedWeather = true;
    stage.setWeatherTarget(idx, false);
    hud.setWeatherUI(idx);
    if (idx === 1) ripples.calmWaves(0.55);
    weatherTransitionLeft = 1.6;
    dirtyRender = true;
    scheduleSaveState();
  },
  onToolSelect(toolId) {
    audio.unlock();
    activeTool = toolId;
    hud.setToolUI(toolId);
    scheduleSaveState();
  },
  onTogglePure(nextVal) {
    pureMode = typeof nextVal === 'boolean' ? nextVal : !pureMode;
    hud.setPureModeUI(pureMode);
    dirtyRender = true;
  },
  onToggleAudio() {
    audio.unlock();
    const nextMuted = !audio.isLocalMuted();
    audio.setAudioState({ local: nextMuted });
    hud.setAudioUI(audio.isMuted());
    scheduleSaveState();
  },
  onTogglePause() {
    userPaused = !userPaused;
    hud.setPausedUI(userPaused);
    if (isPausedNow()) audio.suspend();
    else audio.resume();
    dirtyRender = true;
  },
  onResetCamera() {
    orbit.resetPose(false);
    dirtyRender = true;
  },
});

// 初始化主题与默认天气
const initWeather = defaultWeatherForTheme(hostTheme);
stage.setWeatherTarget(initWeather, true);
hud.setThemeUI(hostTheme);
hud.setWeatherUI(initWeather);
hud.setToolUI(activeTool);
hud.setAudioUI(audio.isMuted());
hud.syncStats(totalFeeds, totalLanterns);

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  orbit.resize(w, h);
  stage.resize(w, h);
  dirtyRender = true;
}
window.addEventListener('resize', handleResize);
handleResize();

// 启动前一次性全管线 PSO 预热（含竹筒倾水柱、鱼食、水花、水灯、雨丝与焦散层）
stage.warmupPipeline([...garden.warmupObjects, ...life.warmupObjects]);

/** 重置整个水庭并令波纹泄能归零（用于平台重开按钮与确定性验收） */
function resetWorld() {
  ripples.reset();
  koiSchool.reset();
  life.reset();
  orbit.resetPose(true);
  dirtyRender = true;
}

/** 固定子步核心推进（正常主循环与确定性验收钩子共用，杜绝逻辑分叉） */
let elapsed = 0;
function handleGardenEvent(ev) {
  if (!ev) return;
  if (ev.type === 'shishi_knock') {
    audio.playBambooKnock(ev.offsetSec || 0);
  } else if (ev.type === 'shishi_pour') {
    audio.playWaterSlap(0.75);
  }
}

function onKoiConsumeFood(foodIdx) {
  if (life.consumeFood(foodIdx)) {
    audio.playKoiGulp();
  }
}

function onKoiSurfaceRipple(x, z, r, str, foam) {
  ripples.injectDrop(x, z, r, str, foam);
}

function stepSimulationFixed(fixedDt) {
  elapsed += fixedDt;
  ripples.stepFixed(fixedDt);
  life.stepFixed(fixedDt, stage.curWeather, ripples, handleGardenEvent);
  koiSchool.stepFixed(fixedDt, elapsed, life.foodItems, onKoiConsumeFood, onKoiSurfaceRipple);
}

function syncAndRender(renderDt, forceShadow = false) {
  ripples.updateFoamAndUpload(renderDt);
  koiSchool.syncVisuals();
  orbit.update(renderDt, forceShadow && renderDt === 0);
  stage.updateWeather(renderDt, elapsed, forceShadow && renderDt === 0);
  life.syncVisuals(renderDt, elapsed, stage.curWeather, ripples, stage, orbit.camera);
  garden.sync(elapsed, stage.curWeather, life.activeLanterns);
  stage.renderFrame(renderDt, forceShadow);
}

// ========== 三级指针分区隔离与快捷键 ==========
let pointerMode = 'none';
let activePointerId = -1;
let lastPtrX = 0;
let lastPtrY = 0;
let lastWaterHitX = 0;
let lastWaterHitZ = 0;
let lastTapAt = 0;
let lastTapX = 0;
let lastTapZ = 0;
const hitPos = { x: 0, y: 0, z: 0 };
const ndcOut = { x: 0, y: 0 };

function clientToNdc(ev) {
  const rect = wrap.getBoundingClientRect();
  ndcOut.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  ndcOut.y = -(((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
  return ndcOut;
}

function onPointerDown(ev) {
  if (ev.button > 2) return; // 忽略鼠标侧键，防止误触发左键池面互动
  if (ev.target && ev.target.closest && ev.target.closest('[data-hud-interactive]')) return;
  audio.unlock();
  activePointerId = ev.pointerId;
  lastPtrX = ev.clientX;
  lastPtrY = ev.clientY;
  wrap.setPointerCapture(ev.pointerId);

  if (ev.button === 2 || ev.button === 1 || isPausedNow()) {
    pointerMode = 'orbit';
    return;
  }

  const ndc = clientToNdc(ev);
  if (garden.raycastWaterPlane(ndc.x, ndc.y, orbit.camera, hitPos) && pondRho(hitPos.x, hitPos.z) <= 1.02) {
    pointerMode = 'pond_tool';
    lastWaterHitX = hitPos.x;
    lastWaterHitZ = hitPos.z;

    const nowMs = performance.now();
    const isDoubleTap =
      nowMs - lastTapAt < 340 && Math.hypot(hitPos.x - lastTapX, hitPos.z - lastTapZ) < 1.1;
    lastTapAt = isDoubleTap ? 0 : nowMs;
    lastTapX = hitPos.x;
    lastTapZ = hitPos.z;

    if (isDoubleTap) {
      ripples.injectDrop(hitPos.x, hitPos.z, 0.42, -2.55, 0.85);
      life.spawnSplash(hitPos.x, hitPos.z, 1.15);
      koiSchool.startleAt(hitPos.x, hitPos.z, 3.3);
      audio.playWaterSlap(1.0);
      return;
    }

    if (activeTool === 'feed') {
      life.spawnFoodCluster(hitPos.x, hitPos.z, ripples);
      audio.playWaterDrop();
      totalFeeds += 1;
      hud.syncStats(totalFeeds, totalLanterns);
      scheduleSaveState();
      maybeSubmitHarmonyScore();
    } else if (activeTool === 'lantern') {
      life.spawnFloatingLantern(hitPos.x, hitPos.z, ripples);
      audio.playLanternPlace();
      totalLanterns += 1;
      hud.syncStats(totalFeeds, totalLanterns);
      scheduleSaveState();
      maybeSubmitHarmonyScore();
    } else {
      ripples.injectDrop(hitPos.x, hitPos.z, 0.3, -1.4, 0.45);
      audio.playWaterDrop();
    }
  } else {
    pointerMode = 'orbit';
  }
}

function onPointerMove(ev) {
  if (ev.pointerId !== activePointerId) return;
  const dx = ev.clientX - lastPtrX;
  const dy = ev.clientY - lastPtrY;
  lastPtrX = ev.clientX;
  lastPtrY = ev.clientY;

  if (pointerMode === 'orbit') {
    orbit.rotateBy(dx, dy);
    dirtyRender = true;
  } else if (pointerMode === 'pond_tool' && !isPausedNow()) {
    const ndc = clientToNdc(ev);
    if (garden.raycastWaterPlane(ndc.x, ndc.y, orbit.camera, hitPos) && pondRho(hitPos.x, hitPos.z) <= 1.02) {
      const worldStep = Math.hypot(hitPos.x - lastWaterHitX, hitPos.z - lastWaterHitZ);
      lastWaterHitX = hitPos.x;
      lastWaterHitZ = hitPos.z;
      if (worldStep > 0.03) {
        const str = -Math.min(2.1, 0.55 + worldStep * 2.2);
        ripples.injectDrop(hitPos.x, hitPos.z, 0.24, str, 0.26);
        if (worldStep > 0.42) {
          koiSchool.startleAt(hitPos.x, hitPos.z, 2.7);
          audio.playWaterSlap(0.65);
        }
      }
    }
  }
}

function onPointerUp(ev) {
  if (ev.pointerId !== activePointerId) return;
  pointerMode = 'none';
  activePointerId = -1;
}

function onWheel(ev) {
  if (ev.target && ev.target.closest && ev.target.closest('[data-hud-interactive]')) return;
  ev.preventDefault();
  orbit.zoomBy(ev.deltaY);
  dirtyRender = true;
}

function onContextMenu(ev) {
  ev.preventDefault();
}

function onKeyDown(ev) {
  if (ev.key === 'F11') return; // 严守 F11 留给平台沉浸全屏
  if (hostPaused) return;
  audio.unlock();
  const k = ev.key.toLowerCase();
  if (k === 'h') {
    pureMode = !pureMode;
    hud.setPureModeUI(pureMode);
    dirtyRender = true;
  } else if (k === 'p') {
    userPaused = !userPaused;
    hud.setPausedUI(userPaused);
    if (isPausedNow()) audio.suspend();
    else audio.resume();
    dirtyRender = true;
  } else if (k === 'm') {
    const nextMuted = !audio.isLocalMuted();
    audio.setAudioState({ local: nextMuted });
    hud.setAudioUI(audio.isMuted());
    scheduleSaveState();
  } else if (k === 'r') {
    orbit.resetPose(false);
    dirtyRender = true;
  } else if (k >= '1' && k <= '4') {
    const idx = Number(k) - 1;
    userChangedWeather = true;
    stage.setWeatherTarget(idx, false);
    hud.setWeatherUI(idx);
    if (idx === 1) ripples.calmWaves(0.55);
    weatherTransitionLeft = 1.6;
    dirtyRender = true;
    scheduleSaveState();
  }
}

wrap.addEventListener('pointerdown', onPointerDown);
wrap.addEventListener('pointermove', onPointerMove);
wrap.addEventListener('pointerup', onPointerUp);
wrap.addEventListener('pointercancel', onPointerUp);
wrap.addEventListener('wheel', onWheel, { passive: false });
wrap.addEventListener('contextmenu', onContextMenu);
window.addEventListener('keydown', onKeyDown);

// ========== GP_GAME_SDK v1 全钩子闭环与版本化存档迁移 ==========
const sdkUnsubs = [];
if (sdk) {
  if (typeof sdk.isMuted === 'function' && typeof sdk.getRawVolume === 'function') {
    audio.setAudioState({ muted: sdk.isMuted(), volume: sdk.getRawVolume() });
    hud.setAudioUI(audio.isMuted());
  }

  if (typeof sdk.onPause === 'function') {
    sdkUnsubs.push(
      sdk.onPause(() => {
        hostPaused = true;
        audio.suspend();
      }),
    );
  }
  if (typeof sdk.onResume === 'function') {
    sdkUnsubs.push(
      sdk.onResume(() => {
        hostPaused = false;
        lastTime = performance.now();
        if (!userPaused) audio.resume();
        dirtyRender = true;
      }),
    );
  }
  if (typeof sdk.onRestart === 'function') {
    sdkUnsubs.push(
      sdk.onRestart(() => {
        userPaused = false;
        hud.setPausedUI(false);
        resetWorld();
        if (!hostPaused) audio.resume();
      }),
    );
  }
  if (typeof sdk.onAudioChange === 'function') {
    sdkUnsubs.push(
      sdk.onAudioChange(({ muted, rawVolume, volume }) => {
        audio.setAudioState({ muted, volume: typeof rawVolume === 'number' ? rawVolume : volume });
        hud.setAudioUI(audio.isMuted());
      }),
    );
  }
  if (typeof sdk.onThemeChange === 'function') {
    sdkUnsubs.push(
      sdk.onThemeChange((theme) => {
        hostTheme = theme || 'light';
        hud.setThemeUI(hostTheme);
        // 消除启动读档与异步下发主题竞态：玩家未手改且存档匹配新主题时恢复偏好天气
        let nextIdx = defaultWeatherForTheme(hostTheme);
        if (
          !userChangedWeather &&
          savedWeatherPref &&
          savedWeatherPref.v === SAVE_SCHEMA_VERSION &&
          savedWeatherPref.savedTheme === hostTheme &&
          typeof savedWeatherPref.weatherIdx === 'number'
        ) {
          nextIdx = savedWeatherPref.weatherIdx;
        }
        stage.setWeatherTarget(nextIdx, false);
        hud.setWeatherUI(nextIdx);
        weatherTransitionLeft = 1.6;
        dirtyRender = true;
      }),
    );
  }
  if (typeof sdk.loadState === 'function') {
    sdk
      .loadState()
      .then((raw) => {
        if (!raw || typeof raw !== 'object') return;
        if (typeof raw.totalFeeds === 'number') totalFeeds = Math.max(0, Math.floor(raw.totalFeeds));
        if (typeof raw.totalLanterns === 'number') totalLanterns = Math.max(0, Math.floor(raw.totalLanterns));
        if (typeof raw.bestHarmonyScore === 'number') bestHarmonyScore = Math.max(0, Math.floor(raw.bestHarmonyScore));
        lastScoreSubmitted = currentHarmonyScore();
        if (raw.activeTool === 'feed' || raw.activeTool === 'ripple' || raw.activeTool === 'lantern') {
          activeTool = raw.activeTool;
          hud.setToolUI(activeTool);
        }
        if (typeof raw.localMuted === 'boolean') {
          audio.setAudioState({ local: raw.localMuted });
          hud.setAudioUI(audio.isMuted());
        }
        if (raw.v === SAVE_SCHEMA_VERSION && typeof raw.weatherIdx === 'number') {
          savedWeatherPref = { v: raw.v, savedTheme: raw.savedTheme, weatherIdx: raw.weatherIdx };
          if (!userChangedWeather && raw.savedTheme === hostTheme) {
            stage.setWeatherTarget(raw.weatherIdx, true);
            hud.setWeatherUI(stage.getWeatherIndex());
          }
        }
        hud.syncStats(totalFeeds, totalLanterns);
        dirtyRender = true;
      })
      .catch(() => {});
  }
}

// 仅在 ?autotest=1 时挂载只读多视角确定性验收挂钩
if (new URLSearchParams(window.location.search).get('autotest') === '1') {
  installAutotestHook({
    orbit,
    stage,
    ripples,
    koiSchool,
    life,
    hud,
    resetWorld,
    stepSimulationFixed,
    syncAndRender,
    setRuntime({ weatherIdx, theme, pureMode: pm, paused, tool }) {
      if (typeof theme === 'string') {
        hostTheme = theme;
        hud.setThemeUI(theme);
      }
      if (typeof weatherIdx === 'number') {
        stage.setWeatherTarget(weatherIdx, true);
        hud.setWeatherUI(stage.getWeatherIndex());
      }
      if (typeof pm === 'boolean') {
        pureMode = pm;
        hud.setPureModeUI(pm);
      }
      if (typeof paused === 'boolean') {
        userPaused = paused;
        hud.setPausedUI(paused, true);
      }
      if (typeof tool === 'string') {
        activeTool = tool;
        hud.setToolUI(tool);
      }
    },
  });
}

// ========== 主循环与性能遥测上报 ==========
let lastTime = performance.now();
let accum = 0;
let rafId = 0;
let telFrames = 0;
let telAccumMs = 0;

function frame(now) {
  rafId = window.requestAnimationFrame(frame);
  const rawMs = Math.max(0.5, now - lastTime);
  const dt = Math.min(0.033, rawMs / 1000);
  lastTime = now;

  if (isPausedNow()) {
    if (dirtyRender || weatherTransitionLeft > 0) {
      const done = weatherTransitionLeft > 0 && weatherTransitionLeft - dt <= 0;
      weatherTransitionLeft = Math.max(0, weatherTransitionLeft - dt);
      const camMoving = orbit.update(dt, false);
      stage.updateWeather(dt, elapsed, done);
      life.syncVisuals(0, elapsed, stage.curWeather, ripples, stage, orbit.camera);
      garden.sync(elapsed, stage.curWeather, life.activeLanterns);
      stage.renderFrame(0, true);
      dirtyRender = pointerMode === 'orbit' || camMoving;
    }
    return;
  }

  accum += dt;
  let steps = 0;
  while (accum >= FIXED_DT && steps < 4) {
    stepSimulationFixed(FIXED_DT);
    accum -= FIXED_DT;
    steps += 1;
  }

  audio.updateAmbient(dt, stage.curWeather);
  syncAndRender(dt, false);

  telFrames += 1;
  telAccumMs += rawMs;
  if (telAccumMs >= 650) {
    if (sdk && typeof sdk.reportTelemetry === 'function') {
      const fps = Math.round((telFrames * 1000) / telAccumMs);
      const frameMs = Math.round((telAccumMs / Math.max(1, telFrames)) * 10) / 10;
      sdk.reportTelemetry({
        fps,
        frameMs,
        drawCalls: stage.renderer.info.render.calls,
      });
    }
    telFrames = 0;
    telAccumMs = 0;
  }
}
rafId = window.requestAnimationFrame(frame);

function disposeAll() {
  window.cancelAnimationFrame(rafId);
  if (saveTimerId) window.clearTimeout(saveTimerId);
  for (const unsub of sdkUnsubs) {
    try {
      unsub();
    } catch {
      // 忽略退场解绑异常
    }
  }
  window.removeEventListener('resize', handleResize);
  window.removeEventListener('keydown', onKeyDown);
  wrap.removeEventListener('pointerdown', onPointerDown);
  wrap.removeEventListener('pointermove', onPointerMove);
  wrap.removeEventListener('pointerup', onPointerUp);
  wrap.removeEventListener('pointercancel', onPointerUp);
  wrap.removeEventListener('wheel', onWheel);
  wrap.removeEventListener('contextmenu', onContextMenu);
  audio.dispose();
  hud.dispose();
  life.dispose();
  koiSchool.dispose();
  garden.dispose();
  ripples.dispose();
  stage.dispose();
}
window.addEventListener('pagehide', disposeAll, { once: true });
