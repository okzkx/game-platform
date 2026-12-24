import * as THREE from 'three';

const sdk = window.GamePlatform;

class PrismAudio {
  constructor() { this.ctx = null; }
  vol() { return !sdk ? 0.5 : sdk.isMuted() ? 0 : sdk.getVolume(); }
  beep(freq, dur = 0.12, type = 'triangle', peak = 0.18) {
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
  paddle() { this.beep(320, 0.09, 'sine', 0.16); }
  brick(combo) { this.beep(480 + Math.min(combo, 10) * 55, 0.13, 'triangle', 0.19); }
  powerup() { this.beep(660, 0.22, 'sine', 0.2); setTimeout(() => this.beep(880, 0.22, 'sine', 0.18), 70); }
  lose() { this.beep(140, 0.3, 'sawtooth', 0.2); }
}

const audio = new PrismAudio();

const ARENA_W = 14;
const ARENA_H = 18;
const HALF_W = ARENA_W / 2;
const HALF_H = ARENA_H / 2;
const PADDLE_Z = HALF_H - 1.5;

const container = document.getElementById('canvas-wrap');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d0c1d);
scene.fog = new THREE.FogExp2(0x0d0c1d, 0.018);

const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 120);
camera.position.set(0, 17.5, 13.5);
camera.lookAt(0, 0, 1.0);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0x94a3b8, 0.75));
const topLight = new THREE.DirectionalLight(0xe0e7ff, 1.35);
topLight.position.set(6, 20, 10);
scene.add(topLight);
const ballLight = new THREE.PointLight(0x38bdf8, 3.2, 16);
ballLight.position.set(0, 1.6, 0);
scene.add(ballLight);

// 球场底板与发光边框
const board = new THREE.Mesh(
  new THREE.BoxGeometry(ARENA_W + 0.6, 0.4, ARENA_H + 0.6),
  new THREE.MeshStandardMaterial({ color: 0x161533, roughness: 0.45, metalness: 0.45 }),
);
board.position.y = -0.25;
scene.add(board);

const wallMat = new THREE.MeshStandardMaterial({
  color: 0x6366f1,
  emissive: 0x3730a3,
  emissiveIntensity: 0.65,
  metalness: 0.6,
  roughness: 0.25,
});
const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.8, ARENA_H + 0.6), wallMat);
leftWall.position.set(-HALF_W - 0.18, 0.35, 0);
scene.add(leftWall);
const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.8, ARENA_H + 0.6), wallMat);
rightWall.position.set(HALF_W + 0.18, 0.35, 0);
scene.add(rightWall);
const topWall = new THREE.Mesh(new THREE.BoxGeometry(ARENA_W + 0.9, 0.8, 0.36), wallMat);
topWall.position.set(0, 0.35, -HALF_H - 0.18);
scene.add(topWall);

// 能量挡板
let paddleWidth = 3.1;
const paddleMesh = new THREE.Mesh(
  new THREE.BoxGeometry(1, 0.48, 0.56),
  new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.75,
    metalness: 0.5,
    roughness: 0.2,
  }),
);
paddleMesh.scale.x = paddleWidth;
paddleMesh.position.set(0, 0.3, PADDLE_Z);
scene.add(paddleMesh);

const BRICK_COLORS = [0xf472b6, 0xa78bfa, 0x38bdf8, 0x34d399, 0xfbbf24];
const brickGeo = new THREE.BoxGeometry(1.52, 0.56, 0.74);
const ballGeo = new THREE.SphereGeometry(0.34, 18, 18);
const ballMat = new THREE.MeshStandardMaterial({
  color: 0xe0f2fe,
  emissive: 0x38bdf8,
  emissiveIntensity: 0.95,
  roughness: 0.1,
  metalness: 0.2,
});
const shardGeo = new THREE.OctahedronGeometry(0.16, 0);

const bricks = [];
const balls = [];
const powerups = [];
const shards = [];

