import * as THREE from 'three';

const sdk = window.GamePlatform;
const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];

class ChimeAudio {
  constructor() { this.ctx = null; }
  vol() { return !sdk ? 0.5 : sdk.isMuted() ? 0 : sdk.getVolume(); }
  play(freq, dur = 0.2, type = 'sine', peak = 0.2) {
    const v = this.vol();
    if (v <= 0.001) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak * v, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
  perfect(streak) {
    const note = PENTATONIC[Math.min(PENTATONIC.length - 1, streak)];
    this.play(note, 0.34, 'triangle', 0.22);
    this.play(note * 1.5, 0.24, 'sine', 0.11);
  }
  place(layer) {
    const note = PENTATONIC[layer % 5] * 0.75;
    this.play(note, 0.16, 'sine', 0.16);
  }
  miss() {
    this.play(150, 0.35, 'sawtooth', 0.18);
  }
}

const audio = new ChimeAudio();

const BLOCK_HEIGHT = 0.56;
const INIT_SIZE = 3.2;
const SWING_LIMIT = 4.6;
const PERFECT_EPS = 0.14;

const container = document.getElementById('canvas-wrap');
const scene = new THREE.Scene();

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const frustum = 9.2;
let aspect = window.innerWidth / window.innerHeight;
const camera = new THREE.OrthographicCamera(
  (-frustum * aspect) / 2,
  (frustum * aspect) / 2,
  frustum / 2,
  -frustum / 2,
  -40,
  80,
);
camera.position.set(10, 10, 10);
camera.lookAt(0, 0, 0);

const hemiLight = new THREE.HemisphereLight(0xfffdf5, 0xcab894, 0.95);
scene.add(hemiLight);
const sun = new THREE.DirectionalLight(0xfff7e2, 1.15);
sun.position.set(8, 18, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun);

function applyThemeBackground(theme) {
  if (theme === 'dark') {
    scene.background = new THREE.Color(0x131722);
  } else if (theme === 'warm_beige') {
    scene.background = new THREE.Color(0xf7f1df);
  } else {
    scene.background = new THREE.Color(0xf5eed2);
  }
}
applyThemeBackground(sdk ? sdk.getTheme() : 'light');

function layerColor(idx) {
  const hue = ((28 + idx * 11) % 360) / 360;
  const col = new THREE.Color();
  col.setHSL(hue, 0.62, 0.58);
  return col;
}

const towerGroup = new THREE.Group();
scene.add(towerGroup);

const stack = [];
const debris = [];
const rings = [];

let mode = 'ready'; // ready | playing | gameover
let paused = false;
let currentBlock = null;
let moveAxis = 'x';
let moveDir = 1;
let moveSpeed = 3.6;
let score = 0;
let bestLayers = 0;
let bestScore = 0;
let perfectStreak = 0;
let targetCamY = 2.0;
let currentCamY = 2.0;

const elLayers = document.getElementById('layers');
const elScoreSub = document.getElementById('score-sub');
const elPerfectToast = document.getElementById('perfect-toast');
const elOverlay = document.getElementById('overlay');
const elTitle = document.getElementById('title');
const elDesc = document.getElementById('desc');
const elResult = document.getElementById('result');
const elPlayBtn = document.getElementById('play-btn');

let toastTimer = 0;
function showPerfect(streak) {
  elPerfectToast.textContent = streak >= 4 ? `PERFECT ×${streak} · 塔面拓宽！` : `PERFECT ×${streak}`;
  elPerfectToast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elPerfectToast.classList.remove('show'), 900);
}

function updateHud() {
  const count = Math.max(0, stack.length - 1);
  elLayers.textContent = String(count);
  elScoreSub.textContent = `${score.toLocaleString('zh-CN')} 分 · 最高 ${bestLayers} 层`;
}

