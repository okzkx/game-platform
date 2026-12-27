/**
 * L3 暗黑哥特金边 HUD、战争迷雾像素小地图、16 槽浮动伤害数字池与 412×844 触控操纵带
 * 职责边界：开屏零阻塞（无开始模态）；所有可点按钮标记 data-hud-interactive="true" 与画布瞄准攻击严格互斥；
 * 支持 light/dark/warm_beige 三主题与暂停态即时刷新；AI 模式下三选一浮卡不阻塞挂机演示。
 */
import * as THREE from 'three';
import { COMBAT_CFG, DUNGEON_DIMS, FOG, TILE, clamp } from './tdConstants.js';

const CORNER_SVG = `
  <svg class="td-corner-svg tl" viewBox="0 0 12 12" fill="none"><path d="M1 11V3C1 1.8 1.8 1 3 1H11" stroke="currentColor" stroke-width="1.6"/></svg>
  <svg class="td-corner-svg tr" viewBox="0 0 12 12" fill="none"><path d="M1 11V3C1 1.8 1.8 1 3 1H11" stroke="currentColor" stroke-width="1.6"/></svg>
  <svg class="td-corner-svg bl" viewBox="0 0 12 12" fill="none"><path d="M1 11V3C1 1.8 1.8 1 3 1H11" stroke="currentColor" stroke-width="1.6"/></svg>
  <svg class="td-corner-svg br" viewBox="0 0 12 12" fill="none"><path d="M1 11V3C1 1.8 1.8 1 3 1H11" stroke="currentColor" stroke-width="1.6"/></svg>
`;

const UPGRADE_LABELS = {
  torch_burn: '灼焰',
  wide_blade: '宽刃',
  gale_dash: '疾风',
  vamp_charm: '血符',
};

