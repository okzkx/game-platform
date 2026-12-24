import * as THREE from 'three';

const sdk = window.GamePlatform;

class WoodAudio {
  constructor() { this.ctx = null; }
  vol() { return !sdk ? 0.5 : sdk.isMuted() ? 0 : sdk.getVolume(); }
  tone(freq, dur = 0.12, type = 'sine', peak = 0.16) {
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
    g.gain.linearRampToValueAtTime(peak * v, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
  bump() { this.tone(190, 0.06, 'triangle', 0.12); }
  fall() { this.tone(160, 0.28, 'sawtooth', 0.16); }
  win() {
    this.tone(523.25, 0.16, 'triangle', 0.2);
    setTimeout(() => this.tone(659.25, 0.16, 'triangle', 0.2), 90);
    setTimeout(() => this.tone(783.99, 0.26, 'sine', 0.22), 180);
  }
}

const audio = new WoodAudio();

const BOARD_W = 12;
const BOARD_H = 9;
const HALF_W = BOARD_W / 2;
const HALF_H = BOARD_H / 2;
const BALL_R = 0.36;

// 5 个递增物理迷宫关卡：墙体 [cx, cz, w, d]，陷阱 [x, z]
const LEVELS = [
  {
    name: '初试平衡',
    start: [-4.6, -3.1],
    goal: [4.6, 3.1],
    walls: [
      [-1.8, -1.2, 0.45, 6.2],
      [1.8, 1.2, 0.45, 6.2],
    ],
    holes: [[-3.4, 2.2], [0, -2.5], [3.5, -2.1]],
  },
  {
    name: '双桥迂回',
    start: [-4.7, 3.2],
    goal: [4.7, -3.2],
    walls: [
      [-2.5, 0.9, 0.45, 6.6],
      [0, -1.0, 0.45, 6.4],
      [2.5, 1.0, 0.45, 6.4],
    ],
    holes: [[-3.7, -2.6], [-1.2, 2.8], [1.2, -2.8], [3.8, 2.5]],
  },
  {
    name: '十字回廊',
    start: [-4.7, -3.2],
    goal: [0, 0],
    walls: [
      [-2.2, -1.8, 5.2, 0.42],
      [2.2, 1.8, 5.2, 0.42],
      [-2.2, 1.8, 0.42, 4.2],
      [2.2, -1.8, 0.42, 4.2],
    ],
    holes: [[-4.5, 3.1], [4.5, -3.1], [0, -3.2], [0, 3.2], [-3.8, 0.1]],
  },
  {
    name: '窄道惊魂',
    start: [-4.8, 0],
    goal: [4.8, 0],
    walls: [
      [-2.8, -2.2, 0.42, 4.0],
      [-2.8, 2.5, 0.42, 3.4],
      [-0.4, 0, 0.42, 5.4],
      [2.1, -2.3, 0.42, 3.8],
      [2.1, 2.3, 0.42, 3.8],
    ],
    holes: [[-1.6, -2.6], [-1.6, 2.6], [0.9, -2.6], [0.9, 2.6], [3.6, -2.4], [3.6, 2.4]],
  },
  {
    name: '大师棋盘',
    start: [-4.8, -3.3],
    goal: [4.8, 3.3],
    walls: [
      [-3.1, -0.8, 0.42, 6.8],
      [-0.8, 0.9, 0.42, 6.8],
      [1.4, -0.8, 0.42, 6.8],
      [3.5, 0.9, 0.42, 6.8],
    ],
    holes: [
      [-4.4, 1.6], [-1.9, -2.8], [-1.9, 2.5],
      [0.3, -2.4], [0.3, 2.8], [2.5, -2.8], [2.5, 1.2], [4.5, -2.2],
    ],
  },
];

const container = document.getElementById('canvas-wrap');
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 14.2, 8.6);
camera.lookAt(0, 0, 0.2);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xfffdf2, 0x8c7350, 0.95));
const dir = new THREE.DirectionalLight(0xfff6dc, 1.3);
dir.position.set(7, 16, 8);
dir.castShadow = true;
dir.shadow.mapSize.set(1024, 1024);
dir.shadow.camera.left = -9;
dir.shadow.camera.right = 9;
dir.shadow.camera.top = 9;
dir.shadow.camera.bottom = -9;
scene.add(dir);