function makeSlab(w, d, y, color) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, BLOCK_HEIGHT, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.36, metalness: 0.08 }),
  );
  mesh.position.y = y;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function spawnPerfectHalo(x, y, z, w, d) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(Math.max(w, d) * 0.56, Math.max(w, d) * 0.68, 32),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, y - BLOCK_HEIGHT * 0.45, z);
  scene.add(ring);
  rings.push({ mesh: ring, life: 0.55 });
}

function clearSceneObjects() {
  for (const s of stack) towerGroup.remove(s.mesh);
  stack.length = 0;
  if (currentBlock) {
    towerGroup.remove(currentBlock.mesh);
    currentBlock = null;
  }
  for (const d of debris) scene.remove(d.mesh);
  debris.length = 0;
  for (const r of rings) scene.remove(r.mesh);
  rings.length = 0;
}

function initBaseTower() {
  clearSceneObjects();
  const baseMesh = makeSlab(INIT_SIZE, INIT_SIZE, 0, layerColor(0));
  const pedestal = new THREE.Mesh(
    new THREE.BoxGeometry(INIT_SIZE, 4.0, INIT_SIZE),
    new THREE.MeshStandardMaterial({ color: 0x3b4f6b, roughness: 0.55 }),
  );
  pedestal.position.y = -2.28;
  pedestal.receiveShadow = true;
  baseMesh.add(pedestal);
  towerGroup.add(baseMesh);
  stack.push({ mesh: baseMesh, x: 0, z: 0, w: INIT_SIZE, d: INIT_SIZE, y: 0 });
  targetCamY = 1.6;
  currentCamY = 1.6;
}

function spawnNextMoving() {
  const top = stack[stack.length - 1];
  const layerIdx = stack.length;
  moveAxis = layerIdx % 2 === 1 ? 'x' : 'z';
  moveDir = 1;
  moveSpeed = Math.min(7.8, 3.6 + layerIdx * 0.11);
  const y = top.y + BLOCK_HEIGHT;
  const col = layerColor(layerIdx);
  const mesh = makeSlab(top.w, top.d, y, col);
  const startX = moveAxis === 'x' ? -SWING_LIMIT : top.x;
  const startZ = moveAxis === 'z' ? -SWING_LIMIT : top.z;
  mesh.position.set(startX, y, startZ);
  towerGroup.add(mesh);
  currentBlock = { mesh, x: startX, z: startZ, w: top.w, d: top.d, y, color: col };
  targetCamY = y + 1.4;
}

function startGame() {
  initBaseTower();
  mode = 'playing';
  paused = false;
  score = 0;
  perfectStreak = 0;
  elOverlay.classList.add('hidden');
  spawnNextMoving();
  updateHud();
}

function endGame() {
  mode = 'gameover';
  audio.miss();
  const layers = Math.max(0, stack.length - 1);
  if (layers > bestLayers) bestLayers = layers;
  if (score > bestScore) bestScore = score;
  updateHud();

  elTitle.textContent = '积木塔封顶';
  elDesc.textContent = '点击或按 Space 重新挑战更高、更稳的浮空建筑！';
  elResult.style.display = 'block';
  elResult.textContent = `本次搭起 ${layers} 层 · 得分 ${score.toLocaleString('zh-CN')} · 历史最高 ${bestLayers} 层`;
  elPlayBtn.textContent = '↻ 再搭一座 (Space)';
  elOverlay.classList.remove('hidden');

  if (sdk) {
    sdk.submitScore(score, `${layers} 层`, { layers }).catch(() => {});
    sdk.saveState({ bestLayers, bestScore }).catch(() => {});
  }
}

