import * as THREE from 'three';

const sdk = window.GamePlatform;
const LANES = [-2.5, 0, 2.5];

// ===== 程序化 WebAudio 合成音效（零外部音频文件） =====
class SynthAudio {
  constructor() {
    this.ctx = null;
  }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }
  vol() {
    if (!sdk) return 0.5;
    return sdk.isMuted() ? 0 : sdk.getVolume();
  }
  tone(freq, endFreq, dur, type = 'triangle', gainPeak = 0.22) {
    const v = this.vol();
    if (v <= 0.001) return;
    this.ensure();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak * v, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
  lane() { this.tone(360, 520, 0.08, 'sine', 0.12); }
  jump() { this.tone(240, 620, 0.16, 'triangle', 0.16); }
  crystal(combo) {
    const base = 540 + Math.min(combo, 5) * 90;
    this.tone(base, base * 1.45, 0.14, 'sine', 0.2);
  }
  shield() { this.tone(420, 840, 0.28, 'triangle', 0.2); }
  hit() { this.tone(180, 48, 0.32, 'sawtooth', 0.26); }
}

const audio = new SynthAudio();

// ===== Three.js 场景搭建 =====
const container = document.getElementById('canvas-wrap');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b18);
scene.fog = new THREE.FogExp2(0x070b18, 0.017);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 180);
camera.position.set(0, 4.4, 8.2);
camera.lookAt(0, 1.1, -12);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0x88b4ff, 0.7));
const dirLight = new THREE.DirectionalLight(0x7dd3fc, 1.45);
dirLight.position.set(6, 14, 8);
scene.add(dirLight);
const rimLight = new THREE.PointLight(0xf43f5e, 1.8, 35);
rimLight.position.set(0, 5, -18);
scene.add(rimLight);

// 远景落日与星空
const sunGeo = new THREE.CircleGeometry(14, 36);
const sunMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, fog: false });
const sunMesh = new THREE.Mesh(sunGeo, sunMat);
sunMesh.position.set(0, 12, -108);
scene.add(sunMesh);

const starPos = [];
for (let i = 0; i < 420; i += 1) {
  starPos.push((Math.random() - 0.5) * 140, 4 + Math.random() * 55, -20 - Math.random() * 110);
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xbae6fd, size: 0.35 })));

// 赛博霓虹跑道
const trackFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(9.6, 140),
  new THREE.MeshStandardMaterial({ color: 0x0e172e, roughness: 0.45, metalness: 0.55 }),
);
trackFloor.rotation.x = -Math.PI / 2;
trackFloor.position.set(0, 0, -52);
scene.add(trackFloor);

const railMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
for (const rx of [-4.6, 4.6]) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 140), railMat);
  rail.position.set(rx, 0.14, -52);
  scene.add(rail);
}

// 流动横向光栅条
const gridStripes = [];
const stripeGeo = new THREE.BoxGeometry(9.0, 0.03, 0.16);
const stripeMat = new THREE.MeshBasicMaterial({ color: 0x1e3a8a });
for (let i = 0; i < 24; i += 1) {
  const m = new THREE.Mesh(stripeGeo, stripeMat);
  m.position.set(0, 0.02, 6 - i * 5);
  scene.add(m);
  gridStripes.push(m);
}

// 车道虚线
const dividerMat = new THREE.MeshBasicMaterial({ color: 0x1d4ed8 });
for (const dx of [-1.25, 1.25]) {
  const line = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 140), dividerMat);
  line.position.set(dx, 0.02, -52);
  scene.add(line);
}

// 玩家 3D 发光梭艇
const playerGroup = new THREE.Group();
const hull = new THREE.Mesh(
  new THREE.ConeGeometry(0.68, 2.2, 4),
  new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0369a1,
    emissiveIntensity: 0.7,
    roughness: 0.2,
    metalness: 0.8,
  }),
);
hull.rotation.x = -Math.PI / 2;
hull.rotation.z = Math.PI / 4;
hull.position.y = 0.65;
playerGroup.add(hull);

const wing = new THREE.Mesh(
  new THREE.BoxGeometry(1.75, 0.12, 0.65),
  new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    metalness: 0.7,
    roughness: 0.25,
  }),
);
wing.position.set(0, 0.55, 0.35);
playerGroup.add(wing);

const thruster = new THREE.Mesh(
  new THREE.SphereGeometry(0.28, 12, 12),
  new THREE.MeshBasicMaterial({ color: 0xfbbf24 }),
);
thruster.position.set(0, 0.6, 1.12);
playerGroup.add(thruster);

