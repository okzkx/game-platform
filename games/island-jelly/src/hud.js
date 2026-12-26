// L3 杂志编辑风 HUD 控制器：5 滑块 + 自动潮汐 + 8 物种色点胶囊 + 博物物种小卡 + 唤醒主按钮 + 三主题对比同步

import { SPECIES_META } from './lightingState.js';

export function createHud({
  lightingState,
  onSliderChange,
  onAutoTideChange,
  onToggleSpecies,
  onTogglePause,
  onReset,
  onRandomize,
  onToggleAudio,
  onToggleWake,
  onCloseSpeciesCard,
  onPanelCollapseChange,
}) {
  const panelEl = document.getElementById('control-panel');
  const panelHeadEl = document.getElementById('panel-head');
  const collapseBtn = document.getElementById('btn-collapse');
  const collapseGlyph = document.getElementById('collapse-glyph');
  const bottomHintEl = document.getElementById('bottom-hint');

  const slTide = document.getElementById('sl-tide');
  const valTide = document.getElementById('val-tide');
  const chkAutoTide = document.getElementById('chk-auto-tide');
  const slWave = document.getElementById('sl-wave');
  const valWave = document.getElementById('val-wave');
  const slClarity = document.getElementById('sl-clarity');
  const valClarity = document.getElementById('val-clarity');
  const slSoftness = document.getElementById('sl-softness');
  const valSoftness = document.getElementById('val-softness');
  const slDayNight = document.getElementById('sl-daynight');
  const valDayNight = document.getElementById('val-daynight');

  const speciesGrid = document.getElementById('species-grid');
  const btnPause = document.getElementById('btn-pause');
  const btnReset = document.getElementById('btn-reset');
  const btnRandomize = document.getElementById('btn-randomize');
  const btnAudio = document.getElementById('btn-audio');
  const btnWake = document.getElementById('btn-wake');
  const wakeCn = document.getElementById('wake-cn');
  const wakeEn = document.getElementById('wake-en');
  const btnWakeMini = document.getElementById('btn-wake-mini');

  const speciesCardEl = document.getElementById('species-card');
  const spDot = document.getElementById('sp-dot');
  const spKicker = document.getElementById('sp-kicker');
  const spName = document.getElementById('sp-name');
  const spLatin = document.getElementById('sp-latin');
  const spHabitat = document.getElementById('sp-habitat');
  const spNote = document.getElementById('sp-note');
  const spClose = document.getElementById('sp-close');

  let collapsed = window.innerWidth < 720;
  let lastNarrow = window.innerWidth < 720;
  let lastAutoTideDisplay = -1;
  const pillButtons = new Map();

  // 视口跨入窄屏（<720px）时自动收起底抽屉为 60px 预览条，确保手机首屏完整展示果冻岛
  function onResize() {
    const isNarrow = window.innerWidth < 720;
    if (isNarrow && !lastNarrow) {
      collapsed = true;
      applyCollapse();
    } else if (!isNarrow && lastNarrow) {
      collapsed = false;
      applyCollapse();
    }
    lastNarrow = isNarrow;
  }
  window.addEventListener('resize', onResize);

  // 渲染 2×4 紧凑物种色点胶囊
  speciesGrid.innerHTML = '';
  for (let i = 0; i < SPECIES_META.length; i += 1) {
    const sp = SPECIES_META[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sp-pill is-on';
    btn.dataset.speciesId = sp.id;
    btn.setAttribute('aria-pressed', 'true');
    btn.innerHTML = `<span class="sp-pill-dot" style="background:${sp.color}"></span><span>${sp.label}</span>`;
    btn.addEventListener('click', () => {
      onToggleSpecies?.(sp.id);
    });
    speciesGrid.appendChild(btn);
    pillButtons.set(sp.id, btn);
  }

  function applyCollapse() {
    panelEl.classList.toggle('is-collapsed', collapsed);
    collapseGlyph.textContent = collapsed ? '+' : '−';
    onPanelCollapseChange?.(!collapsed);
  }

  function toggleCollapse(e) {
    e?.stopPropagation?.();
    collapsed = !collapsed;
    applyCollapse();
  }

  collapseBtn.addEventListener('click', toggleCollapse);
  panelHeadEl.addEventListener('click', (e) => {
    if (e.target === collapseBtn || collapseBtn.contains(e.target)) return;
    if (btnWakeMini && (e.target === btnWakeMini || btnWakeMini.contains(e.target))) return;
    toggleCollapse();
  });
  btnWakeMini?.addEventListener('click', (e) => {
    e.stopPropagation();
    onToggleWake?.();
  });

  function bindSlider(inputEl, outputEl, key) {
    inputEl.addEventListener('input', () => {
      const num = Number(inputEl.value);
      outputEl.textContent = String(Math.round(num));
      onSliderChange?.(key, num);
    });
  }

  bindSlider(slTide, valTide, 'tideHeight');
  bindSlider(slWave, valWave, 'waveStrength');
  bindSlider(slClarity, valClarity, 'waterClarity');
  bindSlider(slSoftness, valSoftness, 'jellySoftness');
  bindSlider(slDayNight, valDayNight, 'dayNight');

  chkAutoTide.addEventListener('change', () => {
    onAutoTideChange?.(chkAutoTide.checked);
  });

  btnPause.addEventListener('click', () => onTogglePause?.());
  btnReset.addEventListener('click', () => onReset?.());
  btnRandomize.addEventListener('click', () => onRandomize?.());
  btnAudio.addEventListener('click', () => onToggleAudio?.());
  btnWake.addEventListener('click', () => onToggleWake?.());
  spClose.addEventListener('click', () => {
    hideSpeciesCard();
    onCloseSpeciesCard?.();
  });

  function syncFromState() {
    const s = lightingState.settings;
    slTide.value = String(Math.round(s.tideHeight));
    valTide.textContent = String(Math.round(s.tideHeight));
    chkAutoTide.checked = Boolean(s.autoTide);

    slWave.value = String(Math.round(s.waveStrength));
    valWave.textContent = String(Math.round(s.waveStrength));

    slClarity.value = String(Math.round(s.waterClarity));
    valClarity.textContent = String(Math.round(s.waterClarity));

    slSoftness.value = String(Math.round(s.jellySoftness));
    valSoftness.textContent = String(Math.round(s.jellySoftness));

    slDayNight.value = String(Math.round(s.dayNight));
    valDayNight.textContent = String(Math.round(s.dayNight));

    for (const [id, btn] of pillButtons.entries()) {
      const on = Boolean(s.species[id]);
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function syncDynamicReadouts(snap) {
    // 随昼夜平滑切换 UI 明暗对比度（左暗右亮：<= 38 自动转夜间象牙白字）
    const tone = snap.dayNight <= 38 ? 'night' : 'day';
    if (document.documentElement.dataset.tone !== tone) {
      document.documentElement.dataset.tone = tone;
    }
    if (document.documentElement.dataset.theme !== snap.themeId) {
      document.documentElement.dataset.theme = snap.themeId;
    }
    if (lightingState.settings.autoTide) {
      const rounded = Math.round(snap.effectiveTideSlider);
      if (rounded !== lastAutoTideDisplay) {
        lastAutoTideDisplay = rounded;
        valTide.textContent = String(rounded);
      }
    }
  }

  function setPausedUI(paused) {
    btnPause.textContent = paused ? '继续' : '暂停';
    btnPause.classList.toggle('is-active', paused);
  }

  function setAudioMutedUI(muted) {
    btnAudio.classList.toggle('is-muted', muted);
    btnAudio.setAttribute('aria-pressed', muted ? 'true' : 'false');
  }

  function setWakeStateUI(isAwake) {
    btnWake.classList.toggle('is-awake', isAwake);
    wakeCn.textContent = isAwake ? '让岛蟹沉睡' : '唤醒岛蟹';
    wakeEn.textContent = isAwake ? 'LET IT SLEEP' : 'WAKE THE ISLAND';
    if (btnWakeMini) {
      btnWakeMini.classList.toggle('is-awake', isAwake);
      btnWakeMini.textContent = isAwake ? '让岛蟹沉睡' : '唤醒岛蟹';
    }
  }

  function showSpeciesCard(meta) {
    if (!meta) return;
    spDot.style.background = meta.color || '#f49a7a';
    const tag = meta.id === 'giant_crab' ? 'island guardian' : 'jelly species';
    spKicker.textContent = `No. ${String(meta.index || 1).padStart(2, '0')} · ${tag}`;
    spName.textContent = meta.cnName || meta.label;
    spLatin.textContent = meta.enName || '';
    spHabitat.textContent = meta.habitat || '潮间带微环境';
    spNote.textContent = meta.note || '';
    speciesCardEl.hidden = false;
  }

  function hideSpeciesCard() {
    speciesCardEl.hidden = true;
  }

  function fadeBottomHint() {
    bottomHintEl?.classList.add('is-faded');
  }

  applyCollapse();
  syncFromState();

  function dispose() {
    window.removeEventListener('resize', onResize);
  }

  return {
    syncFromState,
    syncDynamicReadouts,
    setPausedUI,
    setAudioMutedUI,
    setWakeStateUI,
    showSpeciesCard,
    hideSpeciesCard,
    fadeBottomHint,
    dispose,
  };
}