function dropCurrentBlock() {
  if (mode !== 'playing' || !currentBlock || paused) return;
  const top = stack[stack.length - 1];
  const cur = currentBlock;
  const delta = moveAxis === 'x' ? cur.x - top.x : cur.z - top.z;
  const size = moveAxis === 'x' ? cur.w : cur.d;
  const overlap = size - Math.abs(delta);

  if (overlap <= 0.08) {
    // 完全错过，整块翻滚坠落
    towerGroup.remove(cur.mesh);
    scene.add(cur.mesh);
    debris.push({
      mesh: cur.mesh,
      vy: 0,
      rx: (Math.random() - 0.5) * 3,
      rz: (Math.random() - 0.5) * 3,
      vx: moveAxis === 'x' ? Math.sign(delta) * 1.4 : 0,
      vz: moveAxis === 'z' ? Math.sign(delta) * 1.4 : 0,
    });
    currentBlock = null;
    endGame();
    return;
  }

  towerGroup.remove(cur.mesh);

  if (Math.abs(delta) <= PERFECT_EPS) {
    // 完美对齐
    perfectStreak += 1;
    let newW = top.w;
    let newD = top.d;
    if (perfectStreak >= 4) {
      newW = Math.min(INIT_SIZE, top.w + 0.18);
      newD = Math.min(INIT_SIZE, top.d + 0.18);
    }
    const placed = makeSlab(newW, newD, cur.y, cur.color);
    placed.position.set(top.x, cur.y, top.z);
    towerGroup.add(placed);
    stack.push({ mesh: placed, x: top.x, z: top.z, w: newW, d: newD, y: cur.y });
    score += 100 + 50 * perfectStreak;
    spawnPerfectHalo(top.x, cur.y, top.z, newW, newD);
    showPerfect(perfectStreak);
    audio.perfect(perfectStreak);
  } else {
    // 精准裁切，生成掉落余块
    perfectStreak = 0;
    const newW = moveAxis === 'x' ? overlap : cur.w;
    const newD = moveAxis === 'z' ? overlap : cur.d;
    const newX = moveAxis === 'x' ? top.x + delta / 2 : cur.x;
    const newZ = moveAxis === 'z' ? top.z + delta / 2 : cur.z;

    const placed = makeSlab(newW, newD, cur.y, cur.color);
    placed.position.set(newX, cur.y, newZ);
    towerGroup.add(placed);
    stack.push({ mesh: placed, x: newX, z: newZ, w: newW, d: newD, y: cur.y });

    const cutSize = Math.abs(delta);
    const cutW = moveAxis === 'x' ? cutSize : cur.w;
    const cutD = moveAxis === 'z' ? cutSize : cur.d;
    const cutSign = Math.sign(delta);
    const cutX = moveAxis === 'x' ? newX + cutSign * (overlap / 2 + cutSize / 2) : cur.x;
    const cutZ = moveAxis === 'z' ? newZ + cutSign * (overlap / 2 + cutSize / 2) : cur.z;

    const piece = makeSlab(cutW, cutD, cur.y, cur.color);
    piece.position.set(cutX, cur.y, cutZ);
    scene.add(piece);
    debris.push({
      mesh: piece,
      vy: 0.4,
      vx: moveAxis === 'x' ? cutSign * 1.5 : 0,
      vz: moveAxis === 'z' ? cutSign * 1.5 : 0,
      rx: moveAxis === 'z' ? cutSign * 2.4 : 0.4,
      rz: moveAxis === 'x' ? -cutSign * 2.4 : 0.4,
    });

    score += 100;
    audio.place(stack.length);
  }

  currentBlock = null;
  updateHud();
  spawnNextMoving();
}

elPlayBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  startGame();
});

window.addEventListener('pointerdown', (e) => {
  if (paused || e.target === elPlayBtn) return;
  if (mode === 'playing') dropCurrentBlock();
});

window.addEventListener('keydown', (e) => {
  if (paused) return;
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    if (mode !== 'playing') startGame();
    else dropCurrentBlock();
  } else if (e.code === 'KeyR') {
    startGame();
  }
});