const shieldRing = new THREE.Mesh(
  new THREE.TorusGeometry(1.15, 0.06, 10, 28),
  new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.85 }),
);
shieldRing.rotation.x = Math.PI / 2;
shieldRing.position.y = 0.65;
shieldRing.visible = false;
playerGroup.add(shieldRing);

scene.add(playerGroup);

// ===== 障碍、晶石与粒子池 =====
const entities = [];
const particles = [];

const pillarGeo = new THREE.BoxGeometry(1.45, 2.6, 1.1);
const pillarMat = new THREE.MeshStandardMaterial({
  color: 0xf43f5e,
  emissive: 0x9f1239,
  emissiveIntensity: 0.85,
  roughness: 0.3,
});
const gateGeo = new THREE.BoxGeometry(2.1, 0.95, 0.55);
const gateMat = new THREE.MeshStandardMaterial({
  color: 0xf59e0b,
  emissive: 0xb45309,
  emissiveIntensity: 0.8,
  roughness: 0.3,
});
const crystalGeo = new THREE.OctahedronGeometry(0.46, 0);
const crystalMat = new THREE.MeshStandardMaterial({
  color: 0xfde047,
  emissive: 0xca8a04,
  emissiveIntensity: 0.9,
  metalness: 0.4,
  roughness: 0.15,
});
const shieldOrbGeo = new THREE.IcosahedronGeometry(0.45, 0);
const shieldOrbMat = new THREE.MeshStandardMaterial({
  color: 0x34d399,
  emissive: 0x059669,
  emissiveIntensity: 0.95,
});
const burstGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);

function spawnBurst(pos, colorHex, count = 14) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex });
  for (let i = 0; i < count; i += 1) {
    const m = new THREE.Mesh(burstGeo, mat);
    m.position.copy(pos);
    const vel = new THREE.Vector3(
      (Math.random() - 0.5) * 8,
      1.5 + Math.random() * 6,
      (Math.random() - 0.5) * 8,
    );
    scene.add(m);
    particles.push({ mesh: m, vel, life: 0.55 });
  }
}

// ===== 游戏状态 =====
let mode = 'ready'; // ready | playing | gameover
let paused = false;
let laneIndex = 1;
let playerX = 0;
let playerY = 0;
let velY = 0;
let speed = 22;
let distance = 0;
let score = 0;
let bestScore = 0;
let combo = 1;
let comboTimer = 0;
let hasShield = false;
let spawnTimer = 0;
let shakeTime = 0;

const elScore = document.getElementById('score');
const elDist = document.getElementById('dist');
const elCombo = document.getElementById('combo');
const elBest = document.getElementById('best');
const elSpeed = document.getElementById('speed');
const elShield = document.getElementById('shield-pill');
const elOverlay = document.getElementById('overlay');
const elOverlayTitle = document.getElementById('overlay-title');
const elOverlayDesc = document.getElementById('overlay-desc');
const elOverlaySummary = document.getElementById('overlay-summary');
const elStartBtn = document.getElementById('start-btn');

function updateHud() {
  elScore.textContent = Math.floor(score).toLocaleString('zh-CN');
  elDist.textContent = `${Math.floor(distance)} m`;
  elCombo.textContent = `x${combo}`;
  elBest.textContent = Math.floor(bestScore).toLocaleString('zh-CN');
  elSpeed.textContent = `${(speed / 22).toFixed(1)}x`;
  elShield.style.display = hasShield ? 'inline-flex' : 'none';
}

function clearEntities() {
  for (const e of entities) scene.remove(e.mesh);
  entities.length = 0;
}

function startGame() {
  clearEntities();
  mode = 'playing';
  paused = false;
  laneIndex = 1;
  playerX = 0;
  playerY = 0;
  velY = 0;
  speed = 22;
  distance = 0;
  score = 0;
  combo = 1;
  comboTimer = 0;
  hasShield = false;
  shieldRing.visible = false;
  spawnTimer = 0.6;
  shakeTime = 0;
  elOverlay.classList.add('hidden');
  updateHud();
}