export function createGothicHud(rootEl, hudEl, callbacks = {}) {
  hudEl.innerHTML = `
    <div class="td-opening-banner visible" data-role="opening">
      <div class="td-opening-title">烛火深渊</div>
      <div class="td-opening-sub">TORCHLIGHT DEPTHS</div>
    </div>

    <div class="td-top-left td-gothic-box">
      ${CORNER_SVG}
      <div class="td-bar-row">
        <span class="td-bar-icon hp">♥</span>
        <div class="td-bar-track"><div class="td-bar-fill hp" data-role="hp-fill"></div></div>
        <span class="td-bar-val" data-role="hp-val">100/100</span>
      </div>
      <div class="td-bar-row">
        <span class="td-bar-icon st">⚡</span>
        <div class="td-bar-track"><div class="td-bar-fill stamina" data-role="st-fill"></div></div>
        <span class="td-bar-val" data-role="st-val">100</span>
      </div>
      <div class="td-skill-row">
        <button type="button" class="td-skill-chip ready" data-role="burst-btn" data-hud-interactive="true" title="火把爆燃冲击波（右键 / K）">
          <span>🔥 爆燃</span>
          <span class="td-skill-key" data-role="burst-cd">K</span>
        </button>
        <button type="button" class="td-skill-chip ready" data-role="potion-btn" data-hud-interactive="true" title="饮用生命药水（Q）">
          <span>🧪 <span data-role="pot-count">×2</span></span>
          <span class="td-skill-key">Q</span>
        </button>
      </div>
      <div class="td-upgrade-badges" data-role="upg-badges"></div>
    </div>

    <div class="td-top-center">
      <div class="td-status-strip td-gothic-box">
        <span class="td-depth-label" data-role="depth">DEPTH 01</span>
        <span class="td-stat-item"><span class="td-stat-dot">⚔</span><span data-role="kills">0</span></span>
        <span class="td-stat-item"><span class="td-stat-dot">◈</span><span data-role="gold">0</span></span>
      </div>
      <button type="button" class="td-mode-pill mode-auto" data-role="mode-pill" data-hud-interactive="true" title="按 Tab 锁定或切换 AI / 手动模式">
        <span class="td-mode-dot"></span>
        <span data-role="mode-text">✦ AUTO-PLAY · 按任意键接管</span>
        <span class="td-handback-bar" data-role="handback-bar"></span>
      </button>
    </div>

    <div class="td-top-right">
      <div class="td-minimap-frame td-gothic-box">
        ${CORNER_SVG}
        <canvas class="td-minimap-canvas" width="36" height="36" data-role="minimap"></canvas>
        <div class="td-minimap-caption">
          <span>战争迷雾</span>
          <span data-role="explore-pct">0%</span>
        </div>
      </div>
      <div class="td-icon-bar">
        <button type="button" class="td-icon-btn" data-role="audio-btn" data-hud-interactive="true" title="静音 / 恢复音效">🔊</button>
        <button type="button" class="td-icon-btn" data-role="lock-btn" data-hud-interactive="true" title="切换模式锁定（Tab）">⇄</button>
        <button type="button" class="td-icon-btn" data-role="restart-btn" data-hud-interactive="true" title="重开地牢（R）">↻</button>
      </div>
    </div>

    <div class="td-bottom-hint td-gothic-box">
      <b>WASD</b> 移动 · <b>左键/J</b> 三段剑气 · <b>Space</b> 翻滚 · <b>右键/K</b> 火把爆燃 · <b>Q</b> 药水 · <b>Tab</b> 模式
    </div>

    <div class="td-dmg-layer" data-role="dmg-layer"></div>

    <div class="td-upgrade-overlay" data-role="upg-overlay" data-hud-interactive="true">
      <div class="td-upgrade-header">
        <div class="td-upgrade-title">✦ 圣火恩赐 · 三选一强化 ✦</div>
        <div class="td-upgrade-sub" data-role="upg-sub">按 1 / 2 / 3 或点击卡片选择强化</div>
      </div>
      <div class="td-upgrade-grid" data-role="upg-grid"></div>
    </div>

    <div class="td-touch-zone" data-role="touch-zone">
      <div class="td-joystick" data-role="joystick" data-hud-interactive="true">
        <div class="td-joystick-knob" data-role="joy-knob"></div>
      </div>
      <div class="td-touch-actions">
        <button type="button" class="td-tbtn attack" data-role="touch-attack" data-hud-interactive="true">⚔<br/>挥砍</button>
        <button type="button" class="td-tbtn dash" data-role="touch-dash" data-hud-interactive="true">翻滚</button>
        <button type="button" class="td-tbtn burst" data-role="touch-burst" data-hud-interactive="true">爆燃</button>
        <button type="button" class="td-tbtn potion" data-role="touch-potion" data-hud-interactive="true">药水</button>
      </div>
    </div>
  `;

  const q = (role) => hudEl.querySelector(`[data-role="${role}"]`);
  const openingEl = q('opening');
  const hpFillEl = q('hp-fill');
  const hpValEl = q('hp-val');
  const stFillEl = q('st-fill');
  const stValEl = q('st-val');
  const burstBtnEl = q('burst-btn');
  const burstCdEl = q('burst-cd');
  const potionBtnEl = q('potion-btn');
  const potCountEl = q('pot-count');
  const upgBadgesEl = q('upg-badges');
  const depthEl = q('depth');
  const killsEl = q('kills');
  const goldEl = q('gold');
  const modePillEl = q('mode-pill');
  const modeTextEl = q('mode-text');
  const handbackBarEl = q('handback-bar');
  const minimapCanvas = q('minimap');
  const minimapCtx = minimapCanvas.getContext('2d');
  minimapCtx.imageSmoothingEnabled = false;
  const explorePctEl = q('explore-pct');
  const audioBtnEl = q('audio-btn');
  const lockBtnEl = q('lock-btn');
  const restartBtnEl = q('restart-btn');
  const dmgLayerEl = q('dmg-layer');
  const upgOverlayEl = q('upg-overlay');
  const upgSubEl = q('upg-sub');
  const upgGridEl = q('upg-grid');
  const joyEl = q('joystick');
  const joyKnobEl = q('joy-knob');

  // 预分配 16 槽浮动伤害数字池（热循环零 DOM 创建）
  const DMG_MAX = 16;
  const dmgPool = [];
  for (let i = 0; i < DMG_MAX; i++) {
    const el = document.createElement('div');
    el.className = 'td-dmg-item normal';
    dmgLayerEl.appendChild(el);
    dmgPool.push({ el, active: false, wx: 0, wy: 0, wz: 0, age: 0, life: 0.78 });
  }
  let dmgCursor = 0;

  // 触控摇杆与按钮状态
  const touchState = { moveX: 0, moveZ: 0, attack: false, dash: false, burst: false, potion: false };
  let joyPointerId = null;
  let joyOriginX = 0;
  let joyOriginY = 0;

  const onJoyDown = (e) => {
    e.stopPropagation();
    joyPointerId = e.pointerId;
    const rect = joyEl.getBoundingClientRect();
    joyOriginX = rect.left + rect.width * 0.5;
    joyOriginY = rect.top + rect.height * 0.5;
    joyEl.setPointerCapture(e.pointerId);
    updateJoy(e.clientX, e.clientY);
  };
  const onJoyMove = (e) => {
    if (e.pointerId !== joyPointerId) return;
    e.stopPropagation();
    updateJoy(e.clientX, e.clientY);
  };
  const onJoyUp = (e) => {
    if (e.pointerId !== joyPointerId) return;
    joyPointerId = null;
    touchState.moveX = 0;
    touchState.moveZ = 0;
    joyKnobEl.style.transform = 'translate(0px, 0px)';
  };
  function updateJoy(cx, cy) {
    const maxR = 38;
    const dx = cx - joyOriginX;
    const dy = cy - joyOriginY;
    const d = Math.hypot(dx, dy);
    const scale = d > maxR ? maxR / d : 1;
    const ox = dx * scale;
    const oy = dy * scale;
    joyKnobEl.style.transform = `translate(${ox.toFixed(1)}px, ${oy.toFixed(1)}px)`;
    // 将屏幕摇杆方向旋转 45° 对齐斜对角等距相机平面（屏幕右 = (+X,-Z)，屏幕下 = (+X,+Z)）
    const sx = ox / maxR;
    const sy = oy / maxR;
    const c45 = Math.SQRT1_2;
    touchState.moveX = (sx + sy) * c45;
    touchState.moveZ = (sy - sx) * c45;
  }

  joyEl.addEventListener('pointerdown', onJoyDown);
  joyEl.addEventListener('pointermove', onJoyMove);
  joyEl.addEventListener('pointerup', onJoyUp);
  joyEl.addEventListener('pointercancel', onJoyUp);

  const bindTouchAction = (role, key) => {
    const btn = q(role);
    if (!btn) return;
    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      touchState[key] = true;
    });
  };
  bindTouchAction('touch-attack', 'attack');
  bindTouchAction('touch-dash', 'dash');
  bindTouchAction('touch-burst', 'burst');
  bindTouchAction('touch-potion', 'potion');

  // 顶部与技能按钮回调（全部 stopPropagation，严格不串扰画布挥剑）
  const wireBtn = (el, fn) => {
    if (!el || !fn) return;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
  };
  wireBtn(modePillEl, callbacks.onToggleModeLock);
  wireBtn(lockBtnEl, callbacks.onToggleModeLock);
  wireBtn(audioBtnEl, callbacks.onToggleMute);
  wireBtn(restartBtnEl, callbacks.onRestart);
  wireBtn(burstBtnEl, () => {
    touchState.burst = true;
  });
  wireBtn(potionBtnEl, () => {
    touchState.potion = true;
  });

  // 肉鸽三选一卡片缓存（仅状态变化时重渲染）
  let renderedUpgradeKey = '';
  let lastBadgeKey = '';
  let openingFadeTimer = 3.2;
  const _proj = new THREE.Vector3();

  function setTheme(theme) {
    const t = theme === 'light' || theme === 'warm_beige' ? theme : 'dark';
    rootEl.setAttribute('data-theme', t);
  }

  function setAudioState(muted) {
    audioBtnEl.textContent = muted ? '🔇' : '🔊';
    audioBtnEl.classList.toggle('muted', Boolean(muted));
  }

  function spawnDamageNumber(item) {
    const slot = dmgPool[dmgCursor];
    dmgCursor = (dmgCursor + 1) % DMG_MAX;
    slot.active = true;
    slot.wx = item.x;
    slot.wy = item.y;
    slot.wz = item.z;
    slot.age = 0;
    slot.life = item.kind === 'crit' ? 0.92 : 0.72;
    slot.el.textContent = item.text;
    slot.el.className = `td-dmg-item ${item.kind || 'normal'}`;
  }

  function drawMinimap(simState, timeSec) {
    const W = DUNGEON_DIMS.gridW;
    const H = DUNGEON_DIMS.gridH;
    const tiles = simState.floor.tiles;
    const fog = simState.fog;

    minimapCtx.fillStyle = '#050508';
    minimapCtx.fillRect(0, 0, W, H);

    let totalWalk = 0;
    let seenWalk = 0;

    for (let z = 0; z < H; z++) {
      for (let x = 0; x < W; x++) {
        const i = z * W + x;
        const t = tiles[i];
        const f = fog[i];
        const isFloor = t === TILE.FLOOR || t === TILE.SPIKE || t === TILE.STAIRS;
        if (isFloor) {
          totalWalk++;
          if (f !== FOG.UNSEEN) seenWalk++;
        }
        if (f === FOG.UNSEEN) continue;
        if (t === TILE.WALL) {
          minimapCtx.fillStyle = f === FOG.VISIBLE ? '#35313a' : '#1b1e28';
          minimapCtx.fillRect(x, z, 1, 1);
        } else if (isFloor) {
          minimapCtx.fillStyle = f === FOG.VISIBLE ? 'rgba(255, 139, 51, 0.62)' : '#2a2f3d';
          minimapCtx.fillRect(x, z, 1, 1);
        }
      }
    }

    // 已点火盆（暖橙点）
    minimapCtx.fillStyle = '#ff8b33';
    for (let i = 0; i < simState.floor.braziers.length; i++) {
      const b = simState.floor.braziers[i];
      if (!b.lit) continue;
      minimapCtx.fillRect(b.gx, b.gz, 1, 1);
    }

    // 已探索未开启宝箱（暖金点）
    minimapCtx.fillStyle = '#f2bd49';
    for (let i = 0; i < simState.floor.chests.length; i++) {
      const c = simState.floor.chests[i];
      if (c.opened || fog[c.gz * W + c.gx] === FOG.UNSEEN) continue;
      minimapCtx.fillRect(c.gx, c.gz, 1, 1);
    }

    // 螺旋阶梯出口（已探索后亮神秘蓝点 #3d7bff）
    const st = simState.floor.stairs;
    if (fog[st.gz * W + st.gx] !== FOG.UNSEEN) {
      minimapCtx.fillStyle = '#3d7bff';
      minimapCtx.fillRect(st.gx, st.gz, 2, 2);
    }

    // 当前可见区内的怪物（警示红点）
    minimapCtx.fillStyle = '#ff384c';
    for (let i = 0; i < simState.enemies.length; i++) {
      const e = simState.enemies[i];
      if (!e.alive) continue;
      const gx = clamp(Math.floor(e.x / DUNGEON_DIMS.tileSize), 0, W - 1);
      const gz = clamp(Math.floor(e.z / DUNGEON_DIMS.tileSize), 0, H - 1);
      if (fog[gz * W + gx] === FOG.VISIBLE) {
        minimapCtx.fillRect(gx, gz, 1, 1);
      }
    }

    // 勇者金点（1Hz 呼吸闪烁）
    const hgx = clamp(Math.floor(simState.hero.x / DUNGEON_DIMS.tileSize), 0, W - 1);
    const hgz = clamp(Math.floor(simState.hero.z / DUNGEON_DIMS.tileSize), 0, H - 1);
    minimapCtx.fillStyle = Math.sin(timeSec * Math.PI * 2) > -0.35 ? '#ffd070' : '#f2bd49';
    minimapCtx.fillRect(hgx, hgz, 2, 2);

    const pct = totalWalk > 0 ? Math.round((seenWalk / totalWalk) * 100) : 0;
    explorePctEl.textContent = `${pct}%`;
  }

  function update(simState, camera, width, height, dt, timeSec) {
    const h = simState.hero;

    // 1. 开屏诗意横幅 3.2s 后平滑淡出
    if (openingFadeTimer > 0 && dt > 0) {
      openingFadeTimer -= dt;
      if (openingFadeTimer <= 0) {
        openingEl.classList.remove('visible');
      }
    }

    // 2. 血条、耐力条、爆燃冷却与药水
    const hpPct = clamp((h.hp / Math.max(1, h.maxHp)) * 100, 0, 100);
    const stPct = clamp((h.stamina / Math.max(1, h.maxStamina)) * 100, 0, 100);
    hpFillEl.style.width = `${hpPct.toFixed(1)}%`;
    hpValEl.textContent = `${Math.ceil(h.hp)}/${h.maxHp}`;
    stFillEl.style.width = `${stPct.toFixed(1)}%`;
    stValEl.textContent = `${Math.round(h.stamina)}`;

    if (h.burstCooldown > 0.05) {
      burstBtnEl.classList.remove('ready');
      burstBtnEl.classList.add('cooling');
      burstCdEl.textContent = `${h.burstCooldown.toFixed(1)}s`;
    } else {
      burstBtnEl.classList.add('ready');
      burstBtnEl.classList.remove('cooling');
      burstCdEl.textContent = 'K';
    }
    potCountEl.textContent = `×${h.potions}`;
    potionBtnEl.classList.toggle('cooling', h.potions <= 0);

    // 已有强化小徽章
    const badgeKey = Object.entries(simState.upgrades)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${k}:${n}`)
      .join('|');
    if (badgeKey !== lastBadgeKey) {
      lastBadgeKey = badgeKey;
      upgBadgesEl.innerHTML = Object.entries(simState.upgrades)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `<span class="td-upg-tag">${UPGRADE_LABELS[k] || k} +${n}</span>`)
        .join('');
    }

    // 3. 顶中态势与 0ms 模式接管胶囊
    depthEl.textContent = `DEPTH ${String(simState.depth).padStart(2, '0')}`;
    killsEl.textContent = String(simState.totalKills);
    goldEl.textContent = String(simState.gold);

    const isAuto = simState.mode === 'auto';
    modePillEl.classList.toggle('mode-auto', isAuto);
    modePillEl.classList.toggle('mode-manual', !isAuto);
    if (isAuto) {
      modeTextEl.textContent =
        simState.modeLock === 'auto' ? '✦ AUTO LOCK · Tab 解锁' : '✦ AUTO-PLAY · 按任意键接管';
      handbackBarEl.style.width = '0%';
    } else {
      modeTextEl.textContent =
        simState.modeLock === 'manual' ? '⚔ MANUAL LOCK · Tab 解锁' : '⚔ MANUAL CONTROL';
      const frac =
        simState.modeLock === 'dynamic'
          ? clamp((simState.idleTimer / COMBAT_CFG.idleHandbackSec) * 100, 0, 100)
          : 0;
      handbackBarEl.style.width = `${frac.toFixed(1)}%`;
    }

    // 4. 实时像素战争迷雾小地图
    drawMinimap(simState, timeSec);

    // 5. 消费并投影 16 槽浮动伤害数字
    for (let i = 0; i < simState.damageNumbers.length; i++) {
      spawnDamageNumber(simState.damageNumbers[i]);
    }
    for (let i = 0; i < DMG_MAX; i++) {
      const slot = dmgPool[i];
      if (!slot.active) continue;
      if (dt > 0) slot.age += dt;
      if (slot.age >= slot.life) {
        slot.active = false;
        slot.el.style.opacity = '0';
        continue;
      }
      const u = slot.age / slot.life;
      _proj.set(slot.wx, slot.wy + u * 0.95, slot.wz).project(camera);
      if (_proj.z > 1) {
        slot.el.style.opacity = '0';
        continue;
      }
      const sx = (_proj.x * 0.5 + 0.5) * width;
      const sy = (-_proj.y * 0.5 + 0.5) * height;
      slot.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      slot.el.style.opacity = String(clamp(1 - u * u, 0, 1).toFixed(2));
    }

    // 6. 肉鸽三选一金边浮卡
    const choices = simState.pendingUpgradeChoices;
    const upgKey = choices ? choices.map((c) => c.id).join(',') : '';
    if (upgKey !== renderedUpgradeKey) {
      renderedUpgradeKey = upgKey;
      if (!choices) {
        upgOverlayEl.classList.remove('open');
        upgGridEl.innerHTML = '';
      } else {
        upgOverlayEl.classList.add('open');
        upgSubEl.textContent = isAuto
          ? 'AUTO-PLAY 模式将于片刻后自动择优领取，按 1 / 2 / 3 可立即接管'
          : '按 1 / 2 / 3 或点击卡片选择强化';
        upgGridEl.innerHTML = choices
          .map(
            (card, i) => `
          <button type="button" class="td-upgrade-card" data-upg-idx="${i}" data-hud-interactive="true">
            <div class="td-card-top">
              <span class="td-rarity-gem ${card.rarity || 'rare'}"></span>
              <span class="td-card-key">按键 ${i + 1}</span>
            </div>
            <div class="td-card-name">${card.name}</div>
            <div class="td-card-tag">${card.tag}</div>
            <div class="td-card-desc">${card.desc}</div>
          </button>`,
          )
          .join('');
        upgGridEl.querySelectorAll('[data-upg-idx]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = Number(btn.getAttribute('data-upg-idx'));
            if (callbacks.onPickUpgrade) callbacks.onPickUpgrade(idx);
          });
        });
      }
    }
  }

  function consumeTouchInput() {
    const out = {
      moveX: touchState.moveX,
      moveZ: touchState.moveZ,
      attack: touchState.attack,
      dash: touchState.dash,
      burst: touchState.burst,
      potion: touchState.potion,
    };
    touchState.attack = false;
    touchState.dash = false;
    touchState.burst = false;
    touchState.potion = false;
    return out;
  }

  function setOpeningBannerVisible(visible) {
    openingFadeTimer = visible ? 3.2 : 0;
    openingEl.classList.toggle('visible', Boolean(visible));
  }

  function dispose() {
    joyEl.removeEventListener('pointerdown', onJoyDown);
    joyEl.removeEventListener('pointermove', onJoyMove);
    joyEl.removeEventListener('pointerup', onJoyUp);
    joyEl.removeEventListener('pointercancel', onJoyUp);
    hudEl.innerHTML = '';
  }

  return {
    setTheme,
    setAudioState,
    setOpeningBannerVisible,
    consumeTouchInput,
    update,
    dispose,
  };
}