let mode = 'ready'; // ready | playing | gameover
let paused = false;
let paddleX = 0;
let wideTimer = 0;
let score = 0;
let bestScore = 0;
let wave = 1;
let lives = 3;
let combo = 0;
const keys = { left: false, right: false };

const elScore = document.getElementById('score');
const elWave = document.getElementById('wave');
const elLives = document.getElementById('lives');
const elBest = document.getElementById('best');
const elBuff = document.getElementById('buff-pill');
const elOverlay = document.getElementById('overlay');
const elTitle = document.getElementById('ov-title');
const elDesc = document.getElementById('ov-desc');
const elSummary = document.getElementById('ov-summary');
const elStartBtn = document.getElementById('start-btn');

function updateHud() {
  elScore.textContent = score.toLocaleString('zh-CN');
  elWave.textContent = `Wave ${wave}`;
  elLives.textContent = '♥'.repeat(Math.max(0, lives));
  elBest.textContent = bestScore.toLocaleString('zh-CN');
  elBuff.style.display = wideTimer > 0 ? 'inline-flex' : 'none';
}

function spawnShards(pos, colorHex, count = 10) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex });
  for (let i = 0; i < count; i += 1) {
    const m = new THREE.Mesh(shardGeo, mat);
    m.position.copy(pos);
    scene.add(m);
    shards.push({
      mesh: m,
      vel: new THREE.Vector3((Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7),
      life: 0.5,
    });
  }
}

function clearDynamic() {
  for (const b of bricks) scene.remove(b.mesh);
  bricks.length = 0;
  for (const ball of balls) scene.remove(ball.mesh);
  balls.length = 0;
  for (const p of powerups) scene.remove(p.mesh);
  powerups.length = 0;
}

function spawnBall(x, z, vx, vz) {
  const mesh = new THREE.Mesh(ballGeo, ballMat);
  mesh.position.set(x, 0.36, z);
  scene.add(mesh);
  balls.push({ mesh, x, z, vx, vz });
}

function buildWave(waveNum) {
  for (const b of bricks) scene.remove(b.mesh);
  bricks.length = 0;
  const rows = Math.min(6, 4 + Math.floor((waveNum - 1) / 2));
  const cols = 7;
  const startX = -((cols - 1) * 1.72) / 2;
  const startZ = -HALF_H + 2.2;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (waveNum % 2 === 0 && (r + c) % 4 === 0) continue;
      const tough = r === 0 || (waveNum >= 2 && (r + c) % 5 === 0);
      const color = BRICK_COLORS[r % BRICK_COLORS.length];
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: tough ? 0.35 : 0.2,
        metalness: tough ? 0.65 : 0.25,
        roughness: 0.2,
      });
      const mesh = new THREE.Mesh(brickGeo, mat);
      const x = startX + c * 1.72;
      const z = startZ + r * 1.02;
      mesh.position.set(x, 0.35, z);
      scene.add(mesh);
      bricks.push({ mesh, x, z, hp: tough ? 2 : 1, color });
    }
  }
}

function spawnPowerup(x, z) {
  const kind = Math.random() < 0.5 ? 'wide' : 'multi';
  const color = kind === 'wide' ? 0x38bdf8 : 0xfacc15;
  const mesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.36, 0),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8 }),
  );
  mesh.position.set(x, 0.42, z);
  scene.add(mesh);
  powerups.push({ mesh, x, z, kind });
}

function resetBallOnPaddle() {
  for (const b of balls) scene.remove(b.mesh);
  balls.length = 0;
  const spd = Math.min(14.5, 10.2 + (wave - 1) * 0.85);
  const angle = (Math.random() - 0.5) * 0.9;
  spawnBall(paddleX, PADDLE_Z - 0.75, Math.sin(angle) * spd, -Math.cos(angle) * spd);
}

function startGame() {
  clearDynamic();
  mode = 'playing';
  paused = false;
  score = 0;
  wave = 1;
  lives = 3;
  combo = 0;
  paddleX = 0;
  wideTimer = 0;
  paddleWidth = 3.1;
  paddleMesh.scale.x = paddleWidth;
  buildWave(1);
  resetBallOnPaddle();
  elOverlay.classList.add('hidden');
  updateHud();
}

