/**
 * L3 SpaceX 直播风实时遥测 HUD、7 阶段可拖拽时间线、5 导演机位台与深色玻璃着陆结算卡
 * 职责边界：一次性 DOM 缓存 + 字符串脏检查（含结算卡复合签名防漏刷）；
 * 所有可交互控件标注 data-hud-interactive="true"，与 5 号自由轨道相机事件严格互斥。
 */
import {
  CAMERA_PRESETS,
  MISSION_DURATION,
  MISSION_START_T,
  STAGE_TIMELINE,
  clamp,
  formatMissionClock,
} from './f9Constants.js';

const ARC_RADIUS = 33;
const ARC_CIRCUM = 2 * Math.PI * ARC_RADIUS;
const ARC_SWEEP_FRAC = 240 / 360;
const ARC_MAX_LEN = ARC_CIRCUM * ARC_SWEEP_FRAC;

function renderArcGaugeMarkup(idPrefix, unitText, labelText) {
  const dashFull = ARC_MAX_LEN.toFixed(2);
  const dashGap = ARC_CIRCUM.toFixed(2);
  return `
    <div class="f9-gauge">
      <svg viewBox="0 0 82 76" aria-hidden="true">
        <g transform="translate(41,40) rotate(150)">
          <circle class="f9-gauge-track" cx="0" cy="0" r="${ARC_RADIUS}"
            stroke-dasharray="${dashFull} ${dashGap}" />
          <circle id="${idPrefix}-arc" class="f9-gauge-fill" cx="0" cy="0" r="${ARC_RADIUS}"
            stroke-dasharray="0 ${dashGap}" />
        </g>
      </svg>
      <div class="f9-gauge-center">
        <span id="${idPrefix}-val" class="f9-gauge-val">0</span>
        <span class="f9-gauge-unit">${unitText}</span>
      </div>
      <div class="f9-gauge-label">${labelText}</div>
    </div>
  `;
}