function applyTheme(t) {
  scene.background = new THREE.Color(t === 'dark' ? 0x151821 : t === 'warm_beige' ? 0xf7f1df : 0xf2ead2);
}
applyTheme(sdk ? sdk.getTheme() : 'light');

// 可倾转的整块 3D 胡桃木迷宫组
const boardGroup = new THREE.Group();
scene.add(boardGroup);

const woodDeck = new THREE.Mesh(
  new THREE.BoxGeometry(BOARD_W, 0.4, BOARD_H),
  new THREE.MeshStandardMaterial({ color: 0xd9bb8b, roughness: 0.55, metalness: 0.05 }),
);
woodDeck.position.y = -0.2;
woodDeck.receiveShadow = true;
boardGroup.add(woodDeck);

const frameMat = new THREE.MeshStandardMaterial({ color: 0x6b421c, roughness: 0.45, metalness: 0.1 });
const borderSpecs = [
  [0, -HALF_H - 0.25, BOARD_W + 1.0, 0.5],
  [0, HALF_H + 0.25, BOARD_W + 1.0, 0.5],
  [-HALF_W - 0.25, 0, 0.5, BOARD_H],
  [HALF_W + 0.25, 0, 0.5, BOARD_H],
];
for (const [bx, bz, bw, bd] of borderSpecs) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.95, bd), frameMat);
  m.position.set(bx, 0.22, bz);
  m.castShadow = true;
  m.receiveShadow = true;
  boardGroup.add(m);
}

const levelGroup = new THREE.Group();
boardGroup.add(levelGroup);

const ballMesh = new THREE.Mesh(
  new THREE.SphereGeometry(BALL_R, 24, 24),
  new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.18 }),
);
ballMesh.castShadow = true;
boardGroup.add(ballMesh);

const goalRing = new THREE.Mesh(
  new THREE.TorusGeometry(0.56, 0.09, 12, 28),
  new THREE.MeshStandardMaterial({ color: 0x16794f, emissive: 0x10b981, emissiveIntensity: 0.9 }),
);
goalRing.rotation.x = Math.PI / 2;
boardGroup.add(goalRing);

let levelIdx = 0;
let unlockedLevel = 1;
let totalScore = 0;
let bestScore = 0;
let levelTime = 0;
let mode = 'ready'; // ready | playing | won
let paused = false;

let bx = 0, bz = 0, vx = 0, vz = 0;
let tiltX = 0, tiltZ = 0;
let falling = 0;
const keys = { up: false, down: false, left: false, right: false };

const elLevelLabel = document.getElementById('level-label');
const elTimer = document.getElementById('timer');
const elScore = document.getElementById('score');
const elLevelPills = document.getElementById('level-pills');
const elOverlay = document.getElementById('overlay');
const elTitle = document.getElementById('ov-title');
const elDesc = document.getElementById('ov-desc');
const elSummary = document.getElementById('ov-summary');
const elStartBtn = document.getElementById('start-btn');

function renderLevelPills() {
  elLevelPills.innerHTML = '';
  for (let i = 0; i < LEVELS.length; i += 1) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `lvl-btn ${i === levelIdx ? 'active' : ''}`;
    btn.textContent = String(i + 1);
    btn.disabled = i + 1 > unlockedLevel;
    btn.title = `第 ${i + 1} 关：${LEVELS[i].name}`;
    btn.addEventListener('click', () => {
      loadLevel(i);
      startPlaying();
    });
    elLevelPills.appendChild(btn);
  }
}

function updateHud() {
  elLevelLabel.textContent = `第 ${levelIdx + 1} / ${LEVELS.length} 关 · ${LEVELS[levelIdx].name}`;
  elTimer.textContent = `${levelTime.toFixed(1)} s`;
  elScore.textContent = totalScore.toLocaleString('zh-CN');
  renderLevelPills();
}