function finishGame() {
  mode = 'gameover';
  audio.lose();
  if (score > bestScore) bestScore = score;
  updateHud();
  elTitle.textContent = '挑战结束';
  elDesc.textContent = '按 Space 或点击按钮开启新一轮星际棱镜突破！';
  elSummary.style.display = 'block';
  elSummary.textContent = `最终得分 ${score.toLocaleString('zh-CN')} · 推进至 Wave ${wave} · 最高纪录 ${bestScore.toLocaleString('zh-CN')}`;
  elStartBtn.textContent = '↻ 再来一局 (Space)';
  elOverlay.classList.remove('hidden');

  if (sdk) {
    sdk.submitScore(score, `Wave ${wave}`, { wave }).catch(() => {});
    sdk.saveState({ bestScore, maxWave: wave }).catch(() => {});
  }
}

elStartBtn.addEventListener('click', () => startGame());

window.addEventListener('pointermove', (e) => {
  if (paused || mode !== 'playing') return;
  const ratio = e.clientX / Math.max(1, window.innerWidth);
  const limit = HALF_W - paddleWidth / 2 - 0.15;
  paddleX = Math.max(-limit, Math.min(limit, (ratio - 0.5) * (ARENA_W + 1.2)));
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
  if (e.code === 'Space' && mode !== 'playing' && !paused) {
    e.preventDefault();
    startGame();
  } else if (e.code === 'KeyR' && !paused) {
    startGame();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
});

if (sdk) {
  sdk.loadState().then((s) => {
    if (s && typeof s.bestScore === 'number') {
      bestScore = s.bestScore;
      updateHud();
    }
  }).catch(() => {});
  sdk.onPause(() => { paused = true; });
  sdk.onResume(() => { paused = false; lastTime = performance.now(); });
  sdk.onRestart(() => startGame());
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

buildWave(1);
updateHud();

let lastTime = performance.now();
let telemetryFrames = 0;
let telemetryTimer = performance.now();

function animate(now) {
  window.requestAnimationFrame(animate);
  if (paused) return;

  const dt = Math.min(0.04, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (mode === 'ready') {
    const t = now * 0.0015;
    paddleMesh.position.x = Math.sin(t) * 3.2;
    ballLight.position.set(Math.sin(t * 1.6) * 4, 2.0, Math.cos(t * 1.2) * 3);
  } else if (mode === 'playing') {
    if (wideTimer > 0) {
      wideTimer -= dt;
      if (wideTimer <= 0) {
        paddleWidth = 3.1;
        updateHud();
      }
    }
    paddleMesh.scale.x += (paddleWidth - paddleMesh.scale.x) * Math.min(1, dt * 10);

    const limit = HALF_W - paddleWidth / 2 - 0.15;
    if (keys.left) paddleX -= 13.5 * dt;
    if (keys.right) paddleX += 13.5 * dt;
    paddleX = Math.max(-limit, Math.min(limit, paddleX));
    paddleMesh.position.x = paddleX;

    // 弹球步进与碰撞
    for (let bi = balls.length - 1; bi >= 0; bi -= 1) {
      const b = balls[bi];
      b.x += b.vx * dt;
      b.z += b.vz * dt;

      if (b.x < -HALF_W + 0.36) { b.x = -HALF_W + 0.36; b.vx = Math.abs(b.vx); }
      if (b.x > HALF_W - 0.36) { b.x = HALF_W - 0.36; b.vx = -Math.abs(b.vx); }
      if (b.z < -HALF_H + 0.36) { b.z = -HALF_H + 0.36; b.vz = Math.abs(b.vz); }

      // 挡板碰撞
      if (
        b.vz > 0 &&
        b.z >= PADDLE_Z - 0.62 &&
        b.z <= PADDLE_Z + 0.5 &&
        Math.abs(b.x - paddleX) <= paddleWidth / 2 + 0.34
      ) {
        const hitRatio = Math.max(-1, Math.min(1, (b.x - paddleX) / (paddleWidth / 2)));
        const spd = Math.hypot(b.vx, b.vz);
        const angle = hitRatio * 1.05;
        b.vx = Math.sin(angle) * spd;
        b.vz = -Math.abs(Math.cos(angle) * spd);
        b.z = PADDLE_Z - 0.64;
        combo = 0;
        audio.paddle();
      }

      // 晶砖碰撞
      for (let i = bricks.length - 1; i >= 0; i -= 1) {
        const br = bricks[i];
        const dx = b.x - br.x;
        const dz = b.z - br.z;
        if (Math.abs(dx) < 1.08 && Math.abs(dz) < 0.72) {
          if (Math.abs(dx) / 1.08 > Math.abs(dz) / 0.72) b.vx = -b.vx;
          else b.vz = -b.vz;

          br.hp -= 1;
          combo += 1;
          audio.brick(combo);
          if (br.hp <= 0) {
            score += 80 + Math.min(combo, 8) * 15;
            spawnShards(br.mesh.position, br.color, 9);
            if (Math.random() < 0.22) spawnPowerup(br.x, br.z);
            scene.remove(br.mesh);
            bricks.splice(i, 1);
          } else {
            score += 30;
            br.mesh.material.emissiveIntensity = 0.75;
            br.mesh.scale.set(0.94, 0.9, 0.94);
          }
          if (score > bestScore) bestScore = score;
          updateHud();
          break;
        }
      }

      b.mesh.position.set(b.x, 0.36, b.z);

      if (b.z > HALF_H + 1.2) {
        scene.remove(b.mesh);
        balls.splice(bi, 1);
      }
    }

    if (balls.length > 0) {
      ballLight.position.set(balls[0].x, 1.8, balls[0].z);
    }

    // 道具掉落
    for (let pi = powerups.length - 1; pi >= 0; pi -= 1) {
      const p = powerups[pi];
      p.z += 5.2 * dt;
      p.mesh.position.z = p.z;
      p.mesh.rotation.y += dt * 3.5;
      if (Math.abs(p.z - PADDLE_Z) < 0.75 && Math.abs(p.x - paddleX) < paddleWidth / 2 + 0.45) {
        audio.powerup();
        if (p.kind === 'wide') {
          paddleWidth = 4.8;
          wideTimer = 12;
        } else if (balls.length > 0 && balls.length < 6) {
          const ref = balls[0];
          const spd = Math.hypot(ref.vx, ref.vz);
          spawnBall(ref.x, ref.z, spd * 0.48, -Math.abs(spd * 0.86));
          spawnBall(ref.x, ref.z, -spd * 0.48, -Math.abs(spd * 0.86));
        }
        updateHud();
        scene.remove(p.mesh);
        powerups.splice(pi, 1);
      } else if (p.z > HALF_H + 1) {
        scene.remove(p.mesh);
        powerups.splice(pi, 1);
      }
    }

    // 检查过关或失球
    if (bricks.length === 0) {
      wave += 1;
      lives = Math.min(5, lives + 1);
      score += 500;
      buildWave(wave);
      resetBallOnPaddle();
      updateHud();
    } else if (balls.length === 0) {
      lives -= 1;
      updateHud();
      if (lives <= 0) {
        finishGame();
      } else {
        audio.lose();
        resetBallOnPaddle();
      }
    }
  }

  // 碎晶粒子
  for (let i = shards.length - 1; i >= 0; i -= 1) {
    const s = shards[i];
    s.life -= dt;
    s.mesh.position.addScaledVector(s.vel, dt);
    s.vel.y -= 13 * dt;
    s.mesh.rotation.x += dt * 5;
    s.mesh.rotation.y += dt * 4;
    s.mesh.scale.setScalar(Math.max(0.01, s.life * 2));
    if (s.life <= 0) {
      scene.remove(s.mesh);
      shards.splice(i, 1);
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