if (sdk) {
  sdk.loadState().then((saved) => {
    if (saved) {
      if (typeof saved.bestLayers === 'number') bestLayers = saved.bestLayers;
      if (typeof saved.bestScore === 'number') bestScore = saved.bestScore;
      updateHud();
    }
  }).catch(() => {});
  sdk.onPause(() => { paused = true; });
  sdk.onResume(() => { paused = false; lastTime = performance.now(); });
  sdk.onRestart(() => startGame());
  sdk.onThemeChange((t) => applyThemeBackground(t));
}

window.addEventListener('resize', () => {
  aspect = window.innerWidth / window.innerHeight;
  camera.left = (-frustum * aspect) / 2;
  camera.right = (frustum * aspect) / 2;
  camera.top = frustum / 2;
  camera.bottom = -frustum / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

initBaseTower();
// 待机态先摆出 3 层渐变压花塔让预览生动旋转
for (let i = 1; i <= 3; i += 1) {
  const w = INIT_SIZE - i * 0.25;
  const y = i * BLOCK_HEIGHT;
  const m = makeSlab(w, w, y, layerColor(i));
  towerGroup.add(m);
  stack.push({ mesh: m, x: 0, z: 0, w, d: w, y });
}
updateHud();

let lastTime = performance.now();
let telemetryFrames = 0;
let telemetryTimer = performance.now();

function animate(now) {
  window.requestAnimationFrame(animate);
  if (paused) return;

  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (mode === 'ready') {
    towerGroup.rotation.y += dt * 0.35;
  } else {
    towerGroup.rotation.y += (0 - towerGroup.rotation.y) * Math.min(1, dt * 8);
  }

  if (mode === 'playing' && currentBlock) {
    if (moveAxis === 'x') {
      currentBlock.x += moveDir * moveSpeed * dt;
      if (currentBlock.x > SWING_LIMIT) { currentBlock.x = SWING_LIMIT; moveDir = -1; }
      if (currentBlock.x < -SWING_LIMIT) { currentBlock.x = -SWING_LIMIT; moveDir = 1; }
      currentBlock.mesh.position.x = currentBlock.x;
    } else {
      currentBlock.z += moveDir * moveSpeed * dt;
      if (currentBlock.z > SWING_LIMIT) { currentBlock.z = SWING_LIMIT; moveDir = -1; }
      if (currentBlock.z < -SWING_LIMIT) { currentBlock.z = -SWING_LIMIT; moveDir = 1; }
      currentBlock.mesh.position.z = currentBlock.z;
    }
  }

  for (let i = debris.length - 1; i >= 0; i -= 1) {
    const d = debris[i];
    d.vy -= 18 * dt;
    d.mesh.position.x += d.vx * dt;
    d.mesh.position.y += d.vy * dt;
    d.mesh.position.z += d.vz * dt;
    d.mesh.rotation.x += d.rx * dt;
    d.mesh.rotation.z += d.rz * dt;
    if (d.mesh.position.y < currentCamY - 14) {
      scene.remove(d.mesh);
      debris.splice(i, 1);
    }
  }

  for (let i = rings.length - 1; i >= 0; i -= 1) {
    const r = rings[i];
    r.life -= dt;
    r.mesh.scale.addScalar(dt * 1.9);
    r.mesh.material.opacity = Math.max(0, r.life * 1.6);
    if (r.life <= 0) {
      scene.remove(r.mesh);
      rings.splice(i, 1);
    }
  }

  currentCamY += (targetCamY - currentCamY) * Math.min(1, dt * 5);
  camera.position.set(10, currentCamY + 8.5, 10);
  camera.lookAt(0, currentCamY, 0);

  renderer.render(scene, camera);

  telemetryFrames += 1;
  const elapsed = now - telemetryTimer;
  if (elapsed >= 700 && sdk) {
    sdk.reportTelemetry({
      fps: Math.round((telemetryFrames * 1000) / elapsed),
      frameMs: Math.round((elapsed / Math.max(1, telemetryFrames)) * 10) / 10,
      drawCalls: renderer.info.render.calls,
    });
    telemetryFrames = 0;
    telemetryTimer = now;
  }
}

window.requestAnimationFrame(animate);