function loadLevel(idx) {
  levelIdx = Math.max(0, Math.min(LEVELS.length - 1, idx));
  while (levelGroup.children.length > 0) levelGroup.remove(levelGroup.children[0]);

  const lvl = LEVELS[levelIdx];
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x7c4d21, roughness: 0.48 });
  for (const [wx, wz, ww, wd] of lvl.walls) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.68, wd), wallMat);
    m.position.set(wx, 0.34, wz);
    m.castShadow = true;
    m.receiveShadow = true;
    levelGroup.add(m);
  }

  const holeGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.08, 22);
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x1a100c });
  const rimGeo = new THREE.RingGeometry(0.45, 0.56, 22);
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xc23030, side: THREE.DoubleSide });
  for (const [hx, hz] of lvl.holes) {
    const h = new THREE.Mesh(holeGeo, holeMat);
    h.position.set(hx, 0.01, hz);
    levelGroup.add(h);
    const r = new THREE.Mesh(rimGeo, rimMat);
    r.rotation.x = -Math.PI / 2;
    r.position.set(hx, 0.055, hz);
    levelGroup.add(r);
  }

  goalRing.position.set(lvl.goal[0], 0.14, lvl.goal[1]);
  resetBall();
  updateHud();
}

function resetBall() {
  const lvl = LEVELS[levelIdx];
  bx = lvl.start[0];
  bz = lvl.start[1];
  vx = 0;
  vz = 0;
  falling = 0;
  tiltX = 0;
  tiltZ = 0;
  levelTime = 0;
  ballMesh.position.set(bx, BALL_R, bz);
}

function startPlaying() {
  mode = 'playing';
  paused = false;
  resetBall();
  elOverlay.classList.add('hidden');
  updateHud();
}

function onLevelComplete() {
  audio.win();
  const timeBonus = Math.max(200, Math.round(1200 - levelTime * 35));
  totalScore += timeBonus;
  if (totalScore > bestScore) bestScore = totalScore;

  const isLast = levelIdx >= LEVELS.length - 1;
  if (levelIdx + 2 > unlockedLevel) {
    unlockedLevel = Math.min(LEVELS.length, levelIdx + 2);
  }
  if (sdk) {
    sdk.saveState({ unlockedLevel, bestScore, lastLevel: levelIdx + 1 }).catch(() => {});
    sdk.submitScore(totalScore, `通第 ${levelIdx + 1} 关`, { level: levelIdx + 1 }).catch(() => {});
  }

  mode = 'won';
  updateHud();
  elTitle.textContent = isLast ? '全 5 关大师通关！' : `第 ${levelIdx + 1} 关通过！`;
  elDesc.textContent = isLast
    ? '恭喜以卓越平衡感征服全部 5 座胡桃木物理迷宫！'
    : `下一关「${LEVELS[levelIdx + 1].name}」已解锁并自动保存进度。`;
  elSummary.style.display = 'block';
  elSummary.textContent = `本关用时 ${levelTime.toFixed(1)} 秒 · 获得 ${timeBonus} 分 · 累计总分 ${totalScore.toLocaleString('zh-CN')}`;
  elStartBtn.textContent = isLast ? '↻ 重玩第 1 关 (Space)' : `▶ 进入第 ${levelIdx + 2} 关 (Space)`;
  elOverlay.classList.remove('hidden');
}

