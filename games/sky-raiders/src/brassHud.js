/**
 * L3 3D 机库选机台、复古黄铜航空仪表 HUD 与窄屏触控交互层
 * 职责边界：缓存全部 DOM 节点零每帧重建；通过 [data-hud-interactive] 与 3D 旋镜严格互斥；
 * 边缘敌机红箭头自动避让四角 HUD 安全禁区，提示条自动避让锁定目标与爆炸焦点。
 */
import * as THREE from 'three';
import { clamp } from './skyMath.js';
import { PLANE_CONFIGS } from './aircraftFactory.js';

const MAX_EDGE_ARROWS = 8;

export function createBrassHud(mountEl, callbacks) {
  const {
    onSelectPlane,
    onLaunch,
    onRestart,
    onReturnHangar,
    onToggleAtmosphere,
    onToggleMute,
    onTogglePause,
    onTouchBarrelRoll,
    onTouchMissile,
  } = callbacks;

  const touchState = {
    roll: 0,
    pitch: 0,
    fire: false,
    boost: false,
  };

  mountEl.innerHTML = `
    <div id="sr-hangar-ui" class="sr-hangar-ui">
      <div class="sr-hangar-top">
        <div class="sr-brass-panel sr-title-card" data-hud-interactive="1">
          <div class="sr-title-kicker">SKY RAIDERS · BRASS BAY</div>
          <h1 class="sr-title-main">柴油朋克空战王牌</h1>
          <div class="sr-title-sub">择一螺旋桨战机出击 · 穿飞海蚀拱门 · 拆解钢铁飞艇《利维坦号》</div>
        </div>
        <div class="sr-hangar-tools" data-hud-interactive="1">
          <button id="sr-btn-atmo" class="sr-pill-btn" type="button">☀ 晴空海湾</button>
          <button id="sr-btn-mute" class="sr-pill-btn" type="button">🔊 音效</button>
        </div>
      </div>

      <div class="sr-hangar-bottom">
        <div id="sr-plane-cards" class="sr-plane-cards" data-hud-interactive="1"></div>
        <div class="sr-launch-box" data-hud-interactive="1">
          <button id="sr-btn-launch" class="sr-launch-btn" type="button">起飞出击 · LAUNCH</button>
          <div class="sr-brass-panel sr-hangar-hint">拖拽空白旋转机库 · WASD 飞行 · Shift 加力 · Space 桶滚 · 左键机炮 · 右键/K 飞弹</div>
        </div>
      </div>
    </div>

    <div id="sr-flight-ui" class="sr-flight-ui sr-hidden">
      <div class="sr-top-bar">
        <div class="sr-brass-panel sr-score-strip">
          <span id="sr-wave-badge" class="sr-wave-badge">WAVE 1</span>
          <span id="sr-score-num" class="sr-score-num">0</span>
          <span id="sr-combo-badge" class="sr-combo-badge sr-hidden">×2</span>
        </div>
        <div id="sr-boss-bar" class="sr-brass-panel sr-boss-bar sr-hidden">
          <div class="sr-boss-head">
            <span id="sr-boss-name">利维坦号 · 钢铁飞艇母舰</span>
            <span id="sr-boss-parts" class="sr-boss-parts">炮塔 4/4 · 涡轮 2/2 · 护盾开启</span>
          </div>
          <div class="sr-boss-track"><div id="sr-boss-fill" class="sr-boss-fill"></div></div>
        </div>
        <div id="sr-banner" class="sr-brass-panel sr-banner">WAVE 1 · 侦察蜂群来袭</div>
        <div id="sr-missile-alert" class="sr-missile-alert sr-hidden">⚠ MISSILE LOCK · 按 SPACE 桶滚甩脱</div>
      </div>

      <div class="sr-flight-actions" data-hud-interactive="1">
        <button id="sr-btn-atmo-f" class="sr-pill-btn" type="button">☀</button>
        <button id="sr-btn-mute-f" class="sr-pill-btn" type="button">🔊</button>
        <button id="sr-btn-pause-f" class="sr-pill-btn" type="button">⏸</button>
        <button id="sr-btn-hangar-f" class="sr-pill-btn" type="button">机库</button>
      </div>

      <div id="sr-reticle" class="sr-reticle"></div>
      <div id="sr-lock-box" class="sr-lock-box sr-hidden">
        <span id="sr-lock-label" class="sr-lock-label">LOCKING</span>
      </div>
      <div id="sr-edge-arrows" class="sr-edge-arrows"></div>
      <div id="sr-score-pop" class="sr-score-pop">ACE SHOT! +500</div>

      <div class="sr-brass-panel sr-gauge-bl">
        <div class="sr-readout-row">
          <div class="sr-readout-item">
            <span class="sr-label">SPD 空速</span>
            <span id="sr-spd-val" class="sr-val">185 kt</span>
          </div>
          <div class="sr-readout-item" style="text-align:right">
            <span class="sr-label">ALT 高度</span>
            <span id="sr-alt-val" class="sr-val">220 m</span>
          </div>
        </div>
        <div class="sr-bar-group">
          <div class="sr-bar-head"><span>机体结构</span><span id="sr-hp-text">100 / 100</span></div>
          <div class="sr-bar-track"><div id="sr-hp-fill" class="sr-bar-hp" style="width:100%"></div></div>
        </div>
      </div>

      <div class="sr-brass-panel sr-gauge-br">
        <div class="sr-bar-group" style="margin-top:0">
          <div class="sr-bar-head"><span>机炮热量</span><span id="sr-heat-text">0%</span></div>
          <div class="sr-bar-track"><div id="sr-heat-fill" class="sr-bar-heat" style="width:0%"></div></div>
        </div>
        <div class="sr-bar-group">
          <div class="sr-bar-head"><span>涡轮加力</span><span id="sr-boost-text">100%</span></div>
          <div class="sr-bar-track"><div id="sr-boost-fill" class="sr-bar-boost" style="width:100%"></div></div>
        </div>
        <div class="sr-missile-row">
          <span class="sr-label">红外飞弹<span class="sr-key-hint"> [K/右键]</span></span>
          <div id="sr-missile-pips" class="sr-missile-pips"></div>
        </div>
      </div>

      <div class="sr-touch-controls">
        <div id="sr-touch-pad" class="sr-touch-pad" data-hud-interactive="1">
          <div id="sr-touch-knob" class="sr-touch-knob"></div>
        </div>
        <div class="sr-touch-btns" data-hud-interactive="1">
          <button id="sr-tbtn-fire" class="sr-tbtn fire" type="button">机炮</button>
          <button id="sr-tbtn-missile" class="sr-tbtn" type="button">飞弹</button>
          <button id="sr-tbtn-roll" class="sr-tbtn" type="button">桶滚</button>
          <button id="sr-tbtn-boost" class="sr-tbtn" type="button">加力</button>
        </div>
      </div>
    </div>

    <div id="sr-debrief-modal" class="sr-modal-backdrop sr-hidden" data-hud-interactive="1">
      <div class="sr-brass-panel sr-debrief-card">
        <h2 id="sr-debrief-title" class="sr-debrief-title">海湾凯旋 · VICTORY</h2>
        <div id="sr-debrief-sub" class="sr-debrief-sub">钢铁飞艇《利维坦号》已凌空解体</div>
        <div class="sr-debrief-grid">
          <div class="sr-debrief-cell"><div class="sr-label">本局总分</div><div id="sr-d-score" class="sr-val">0</div></div>
          <div class="sr-debrief-cell"><div class="sr-label">历史最佳</div><div id="sr-d-best" class="sr-val">0</div></div>
          <div class="sr-debrief-cell"><div class="sr-label">击落敌机</div><div id="sr-d-kills" class="sr-val">0</div></div>
          <div class="sr-debrief-cell"><div class="sr-label">最高连击</div><div id="sr-d-combo" class="sr-val">×1</div></div>
        </div>
        <div class="sr-debrief-btns">
          <button id="sr-btn-replay" class="sr-launch-btn" style="padding:10px 20px;font-size:14px" type="button">一键再战</button>
          <button id="sr-btn-back-hangar" class="sr-pill-btn" type="button">回机库换机</button>
        </div>
      </div>
    </div>

    <div id="sr-pause-pill" class="sr-brass-panel sr-pause-pill sr-hidden">已暂停 · 可切换主题或预览机库</div>
  `;

  const hangarUi = mountEl.querySelector('#sr-hangar-ui');
  const flightUi = mountEl.querySelector('#sr-flight-ui');
  const debriefModal = mountEl.querySelector('#sr-debrief-modal');
  const pausePill = mountEl.querySelector('#sr-pause-pill');
  const planeCardsEl = mountEl.querySelector('#sr-plane-cards');
  const btnAtmo = mountEl.querySelector('#sr-btn-atmo');
  const btnMute = mountEl.querySelector('#sr-btn-mute');
  const btnAtmoF = mountEl.querySelector('#sr-btn-atmo-f');
  const btnMuteF = mountEl.querySelector('#sr-btn-mute-f');
  const btnPauseF = mountEl.querySelector('#sr-btn-pause-f');

  const waveBadge = mountEl.querySelector('#sr-wave-badge');
  const scoreNum = mountEl.querySelector('#sr-score-num');
  const comboBadge = mountEl.querySelector('#sr-combo-badge');
  const bossBar = mountEl.querySelector('#sr-boss-bar');
  const bossName = mountEl.querySelector('#sr-boss-name');
  const bossParts = mountEl.querySelector('#sr-boss-parts');
  const bossFill = mountEl.querySelector('#sr-boss-fill');
  const bannerEl = mountEl.querySelector('#sr-banner');
  const missileAlertEl = mountEl.querySelector('#sr-missile-alert');
  const lockBox = mountEl.querySelector('#sr-lock-box');
  const lockLabel = mountEl.querySelector('#sr-lock-label');
  const edgeArrowsEl = mountEl.querySelector('#sr-edge-arrows');
  const scorePopEl = mountEl.querySelector('#sr-score-pop');

  const spdVal = mountEl.querySelector('#sr-spd-val');
  const altVal = mountEl.querySelector('#sr-alt-val');
  const hpText = mountEl.querySelector('#sr-hp-text');
  const hpFill = mountEl.querySelector('#sr-hp-fill');
  const heatText = mountEl.querySelector('#sr-heat-text');
  const heatFill = mountEl.querySelector('#sr-heat-fill');
  const boostText = mountEl.querySelector('#sr-boost-text');
  const boostFill = mountEl.querySelector('#sr-boost-fill');
  const missilePipsEl = mountEl.querySelector('#sr-missile-pips');

  const debriefTitle = mountEl.querySelector('#sr-debrief-title');
  const debriefSub = mountEl.querySelector('#sr-debrief-sub');
  const dScore = mountEl.querySelector('#sr-d-score');
  const dBest = mountEl.querySelector('#sr-d-best');
  const dKills = mountEl.querySelector('#sr-d-kills');
  const dCombo = mountEl.querySelector('#sr-d-combo');

  const planeCardMap = new Map();
  const planeDotColors = { kestrel: '#d9382e', anvil: '#56743a', swallow: '#8fb4d2' };
  for (let i = 0; i < PLANE_CONFIGS.length; i++) {
    const cfg = PLANE_CONFIGS[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sr-brass-panel sr-plane-card';
    btn.dataset.planeId = cfg.id;
    btn.innerHTML = `
      <div class="sr-plane-head">
        <span class="sr-plane-name">${cfg.name}</span>
        <span class="sr-plane-dot" style="background:${planeDotColors[cfg.id]}"></span>
      </div>
      <div class="sr-plane-tag">${cfg.tagline}</div>
      <div class="sr-stat-list">
        <div class="sr-stat-row"><span>极速</span><div class="sr-stat-track"><div class="sr-stat-fill" style="width:${cfg.statBars.speed}%"></div></div></div>
        <div class="sr-stat-row"><span>火力</span><div class="sr-stat-track"><div class="sr-stat-fill" style="width:${cfg.statBars.firepower}%"></div></div></div>
        <div class="sr-stat-row"><span>机动</span><div class="sr-stat-track"><div class="sr-stat-fill" style="width:${cfg.statBars.agility}%"></div></div></div>
      </div>
    `;
    btn.addEventListener('click', () => onSelectPlane(cfg.id));
    planeCardsEl.appendChild(btn);
    planeCardMap.set(cfg.id, btn);
  }

  const edgeArrowNodes = [];
  for (let i = 0; i < MAX_EDGE_ARROWS; i++) {
    const el = document.createElement('div');
    el.className = 'sr-edge-arrow sr-hidden';
    edgeArrowsEl.appendChild(el);
    edgeArrowNodes.push(el);
  }

  const pipNodes = [];
  for (let i = 0; i < 8; i++) {
    const pip = document.createElement('div');
    pip.className = 'sr-pip';
    missilePipsEl.appendChild(pip);
    pipNodes.push(pip);
  }

  mountEl.querySelector('#sr-btn-launch').addEventListener('click', () => onLaunch());
  mountEl.querySelector('#sr-btn-replay').addEventListener('click', () => onRestart());
  mountEl.querySelector('#sr-btn-back-hangar').addEventListener('click', () => onReturnHangar());
  mountEl.querySelector('#sr-btn-hangar-f').addEventListener('click', () => onReturnHangar());
  btnAtmo.addEventListener('click', () => onToggleAtmosphere());
  btnAtmoF.addEventListener('click', () => onToggleAtmosphere());
  btnMute.addEventListener('click', () => onToggleMute());
  btnMuteF.addEventListener('click', () => onToggleMute());
  btnPauseF.addEventListener('click', () => onTogglePause());

  const touchPad = mountEl.querySelector('#sr-touch-pad');
  const touchKnob = mountEl.querySelector('#sr-touch-knob');
  let padPointerId = -1;
  touchPad.addEventListener('pointerdown', (e) => {
    padPointerId = e.pointerId;
    touchPad.setPointerCapture(e.pointerId);
    updatePad(e);
  });
  touchPad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== padPointerId) return;
    updatePad(e);
  });
  const resetPad = (e) => {
    if (e.pointerId !== padPointerId) return;
    padPointerId = -1;
    touchState.roll = 0;
    touchState.pitch = 0;
    touchKnob.style.transform = 'translate(0px, 0px)';
  };
  touchPad.addEventListener('pointerup', resetPad);
  touchPad.addEventListener('pointercancel', resetPad);

  function updatePad(e) {
    const rect = touchPad.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.32;
    const dx = clamp((e.clientX - cx) / maxR, -1, 1);
    const dy = clamp((e.clientY - cy) / maxR, -1, 1);
    touchState.roll = dx;
    touchState.pitch = -dy;
    touchKnob.style.transform = `translate(${(dx * maxR).toFixed(1)}px, ${(dy * maxR).toFixed(1)}px)`;
  }

  const bindHold = (selector, key) => {
    const btn = mountEl.querySelector(selector);
    btn.addEventListener('pointerdown', () => { touchState[key] = true; });
    btn.addEventListener('pointerup', () => { touchState[key] = false; });
    btn.addEventListener('pointerleave', () => { touchState[key] = false; });
    btn.addEventListener('pointercancel', () => { touchState[key] = false; });
  };
  bindHold('#sr-tbtn-fire', 'fire');
  bindHold('#sr-tbtn-boost', 'boost');
  mountEl.querySelector('#sr-tbtn-roll').addEventListener('pointerdown', () => onTouchBarrelRoll());
  mountEl.querySelector('#sr-tbtn-missile').addEventListener('pointerdown', () => onTouchMissile());

  let bannerTimer = 0;
  let scorePopTimer = 0;
  const _proj = new THREE.Vector3();

  function resetTouchInput() {
    padPointerId = -1;
    touchState.roll = 0;
    touchState.pitch = 0;
    touchState.fire = false;
    touchState.boost = false;
    touchKnob.style.transform = 'translate(0px, 0px)';
  }

  function setMode(mode) {
    hangarUi.classList.toggle('sr-hidden', mode !== 'hangar');
    flightUi.classList.toggle('sr-hidden', mode !== 'flight');
    debriefModal.classList.toggle('sr-hidden', mode !== 'victory' && mode !== 'defeat');
  }

  function setSelectedPlane(planeId) {
    for (const [id, el] of planeCardMap.entries()) {
      el.classList.toggle('active', id === planeId);
    }
  }

  function setAtmosphereLabel(mode) {
    const isDusk = mode === 'dusk';
    btnAtmo.textContent = isDusk ? '🌅 黄昏红霞' : '☀ 晴空海湾';
    btnAtmoF.textContent = isDusk ? '🌅' : '☀';
  }

  function setAudioMuted(muted) {
    btnMute.textContent = muted ? '🔇 静音' : '🔊 音效';
    btnMuteF.textContent = muted ? '🔇' : '🔊';
  }

  function setPaused(paused) {
    pausePill.classList.toggle('sr-hidden', !paused);
    btnPauseF.textContent = paused ? '▶' : '⏸';
  }

  function setTheme(theme) {
    const valid = theme === 'dark' || theme === 'warm_beige' ? theme : 'light';
    document.body.dataset.theme = valid;
  }

  function setPureOverlayHidden(hidden) {
    mountEl.style.visibility = hidden ? 'hidden' : 'visible';
  }

  function showBanner(text, duration = 2.6) {
    bannerEl.textContent = text;
    bannerEl.classList.add('show');
    bannerTimer = duration;
  }

  function showScorePop(text, duration = 1.2) {
    scorePopEl.textContent = text;
    scorePopEl.classList.add('show');
    scorePopTimer = duration;
  }

  function clearTransientOverlays() {
    bannerTimer = 0;
    scorePopTimer = 0;
    bannerEl.classList.remove('show');
    bannerEl.textContent = '';
    scorePopEl.classList.remove('show');
    scorePopEl.textContent = '';
    missileAlertEl.classList.add('sr-hidden');
    lockBox.classList.add('sr-hidden');
    for (let i = 0; i < MAX_EDGE_ARROWS; i++) {
      edgeArrowNodes[i].classList.add('sr-hidden');
    }
  }

  function showDebrief(isVictory, stats) {
    debriefTitle.textContent = isVictory ? '海湾凯旋 · VICTORY' : '战机受损 · MISSION FAILED';
    debriefSub.textContent = isVictory
      ? '钢铁飞艇《利维坦号》凌空解体，黄铜海湾重归澄澈晴空！'
      : '敌方火力密集，可更换重甲战机或善用桶滚再次出击！';
    dScore.textContent = String(stats.score);
    dBest.textContent = String(stats.bestScore);
    dKills.textContent = String(stats.kills);
    dCombo.textContent = `×${stats.maxCombo}`;
    setMode(isVictory ? 'victory' : 'defeat');
  }

  function updateFlightHud(dt, data) {
    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer <= 0) bannerEl.classList.remove('show');
    }
    if (scorePopTimer > 0) {
      scorePopTimer -= dt;
      if (scorePopTimer <= 0) scorePopEl.classList.remove('show');
    }

    const { flightState, gunState, combatState, bossStatus, targets, incomingMissile, camera, viewW, viewH } = data;
    waveBadge.textContent = combatState.wave >= 4 ? 'BOSS' : `WAVE ${combatState.wave}`;
    scoreNum.textContent = String(combatState.score);
    comboBadge.classList.toggle('sr-hidden', combatState.combo <= 1);
    comboBadge.textContent = `×${combatState.combo}`;

    bossBar.classList.toggle('sr-hidden', !bossStatus.active);
    if (bossStatus.active) {
      bossName.textContent = bossStatus.name;
      bossParts.textContent = bossStatus.shielded
        ? `炮塔 ${bossStatus.turretsAlive}/4 · 涡轮 ${bossStatus.enginesAlive}/2 · 护盾开启`
        : '护盾已破 · 集中火力直捣主舰桥！';
      bossFill.style.width = `${Math.round(bossStatus.hpRatio * 100)}%`;
    }

    missileAlertEl.classList.toggle('sr-hidden', !incomingMissile);

    spdVal.textContent = `${Math.round(flightState.speed * 4.8)} kt`;
    altVal.textContent = `${Math.round(flightState.pos.y * 8.5)} m`;
    const hpPct = clamp(flightState.hp / Math.max(1, flightState.maxHp), 0, 1);
    hpText.textContent = `${Math.ceil(flightState.hp)} / ${flightState.maxHp}`;
    hpFill.style.width = `${Math.round(hpPct * 100)}%`;

    const heatPct = Math.round(clamp(gunState.heat, 0, 1) * 100);
    heatText.textContent = gunState.overheated ? '过热!' : `${heatPct}%`;
    heatFill.style.width = `${heatPct}%`;

    const boostPct = Math.round(clamp(flightState.boostEnergy, 0, 1) * 100);
    boostText.textContent = `${boostPct}%`;
    boostFill.style.width = `${boostPct}%`;

    for (let i = 0; i < pipNodes.length; i++) {
      pipNodes[i].classList.toggle('sr-hidden', i >= gunState.maxMissiles);
      pipNodes[i].classList.toggle('ready', i < gunState.missilesLeft);
    }

    // 投影红外锁定框，并与波次横幅/加分提示做屏幕碰撞避让
    let lockScreenY = -1;
    const lt = combatState.lockTarget;
    if (lt && camera && combatState.lockSuppressTimer <= 0) {
      _proj.copy(lt.pos).project(camera);
      if (_proj.z < 1.0) {
        const sx = (_proj.x * 0.5 + 0.5) * viewW;
        const sy = (-_proj.y * 0.5 + 0.5) * viewH;
        lockScreenY = sy;
        lockBox.classList.remove('sr-hidden');
        lockBox.classList.toggle('locked', combatState.locked);
        lockBox.style.left = `${clamp(sx, 36, viewW - 36).toFixed(1)}px`;
        lockBox.style.top = `${clamp(sy, 90, viewH - 90).toFixed(1)}px`;
        const boxSz = Math.round(72 - combatState.lockProgress * 18);
        lockBox.style.width = `${boxSz}px`;
        lockBox.style.height = `${boxSz}px`;
        lockBox.style.marginLeft = `${-boxSz * 0.5}px`;
        lockBox.style.marginTop = `${-boxSz * 0.5}px`;
        lockLabel.textContent = combatState.locked ? `LOCKED · ${lt.label}` : `LOCK ${Math.round(combatState.lockProgress * 100)}%`;
      } else {
        lockBox.classList.add('sr-hidden');
      }
    } else {
      lockBox.classList.add('sr-hidden');
    }

    // 加分飘字固定置于顶栏正下方宽松空域，避开中屏目标与敌机剪影
    if (lockScreenY > 0 && Math.abs(lockScreenY - viewH * 0.15) < 62) {
      scorePopEl.style.top = '10.5%';
    } else {
      scorePopEl.style.top = '15%';
    }

    // 屏幕边缘醒目红箭头：内缩 68px 并避开四角与顶部 HUD 按钮禁区
    let arrowUsed = 0;
    if (targets && camera) {
      const padX = viewW <= 680 ? 34 : 68;
      const topSafe = viewW <= 680 ? 148 : 112;
      const botSafe = viewW <= 680 ? 210 : 170;
      const cx = viewW * 0.5;
      const cy = viewH * 0.5;

      for (let i = 0; i < targets.length && arrowUsed < MAX_EDGE_ARROWS; i++) {
        const t = targets[i];
        _proj.copy(t.pos).project(camera);
        const behind = _proj.z > 1.0;
        const offScreen = behind || Math.abs(_proj.x) > 0.9 || Math.abs(_proj.y) > 0.9;
        if (!offScreen) continue;
        let dx = _proj.x;
        let dy = -_proj.y;
        if (behind) {
          dx = -dx;
          dy = -dy;
        }
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        const rx = cx - padX;
        const ry = Math.min(cy - topSafe, viewH - botSafe - cy);
        const scale = Math.min(rx / Math.max(0.05, Math.abs(dx)), Math.max(40, ry) / Math.max(0.05, Math.abs(dy)));
        const ex = clamp(cx + dx * scale, padX, viewW - padX);
        const ey = clamp(cy + dy * scale, topSafe, viewH - botSafe);
        const angleRad = Math.atan2(dy, dx) + Math.PI * 0.5;

        const el = edgeArrowNodes[arrowUsed++];
        el.classList.remove('sr-hidden');
        el.style.left = `${ex.toFixed(1)}px`;
        el.style.top = `${ey.toFixed(1)}px`;
        el.style.transform = `rotate(${angleRad.toFixed(2)}rad)`;
      }
    }
    for (let i = arrowUsed; i < MAX_EDGE_ARROWS; i++) {
      edgeArrowNodes[i].classList.add('sr-hidden');
    }
  }

  return {
    touchState,
    resetTouchInput,
    setMode,
    setSelectedPlane,
    setAtmosphereLabel,
    setAudioMuted,
    setPaused,
    setTheme,
    setPureOverlayHidden,
    showBanner,
    showScorePop,
    clearTransientOverlays,
    showDebrief,
    updateFlightHud,
  };
}