function finishGame() {
  mode = 'gameover';
  audio.hit();
  spawnBurst(playerGroup.position, 0xf43f5e, 24);
  const finalScore = Math.floor(score);
  if (finalScore > bestScore) bestScore = finalScore;
  updateHud();

  elOverlayTitle.textContent = '冲刺结束';
  elOverlayDesc.textContent = '按 Space 或点击下方按钮立刻开启下一轮光轨冲刺！';
  elOverlaySummary.style.display = 'block';
  elOverlaySummary.textContent = `本局得分 ${finalScore.toLocaleString('zh-CN')} · 距离 ${Math.floor(distance)} m · 最高纪录 ${bestScore.toLocaleString('zh-CN')}`;
  elStartBtn.textContent = '↻ 再来一局 (Space)';
  elOverlay.classList.remove('hidden');

  if (sdk) {
    sdk.submitScore(finalScore, `${Math.floor(distance)} m`, { distance: Math.floor(distance) }).catch(() => {});
    sdk.saveState({ bestScore, lastDistance: Math.floor(distance) }).catch(() => {});
  }
}

function spawnWave() {
  const z = -98;
  const pattern = Math.random();

  if (pattern < 0.45) {
    // 双高柱留一安全道 + 安全道放晶石
    const safeLane = Math.floor(Math.random() * 3);
    for (let i = 0; i < 3; i += 1) {
      if (i === safeLane) {
        const mesh = new THREE.Mesh(crystalGeo, crystalMat);
        mesh.position.set(LANES[i], 1.05, z);
        scene.add(mesh);
        entities.push({ kind: 'crystal', lane: i, mesh });
      } else {
        const mesh = new THREE.Mesh(pillarGeo, pillarMat);
        mesh.position.set(LANES[i], 1.3, z);
        scene.add(mesh);
        entities.push({ kind: 'pillar', lane: i, mesh });
      }
    }
  } else if (pattern < 0.78) {
    // 琥珀矮栅（可跳越）+ 顶部晶石
    const lane = Math.floor(Math.random() * 3);
    const gate = new THREE.Mesh(gateGeo, gateMat);
    gate.position.set(LANES[lane], 0.48, z);
    scene.add(gate);
    entities.push({ kind: 'gate', lane, mesh: gate });

    const crystal = new THREE.Mesh(crystalGeo, crystalMat);
    crystal.position.set(LANES[lane], 2.25, z);
    scene.add(crystal);
    entities.push({ kind: 'crystal', lane, mesh: crystal });
  } else {
    // 单高柱 + 护盾或双晶石
    const blockLane = Math.floor(Math.random() * 3);
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(LANES[blockLane], 1.3, z);
    scene.add(pillar);
    entities.push({ kind: 'pillar', lane: blockLane, mesh: pillar });

    const rewardLane = (blockLane + 1 + Math.floor(Math.random() * 2)) % 3;
    if (!hasShield && Math.random() < 0.26) {
      const orb = new THREE.Mesh(shieldOrbGeo, shieldOrbMat);
      orb.position.set(LANES[rewardLane], 1.05, z - 2);
      scene.add(orb);
      entities.push({ kind: 'shield', lane: rewardLane, mesh: orb });
    } else {
      const crystal = new THREE.Mesh(crystalGeo, crystalMat);
      crystal.position.set(LANES[rewardLane], 1.05, z - 2);
      scene.add(crystal);
      entities.push({ kind: 'crystal', lane: rewardLane, mesh: crystal });
    }
  }
}

// ===== 操控事件 =====
elStartBtn.addEventListener('click', () => startGame());

window.addEventListener('keydown', (e) => {
  if (paused) return;
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault();
    if (mode !== 'playing') {
      startGame();
      return;
    }
    if (playerY <= 0.05) {
      velY = 12.8;
      audio.jump();
    }
  } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
    e.preventDefault();
    if (mode === 'playing' && laneIndex > 0) {
      laneIndex -= 1;
      audio.lane();
    }
  } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
    e.preventDefault();
    if (mode === 'playing' && laneIndex < 2) {
      laneIndex += 1;
      audio.lane();
    }
  } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
    if (mode === 'playing' && playerY > 0.05) {
      velY = Math.min(velY, -16);
    }
  } else if (e.code === 'KeyR') {
    startGame();
  }
});