export function createTelemetryHud(hudRoot, callbacks) {
  hudRoot.innerHTML = `
    <div class="f9-top-bar">
      <div class="f9-mission-badge">
        <div class="f9-mission-kicker">ORBITAL TELEMETRY · LIVE SIM</div>
        <div class="f9-mission-title">FALCON 9 · 猎鹰九号发射与回收</div>
        <div class="f9-mission-meta">
          <span id="f9-stage-pill" class="f9-stage-pill">IGNITION</span>
          <span id="f9-cam-caption">V1 · 发射台低仰角</span>
        </div>
      </div>

      <div class="f9-cam-dock">
        <div class="f9-cam-strip" data-hud-interactive="true" role="group" aria-label="导演机位切换">
          ${CAMERA_PRESETS.map(
            (c) => `
              <button type="button" class="f9-cam-btn${c.id === 1 ? ' is-active' : ''}" data-cam="${c.id}">
                <span class="f9-cam-key">${c.key}</span><span>${c.shortName.slice(2)}</span>
              </button>
            `,
          ).join('')}
        </div>
      </div>
    </div>

    <div id="f9-manual-hint" class="f9-manual-hint">
      <span>手动着陆微调已开启</span>
      <span>WASD / 方向键迎风微调 · Shift/Ctrl 调推力</span>
    </div>

    <div id="f9-pip-frame" class="f9-pip-frame" aria-hidden="true">
      <div class="f9-pip-head">
        <span><i class="f9-pip-dot"></i>S2 · MVAC</span>
        <span id="f9-pip-alt">0.0 KM</span>
      </div>
      <div class="f9-pip-foot">
        <span>ORBIT</span>
        <span id="f9-pip-spd">0 KM/H</span>
      </div>
    </div>

    <div id="f9-result-card" class="f9-result-card" data-hud-interactive="true" role="dialog" aria-label="着陆精度结算">
      <div class="f9-result-head">
        <div id="f9-res-title" class="f9-result-title">一级助推器精准着陆 ASDS</div>
        <div id="f9-res-grade" class="f9-result-grade">BULLSEYE</div>
      </div>
      <div class="f9-result-grid">
        <div class="f9-result-cell">
          <span class="f9-result-label">靶心偏差</span>
          <span id="f9-res-offset" class="f9-result-num">0.00 m</span>
        </div>
        <div class="f9-result-cell">
          <span class="f9-result-label">触舰速度</span>
          <span id="f9-res-vtouch" class="f9-result-num">0.97 m/s</span>
        </div>
        <div class="f9-result-cell">
          <span class="f9-result-label">剩余燃料</span>
          <span id="f9-res-fuel" class="f9-result-num">3.4%</span>
        </div>
        <div class="f9-result-cell">
          <span class="f9-result-label">任务精度分</span>
          <span id="f9-res-score" class="f9-result-num">8,544</span>
        </div>
      </div>
      <div id="f9-res-history" class="f9-result-label">累计成功回收：0 次 · 历史最佳：0 分</div>
      <div class="f9-result-actions">
        <button type="button" id="f9-res-retry-land" class="f9-result-btn">重返 600m 重试</button>
        <button type="button" id="f9-res-relaunch" class="f9-result-btn is-primary">重新发射</button>
      </div>
    </div>

    <div id="f9-bottom-dock" class="f9-bottom-dock">
      <div class="f9-telemetry-left">
        <div class="f9-gauges">
          ${renderArcGaugeMarkup('f9-spd', 'KM/H', 'VELOCITY')}
          ${renderArcGaugeMarkup('f9-alt', 'KM', 'ALTITUDE')}
        </div>
        <div class="f9-metrics-col">
          <div class="f9-metric-row">
            <span class="f9-metric-k">G-LOAD</span>
            <span id="f9-gload" class="f9-metric-v">1.00 G</span>
          </div>
          <div class="f9-metric-row">
            <span class="f9-metric-k">PITCH / Q</span>
            <span id="f9-pitchq" class="f9-metric-v">90° · 0.0 kPa</span>
          </div>
          <div class="f9-fuel-wrap">
            <div class="f9-fuel-head"><span>S1 FUEL</span><span id="f9-fuel1-txt">100%</span></div>
            <div class="f9-fuel-track"><div id="f9-fuel1-bar" class="f9-fuel-bar"></div></div>
          </div>
          <div class="f9-fuel-wrap">
            <div class="f9-fuel-head"><span>S2 FUEL</span><span id="f9-fuel2-txt">100%</span></div>
            <div class="f9-fuel-track"><div id="f9-fuel2-bar" class="f9-fuel-bar"></div></div>
          </div>
        </div>
      </div>

      <div class="f9-timeline-center">
        <div class="f9-clock-row">
          <div id="f9-clock" class="f9-clock">T-00:10</div>
          <div id="f9-clock-stage" class="f9-clock-sub">点火蓄势 · LC-39A</div>
        </div>
        <div class="f9-timeline-box" data-hud-interactive="true">
          <div id="f9-scrub-rail" class="f9-scrub-rail" role="slider" aria-label="任务时间轴进度" aria-valuemin="-10" aria-valuemax="74" aria-valuenow="-10">
            <div class="f9-scrub-bg">
              <div id="f9-scrub-fill" class="f9-scrub-fill"></div>
              <div id="f9-scrub-thumb" class="f9-scrub-thumb"></div>
            </div>
          </div>
          <div class="f9-stage-nodes">
            ${STAGE_TIMELINE.map(
              (st, idx) => `
                <button type="button" class="f9-stage-btn${idx === 0 ? ' is-current' : ''}" data-stage-idx="${idx}">
                  <span class="f9-stage-dot"></span>
                  <span>${st.label}</span>
                </button>
              `,
            ).join('')}
          </div>
        </div>
      </div>

      <div class="f9-controls-right">
        <div class="f9-ctrl-row" data-hud-interactive="true">
          <button type="button" id="f9-btn-play" class="f9-btn">暂停</button>
          <div class="f9-seg-group">
            <button type="button" class="f9-btn is-active" data-speed="1">1×</button>
            <button type="button" class="f9-btn" data-speed="2">2×</button>
            <button type="button" class="f9-btn" data-speed="4">4×</button>
          </div>
        </div>
        <div class="f9-ctrl-row" data-hud-interactive="true">
          <button type="button" id="f9-btn-manual" class="f9-btn">手动微调</button>
          <button type="button" id="f9-btn-relaunch" class="f9-btn">重新发射</button>
          <button type="button" id="f9-btn-mute" class="f9-btn">音效开</button>
        </div>
      </div>
    </div>
  `;

  const els = {
    bottomDock: hudRoot.querySelector('#f9-bottom-dock'),
    stagePill: hudRoot.querySelector('#f9-stage-pill'),
    camCaption: hudRoot.querySelector('#f9-cam-caption'),
    manualHint: hudRoot.querySelector('#f9-manual-hint'),
    pipFrame: hudRoot.querySelector('#f9-pip-frame'),
    pipAlt: hudRoot.querySelector('#f9-pip-alt'),
    pipSpd: hudRoot.querySelector('#f9-pip-spd'),
    spdArc: hudRoot.querySelector('#f9-spd-arc'),
    spdVal: hudRoot.querySelector('#f9-spd-val'),
    altArc: hudRoot.querySelector('#f9-alt-arc'),
    altVal: hudRoot.querySelector('#f9-alt-val'),
    gLoad: hudRoot.querySelector('#f9-gload'),
    pitchQ: hudRoot.querySelector('#f9-pitchq'),
    fuel1Txt: hudRoot.querySelector('#f9-fuel1-txt'),
    fuel1Bar: hudRoot.querySelector('#f9-fuel1-bar'),
    fuel2Txt: hudRoot.querySelector('#f9-fuel2-txt'),
    fuel2Bar: hudRoot.querySelector('#f9-fuel2-bar'),
    clock: hudRoot.querySelector('#f9-clock'),
    clockStage: hudRoot.querySelector('#f9-clock-stage'),
    scrubRail: hudRoot.querySelector('#f9-scrub-rail'),
    scrubFill: hudRoot.querySelector('#f9-scrub-fill'),
    scrubThumb: hudRoot.querySelector('#f9-scrub-thumb'),
    btnPlay: hudRoot.querySelector('#f9-btn-play'),
    btnManual: hudRoot.querySelector('#f9-btn-manual'),
    btnRelaunch: hudRoot.querySelector('#f9-btn-relaunch'),
    btnMute: hudRoot.querySelector('#f9-btn-mute'),
    resultCard: hudRoot.querySelector('#f9-result-card'),
    resTitle: hudRoot.querySelector('#f9-res-title'),
    resGrade: hudRoot.querySelector('#f9-res-grade'),
    resOffset: hudRoot.querySelector('#f9-res-offset'),
    resVtouch: hudRoot.querySelector('#f9-res-vtouch'),
    resFuel: hudRoot.querySelector('#f9-res-fuel'),
    resScore: hudRoot.querySelector('#f9-res-score'),
    resHistory: hudRoot.querySelector('#f9-res-history'),
    resRetryLand: hudRoot.querySelector('#f9-res-retry-land'),
    resRelaunch: hudRoot.querySelector('#f9-res-relaunch'),
    camBtns: Array.from(hudRoot.querySelectorAll('[data-cam]')),
    speedBtns: Array.from(hudRoot.querySelectorAll('[data-speed]')),
    stageBtns: Array.from(hudRoot.querySelectorAll('[data-stage-idx]')),
  };

  const prev = {
    clock: '',
    stageIdx: -1,
    spdStr: '',
    altStr: '',
    gStr: '',
    pqStr: '',
    f1Str: '',
    f2Str: '',
    pipAlt: '',
    pipSpd: '',
    camId: -1,
    speed: -1,
    paused: null,
    manual: null,
    muted: null,
    pipVisible: false,
    resultVisible: false,
    resSig: '',
  };

  for (const btn of els.camBtns) {
    btn.addEventListener('click', () => callbacks.onSelectCamera(Number(btn.dataset.cam)));
  }
  for (const btn of els.speedBtns) {
    btn.addEventListener('click', () => callbacks.onSelectSpeed(Number(btn.dataset.speed)));
  }
  for (const btn of els.stageBtns) {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.stageIdx);
      const st = STAGE_TIMELINE[idx];
      if (st) callbacks.onSeekTime(st.seekT);
    });
  }
  els.btnPlay.addEventListener('click', () => callbacks.onTogglePause());
  els.btnManual.addEventListener('click', () => callbacks.onToggleManual());
  els.btnRelaunch.addEventListener('click', () => callbacks.onRelaunch());
  els.btnMute.addEventListener('click', () => callbacks.onToggleMute());
  els.resRetryLand.addEventListener('click', () => callbacks.onSeekTime(60.5));
  els.resRelaunch.addEventListener('click', () => callbacks.onRelaunch());

  let scrubPointerId = null;
  function scrubFromClientX(clientX) {
    const rect = els.scrubRail.getBoundingClientRect();
    if (rect.width <= 1) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    callbacks.onSeekTime(MISSION_START_T + ratio * MISSION_DURATION);
  }
  els.scrubRail.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    scrubPointerId = e.pointerId;
    els.scrubRail.setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX);
  });
  els.scrubRail.addEventListener('pointermove', (e) => {
    if (scrubPointerId !== e.pointerId) return;
    e.stopPropagation();
    scrubFromClientX(e.clientX);
  });
  const endScrub = (e) => {
    if (scrubPointerId !== e.pointerId) return;
    scrubPointerId = null;
    if (els.scrubRail.hasPointerCapture(e.pointerId)) {
      els.scrubRail.releasePointerCapture(e.pointerId);
    }
  };
  els.scrubRail.addEventListener('pointerup', endScrub);
  els.scrubRail.addEventListener('pointercancel', endScrub);

  function setHidden(hidden) {
    hudRoot.classList.toggle('is-hidden', Boolean(hidden));
  }

  function update(snap, uiState) {
    // 高光段（点火离架 / 末端着陆）自动轻透底板减少遮挡感
    const isHighlight = (snap.missionTime >= -2.5 && snap.missionTime <= 6.0) || snap.hoverSlamActive;
    els.bottomDock.classList.toggle('is-lightweight', isHighlight);

    const clockStr = formatMissionClock(snap.missionTime);
    if (clockStr !== prev.clock) {
      prev.clock = clockStr;
      els.clock.textContent = clockStr;
    }

    const progPct = clamp(((snap.missionTime - MISSION_START_T) / MISSION_DURATION) * 100, 0, 100);
    const pctCss = `${progPct.toFixed(2)}%`;
    els.scrubFill.style.width = pctCss;
    els.scrubThumb.style.left = pctCss;
    els.scrubRail.setAttribute('aria-valuenow', snap.missionTime.toFixed(1));

    if (snap.stageIndex !== prev.stageIdx) {
      prev.stageIdx = snap.stageIndex;
      const st = STAGE_TIMELINE[snap.stageIndex] || STAGE_TIMELINE[0];
      els.stagePill.textContent = st.id;
      els.clockStage.textContent = `${st.labelZh} · ${snap.separated ? 'ATLANTIC ASDS' : 'LC-39A'}`;
      for (let i = 0; i < els.stageBtns.length; i++) {
        els.stageBtns[i].classList.toggle('is-passed', i < snap.stageIndex);
        els.stageBtns[i].classList.toggle('is-current', i === snap.stageIndex);
      }
    }

    const spdStr = Math.round(snap.s1SpeedKmh).toLocaleString('en-US');
    if (spdStr !== prev.spdStr) {
      prev.spdStr = spdStr;
      els.spdVal.textContent = spdStr;
    }
    const spdArcLen = clamp(snap.s1SpeedKmh / 7200, 0, 1) * ARC_MAX_LEN;
    els.spdArc.setAttribute('stroke-dasharray', `${spdArcLen.toFixed(1)} ${ARC_CIRCUM.toFixed(1)}`);
    els.spdArc.classList.toggle('is-warn', snap.vaporConeMix > 0.32);

    const altStr = snap.s1AltitudeKm < 10 ? snap.s1AltitudeKm.toFixed(2) : snap.s1AltitudeKm.toFixed(1);
    if (altStr !== prev.altStr) {
      prev.altStr = altStr;
      els.altVal.textContent = altStr;
    }
    const altArcLen = clamp(snap.s1AltitudeKm / 90, 0, 1) * ARC_MAX_LEN;
    els.altArc.setAttribute('stroke-dasharray', `${altArcLen.toFixed(1)} ${ARC_CIRCUM.toFixed(1)}`);

    const gStr = `${snap.s1GLoad.toFixed(2)} G`;
    if (gStr !== prev.gStr) {
      prev.gStr = gStr;
      els.gLoad.textContent = gStr;
    }
    const pqStr = `${Math.round(snap.s1PitchDeg)}° · ${snap.qDynamicKpa.toFixed(1)} kPa`;
    if (pqStr !== prev.pqStr) {
      prev.pqStr = pqStr;
      els.pitchQ.textContent = pqStr;
    }
    const f1Str = `${Math.round(snap.s1FuelPct * 100)}%`;
    if (f1Str !== prev.f1Str) {
      prev.f1Str = f1Str;
      els.fuel1Txt.textContent = f1Str;
    }
    els.fuel1Bar.style.transform = `scaleX(${clamp(snap.s1FuelPct, 0, 1).toFixed(4)})`;

    const f2Str = `${Math.round(snap.s2FuelPct * 100)}%`;
    if (f2Str !== prev.f2Str) {
      prev.f2Str = f2Str;
      els.fuel2Txt.textContent = f2Str;
    }
    els.fuel2Bar.style.transform = `scaleX(${clamp(snap.s2FuelPct, 0, 1).toFixed(4)})`;

    // 单一状态源同步机位高亮（彻底消除切镜瞬间双高亮）
    if (uiState.camId !== prev.camId) {
      prev.camId = uiState.camId;
      const preset = CAMERA_PRESETS[uiState.camId - 1] || CAMERA_PRESETS[0];
      els.camCaption.textContent = `V${preset.id} · ${preset.name}`;
      for (const btn of els.camBtns) {
        const active = Number(btn.dataset.cam) === uiState.camId;
        btn.classList.toggle('is-active', active);
        if (!active && document.activeElement === btn) btn.blur();
      }
    }
    if (uiState.timeScale !== prev.speed) {
      prev.speed = uiState.timeScale;
      for (const btn of els.speedBtns) {
        btn.classList.toggle('is-active', Number(btn.dataset.speed) === uiState.timeScale);
      }
    }
    if (uiState.paused !== prev.paused) {
      prev.paused = uiState.paused;
      els.btnPlay.textContent = uiState.paused ? '继续' : '暂停';
      els.btnPlay.classList.toggle('is-active', uiState.paused);
    }
    if (uiState.manualMode !== prev.manual) {
      prev.manual = uiState.manualMode;
      els.btnManual.classList.toggle('is-manual-on', uiState.manualMode);
      els.btnManual.textContent = uiState.manualMode ? '手动微调·开' : '手动微调';
    }
    if (uiState.muted !== prev.muted) {
      prev.muted = uiState.muted;
      els.btnMute.textContent = uiState.muted ? '已静音' : '音效开';
    }

    els.manualHint.classList.toggle('is-visible', Boolean(uiState.manualMode && snap.separated && !snap.landed && !snap.landingFailed));

    const showPip = Boolean(uiState.pipEnabled);
    if (showPip !== prev.pipVisible) {
      prev.pipVisible = showPip;
      els.pipFrame.classList.toggle('is-visible', showPip);
    }
    if (showPip) {
      const pAlt = `${snap.s2AltitudeKm.toFixed(1)} KM`;
      if (pAlt !== prev.pipAlt) {
        prev.pipAlt = pAlt;
        els.pipAlt.textContent = pAlt;
      }
      const pSpd = `${Math.round(snap.s2SpeedKmh).toLocaleString('en-US')} KM/H`;
      if (pSpd !== prev.pipSpd) {
        prev.pipSpd = pSpd;
        els.pipSpd.textContent = pSpd;
      }
    }

    const showRes = Boolean(snap.landed || snap.landingFailed);
    if (showRes !== prev.resultVisible) {
      prev.resultVisible = showRes;
      els.resultCard.classList.toggle('is-visible', showRes);
    }
    if (showRes) {
      const r = snap.landingResult;
      const resSig = `${snap.landed}|${r.precisionScore}|${r.offsetMeters}|${r.grade}|${uiState.recoveries}|${uiState.bestScore}`;
      if (resSig !== prev.resSig) {
        prev.resSig = resSig;
        els.resTitle.textContent = snap.landed ? '一级助推器精准着陆 ASDS' : '偏离甲板 / 硬着陆';
        els.resGrade.textContent = r.grade;
        els.resGrade.classList.toggle('is-fail', !snap.landed);
        els.resOffset.textContent = `${r.offsetMeters.toFixed(2)} m`;
        els.resVtouch.textContent = `${r.touchdownSpeedMs.toFixed(2)} m/s`;
        els.resFuel.textContent = `${r.fuelRemainingPct.toFixed(1)}%`;
        els.resScore.textContent = r.precisionScore.toLocaleString('en-US');
        els.resHistory.textContent = `累计成功回收：${uiState.recoveries || 0} 次 · 历史最佳：${(uiState.bestScore || 0).toLocaleString('en-US')} 分`;
      }
    }
  }

  function dispose() {
    hudRoot.innerHTML = '';
  }

  return {
    setHidden,
    update,
    dispose,
  };
}