elStartBtn.addEventListener('click', () => {
  if (mode === 'won') {
    if (levelIdx < LEVELS.length - 1) loadLevel(levelIdx + 1);
    else { totalScore = 0; loadLevel(0); }
  }
  startPlaying();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = true;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = true;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = true;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = true;
  if (e.code === 'Space' && mode !== 'playing' && !paused) {
    e.preventDefault();
    elStartBtn.click();
  } else if (e.code === 'KeyR' && !paused) {
    resetBall();
  } else if (/^Digit[1-5]$/.test(e.code) && !paused) {
    const num = Number(e.code.slice(5));
    if (num <= unlockedLevel) {
      loadLevel(num - 1);
      startPlaying();
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = false;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = false;
});

if (sdk) {
  sdk.loadState().then((s) => {
    if (s) {
      if (typeof s.unlockedLevel === 'number') unlockedLevel = Math.max(1, Math.min(LEVELS.length, s.unlockedLevel));
      if (typeof s.bestScore === 'number') bestScore = s.bestScore;
      renderLevelPills();
    }
  }).catch(() => {});
  sdk.onPause(() => { paused = true; });
  sdk.onResume(() => { paused = false; lastTime = performance.now(); });
  sdk.onRestart(() => { totalScore = 0; loadLevel(0); startPlaying(); });
  sdk.onThemeChange((t) => applyTheme(t));
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

loadLevel(0);

let lastTime = performance.now();
let telemetryFrames = 0;
let telemetryTimer = performance.now();

function resolveWallCollisions(lvl) {
  let bounced = false;
  for (const [wx, wz, ww, wd] of lvl.walls) {
    const hw = ww / 2;
    const hd = wd / 2;
    const closestX = Math.max(wx - hw, Math.min(bx, wx + hw));
    const closestZ = Math.max(wz - hd, Math.min(bz, wz + hd));
    const dx = bx - closestX;
    const dz = bz - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < BALL_R * BALL_R && distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const pen = BALL_R - dist;
      bx += nx * pen;
      bz += nz * pen;
      const vn = vx * nx + vz * nz;
      if (vn < 0) {
        vx -= 1.45 * vn * nx;
        vz -= 1.45 * vn * nz;
        if (Math.abs(vn) > 1.2) bounced = true;
      }
    }
  }
  if (bounced) audio.bump();
}

function animate(now) {
  window.requestAnimationFrame(animate);
  if (paused) return;

  const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  goalRing.rotation.z += dt * 2.5;

  if (mode === 'ready') {
    boardGroup.rotation.x = Math.sin(now * 0.0012) * 0.06;
    boardGroup.rotation.z = Math.cos(now * 0.001) * 0.07;
  } else if (mode === 'playing') {
    const maxTilt = 0.24;
    const targetTiltX = (keys.down ? maxTilt : 0) - (keys.up ? maxTilt : 0);
    const targetTiltZ = (keys.left ? maxTilt : 0) - (keys.right ? maxTilt : 0);
    tiltX += (targetTiltX - tiltX) * Math.min(1, dt * 8.5);
    tiltZ += (targetTiltZ - tiltZ) * Math.min(1, dt * 8.5);
    boardGroup.rotation.x = tiltX;
    boardGroup.rotation.z = tiltZ;

    if (falling > 0) {
      falling += dt;
      ballMesh.position.y = BALL_R - falling * 5.2;
      if (falling > 0.42) {
        resetBall();
      }
    } else {
      levelTime += dt;
      elTimer.textContent = `${levelTime.toFixed(1)} s`;

      const gravity = 28;
      vx += -Math.sin(tiltZ) * gravity * dt;
      vz += Math.sin(tiltX) * gravity * dt;
      const damping = Math.exp(-1.55 * dt);
      vx *= damping;
      vz *= damping;

      bx += vx * dt;
      bz += vz * dt;

      // 外边框反弹
      const limX = HALF_W - BALL_R;
      const limZ = HALF_H - BALL_R;
      if (bx < -limX) { bx = -limX; vx = Math.abs(vx) * 0.45; }
      if (bx > limX) { bx = limX; vx = -Math.abs(vx) * 0.45; }
      if (bz < -limZ) { bz = -limZ; vz = Math.abs(vz) * 0.45; }
      if (bz > limZ) { bz = limZ; vz = -Math.abs(vz) * 0.45; }

      const lvl = LEVELS[levelIdx];
      resolveWallCollisions(lvl);

      ballMesh.position.set(bx, BALL_R, bz);
      ballMesh.rotation.z -= (vx * dt) / BALL_R;
      ballMesh.rotation.x += (vz * dt) / BALL_R;

      // 检查陷阱洞
      for (const [hx, hz] of lvl.holes) {
        if (Math.hypot(bx - hx, bz - hz) < 0.44) {
          falling = 0.01;
          audio.fall();
          break;
        }
      }

      // 检查翡翠传送门
      if (falling === 0 && Math.hypot(bx - lvl.goal[0], bz - lvl.goal[1]) < 0.58) {
        onLevelComplete();
      }
    }
  }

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