// 接入 GP_GAME_SDK
if (sdk) {
  sdk.loadState().then((saved) => {
    if (saved && typeof saved.bestScore === 'number') {
      bestScore = saved.bestScore;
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

// ===== 主渲染循环 =====
let lastTime = performance.now();
let telemetryFrames = 0;
let telemetryTimer = performance.now();

function animate(now) {
  window.requestAnimationFrame(animate);
  if (paused) return;

  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  const scrollSpeed = mode === 'playing' ? speed : 12;
  for (const s of gridStripes) {
    s.position.z += scrollSpeed * dt;
    if (s.position.z > 8) s.position.z -= 120;
  }

  // 引擎脉动
  const pulse = 0.85 + Math.sin(now * 0.018) * 0.22;
  thruster.scale.setScalar(pulse);
  shieldRing.rotation.z += dt * 2.4;

  if (mode === 'ready') {
    playerGroup.position.set(Math.sin(now * 0.0016) * 1.4, 0.2 + Math.sin(now * 0.004) * 0.14, 0);
    playerGroup.rotation.z = -Math.cos(now * 0.0016) * 0.18;
  } else if (mode === 'playing') {
    speed = Math.min(44, 22 + distance * 0.012);
    distance += speed * dt;
    score += speed * dt * 1.4;
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) combo = 1;
    }

    const targetX = LANES[laneIndex];
    const diffX = targetX - playerX;
    playerX += diffX * Math.min(1, dt * 15);
    playerGroup.rotation.z = -diffX * 0.22;

    if (playerY > 0 || velY > 0) {
      playerY += velY * dt;
      velY -= 32 * dt;
      if (playerY <= 0) {
        playerY = 0;
        velY = 0;
      }
    }
    playerGroup.position.set(playerX, playerY, 0);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnWave();
      spawnTimer = Math.max(0.42, 1.08 - (speed - 22) * 0.025);
    }

    for (let i = entities.length - 1; i >= 0; i -= 1) {
      const ent = entities[i];
      ent.mesh.position.z += speed * dt;
      if (ent.kind === 'crystal' || ent.kind === 'shield') {
        ent.mesh.rotation.y += dt * 3.1;
        ent.mesh.rotation.x += dt * 1.3;
      }

      const dz = Math.abs(ent.mesh.position.z);
      const dx = Math.abs(ent.mesh.position.x - playerX);

      if (dz < 1.15 && dx < 1.05) {
        if (ent.kind === 'crystal') {
          if (Math.abs(ent.mesh.position.y - (playerY + 0.7)) < 1.35) {
            combo = Math.min(5, combo + 1);
            comboTimer = 3.5;
            score += 100 * combo;
            audio.crystal(combo);
            spawnBurst(ent.mesh.position, 0xfde047, 10);
            scene.remove(ent.mesh);
            entities.splice(i, 1);
            continue;
          }
        } else if (ent.kind === 'shield') {
          hasShield = true;
          shieldRing.visible = true;
          audio.shield();
          spawnBurst(ent.mesh.position, 0x34d399, 14);
          scene.remove(ent.mesh);
          entities.splice(i, 1);
          continue;
        } else if (ent.kind === 'gate') {
          if (playerY < 0.82) {
            if (hasShield) {
              hasShield = false;
              shieldRing.visible = false;
              shakeTime = 0.25;
              audio.hit();
              spawnBurst(ent.mesh.position, 0x34d399, 16);
              scene.remove(ent.mesh);
              entities.splice(i, 1);
              continue;
            }
            finishGame();
            break;
          }
        } else if (ent.kind === 'pillar') {
          if (hasShield) {
            hasShield = false;
            shieldRing.visible = false;
            shakeTime = 0.25;
            audio.hit();
            spawnBurst(ent.mesh.position, 0x34d399, 16);
            scene.remove(ent.mesh);
            entities.splice(i, 1);
            continue;
          }
          finishGame();
          break;
        }
      }

      if (ent.mesh.position.z > 12) {
        scene.remove(ent.mesh);
        entities.splice(i, 1);
      }
    }

    if (score > bestScore) bestScore = score;
    updateHud();
  }

  // 粒子更新
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.vel.y -= 14 * dt;
    p.mesh.scale.setScalar(Math.max(0.01, p.life * 1.8));
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
    }
  }

  // 镜头跟随与轻震
  let camX = playerX * 0.28;
  let camY = 4.4 + playerY * 0.22;
  if (shakeTime > 0) {
    shakeTime -= dt;
    camX += (Math.random() - 0.5) * 0.45;
    camY += (Math.random() - 0.5) * 0.35;
  }
  camera.position.set(camX, camY, 8.2);
  camera.lookAt(playerX * 0.2, 1.1, -12);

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

updateHud();
window.requestAnimationFrame(animate);
