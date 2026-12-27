/**
 * 零 GC 海拔生态与特效实例池：纸艺飞鸟、暮空天灯、双层完美香槟金环与柔边微尘金箔。
 */

import * as THREE from 'three';
import { BLOCK_HEIGHT } from './constants.js';
import { configureAlphaSafeBlending } from './renderer.js';

const MAX_BIRDS = 6;
const MAX_LANTERNS = 28;
const MAX_HALOS = 16;
const MAX_PARTICLES = 160;

// 无条件 varying 传递 instanceColor（C06）的双层金环着色器
const HALO_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0, 0.82, 0.38);
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const HALO_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vColor;
void main() {
  // 贴合方塔轮廓的双层香槟金环（线性空间输出 + NormalBlending，杜绝昼间纯白溢出）
  vec2 p = abs(vUv * 2.0 - 1.0);
  float d = length(max(p - vec2(0.56), 0.0)) + min(max(p.x - 0.56, p.y - 0.56), 0.0);
  float outer = exp(-pow((d - 0.28) / 0.025, 2.0));
  float inner = exp(-pow((d - 0.16) / 0.019, 2.0)) * 0.72;
  float edgeFade = 1.0 - smoothstep(0.32, 0.42, d);
  float alpha = clamp((outer + inner) * edgeFade * 0.78, 0.0, 0.80);
  if (alpha < 0.015) discard;
  vec3 goldLin = mix(vColor * 0.86, vColor * 1.06, inner);
  gl_FragColor = vec4(min(goldLin, vec3(0.76, 0.52, 0.14)), alpha);
}
`;

// 柔边陶粉/金箔星芒粒子着色器（菱形金箔与柔砂，线性空间 + NormalBlending，彻底杜绝白球白点）
const PARTICLE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(0.68, 0.42, 0.09);
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const PARTICLE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float diamond = exp(-(abs(p.x) * 1.35 + abs(p.y) * 1.35) * 3.1);
  float soft = exp(-r * r * 6.5) * 0.35;
  float alpha = clamp((diamond * 0.82 + soft) * (1.0 - smoothstep(0.62, 0.95, r)) * 0.82, 0.0, 0.82);
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(min(vColor, vec3(0.72, 0.48, 0.14)), alpha);
}
`;

// 天灯外柔晕径向渐变着色器
const LANTERN_GLOW_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float glow = exp(-r * r * 4.5) * (1.0 - smoothstep(0.7, 1.0, r));
  if (glow < 0.01) discard;
  gl_FragColor = vec4(vColor, clamp(glow * 0.58, 0.0, 0.58));
}
`;

/** 构造两段舒展双翼纸艺飞鸟剪影几何（柔弯翼尖，杜绝生硬单三角） */
function createPaperBirdGeo() {
  const geo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    // 左内翼与左翼尖
    0, 0, 0.09,   -0.24, 0.11, 0.01,   0, 0, -0.09,
    -0.24, 0.11, 0.01,  -0.46, 0.04, -0.09,  -0.16, 0.07, -0.06,
    // 右内翼与右翼尖
    0, 0, 0.09,   0, 0, -0.09,   0.24, 0.11, 0.01,
    0.24, 0.11, 0.01,  0.16, 0.07, -0.06,  0.46, 0.04, -0.09,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 创建海拔生态与零 GC 特效实例池管理器 */
export function createVfxAndEnv(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const disposables = [];
  const track = (item) => {
    disposables.push(item);
    return item;
  };

  let rng = 0x18f2b491;
  const rand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  // --- 1. 晨光/杏桃纸艺飞鸟（4 槽温润灰褐实面，在低空翼侧扇区舒展滑翔，避开顶栏与塔身）---
  const birdGeo = track(createPaperBirdGeo());
  const birdMat = track(new THREE.MeshBasicMaterial({
    color: '#9c8774',
    side: THREE.DoubleSide,
  }));
  const birdInst = track(new THREE.InstancedMesh(birdGeo, birdMat, MAX_BIRDS));
  birdInst.frustumCulled = false;
  root.add(birdInst);

  const birds = [];
  const birdSlots = [
    { angle: 2.32, radius: 7.8, yOff: 0.9, speed: 0.16, scale: 0.50 },
    { angle: 2.68, radius: 8.6, yOff: 1.4, speed: 0.15, scale: 0.44 },
    { angle: 5.55, radius: 7.9, yOff: 0.8, speed: 0.17, scale: 0.48 },
    { angle: 5.88, radius: 8.8, yOff: 1.3, speed: 0.14, scale: 0.42 },
    { angle: 2.08, radius: 9.2, yOff: 0.4, speed: 0.18, scale: 0.40 },
    { angle: 5.28, radius: 9.4, yOff: 0.5, speed: 0.16, scale: 0.40 },
  ];
  for (let i = 0; i < MAX_BIRDS; i += 1) {
    birds.push({ ...birdSlots[i], phase: i * 1.15 });
  }

  // --- 2. 暮紫/星夜漂浮暖光天灯（28 槽灯身 + 28 槽柔晕，居远外环且避开顶部 HUD 区）---
  const lanternGeo = track(new THREE.CylinderGeometry(0.14, 0.10, 0.26, 8));
  const lanternMat = track(new THREE.MeshBasicMaterial({ color: '#ffcf76' }));
  const lanternInst = track(new THREE.InstancedMesh(lanternGeo, lanternMat, MAX_LANTERNS));
  lanternInst.frustumCulled = false;
  lanternInst.count = 0;
  root.add(lanternInst);

  const lanternGlowGeo = track(new THREE.PlaneGeometry(0.92, 0.92));
  const lanternGlowMat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT,
    fragmentShader: LANTERN_GLOW_FRAG,
    side: THREE.DoubleSide,
  }), 'additive'));
  const lanternGlowInst = track(new THREE.InstancedMesh(lanternGlowGeo, lanternGlowMat, MAX_LANTERNS));
  lanternGlowInst.frustumCulled = false;
  lanternGlowInst.renderOrder = 3;
  lanternGlowInst.count = 0;
  root.add(lanternGlowInst);

  const lanterns = [];
  for (let i = 0; i < MAX_LANTERNS; i += 1) {
    // 避开 (+X,+Z) 相机正面窄锥区，让天灯自然点缀塔体左右与后景夜空
    const ang = Math.PI * 0.56 + (i / MAX_LANTERNS) * Math.PI * 1.44 + (rand() - 0.5) * 0.14;
    const rad = 5.4 + rand() * 7.6;
    lanterns.push({
      x: Math.cos(ang) * rad,
      yPhase: rand() * 8.6,
      z: Math.sin(ang) * rad,
      riseSpeed: 0.36 + rand() * 0.30,
      swayPhase: rand() * Math.PI * 2,
      scale: 0.72 + rand() * 0.44,
    });
  }

  // --- 3. 双层完美/拓宽香槟金环（16 槽，标准 NormalBlending 写实有效 Alpha，与显示空间晴空柔和混合不溢白）---
  const haloGeo = track(new THREE.PlaneGeometry(1.0, 1.0));
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = track(new THREE.ShaderMaterial({
    vertexShader: HALO_VERT,
    fragmentShader: HALO_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  }));
  const haloInst = track(new THREE.InstancedMesh(haloGeo, haloMat, MAX_HALOS));
  haloInst.frustumCulled = false;
  haloInst.renderOrder = 4;
  haloInst.count = 0;
  root.add(haloInst);

  const halos = [];
  for (let i = 0; i < MAX_HALOS; i += 1) {
    halos.push({
      active: false,
      x: 0, y: 0, z: 0,
      w: 3.6, d: 3.6,
      age: 0, life: 0.55,
      r: 0.68, g: 0.42, b: 0.09,
    });
  }
  let haloCursor = 0;

  // --- 4. 釉陶微尘与 8 连 FEVER 飘浮金箔粒子（160 槽，标准 NormalBlending 菱形金箔与温砂）---
  const partGeo = track(new THREE.PlaneGeometry(0.18, 0.18));
  const partMat = track(new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  }));
  const partInst = track(new THREE.InstancedMesh(partGeo, partMat, MAX_PARTICLES));
  partInst.frustumCulled = false;
  partInst.renderOrder = 4;
  partInst.count = 0;
  root.add(partInst);

  const particles = [];
  for (let i = 0; i < MAX_PARTICLES; i += 1) {
    particles.push({
      active: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      age: 0, life: 0.7,
      scale: 1,
      r: 1, g: 0.88, b: 0.6,
    });
  }
  let partCursor = 0;
  let feverSpawnAccum = 0;

  function spawnPerfectHalos(x, y, z, w, d, isFever = false) {
    const h = halos[haloCursor];
    haloCursor = (haloCursor + 1) % MAX_HALOS;
    h.active = true;
    h.x = x;
    h.y = y - BLOCK_HEIGHT * 0.44;
    h.z = z;
    h.w = w;
    h.d = d;
    h.age = 0;
    h.life = isFever ? 0.65 : 0.52;
    // 真线性空间香槟金（ACES+sRGB 映射后落于 #e2b964 ~ #f0d08a，绝不溢白）
    h.r = isFever ? 0.66 : 0.72;
    h.g = isFever ? 0.39 : 0.46;
    h.b = isFever ? 0.065 : 0.11;
  }

  function spawnWidenHalo(x, y, z, w, d) {
    const h = halos[haloCursor];
    haloCursor = (haloCursor + 1) % MAX_HALOS;
    h.active = true;
    h.x = x;
    h.y = y - BLOCK_HEIGHT * 0.40;
    h.z = z;
    h.w = w * 1.08;
    h.d = d * 1.08;
    h.age = 0;
    h.life = 0.68;
    h.r = 0.62;
    h.g = 0.36;
    h.b = 0.06;
  }

  function spawnCeramicDust(x, y, z, w, d, count = 14, isGold = false) {
    for (let i = 0; i < count; i += 1) {
      const p = particles[partCursor];
      partCursor = (partCursor + 1) % MAX_PARTICLES;
      const side = Math.floor(rand() * 4);
      let px = x;
      let pz = z;
      if (side === 0) { px = x + (rand() - 0.5) * w; pz = z + d * 0.5; }
      else if (side === 1) { px = x + (rand() - 0.5) * w; pz = z - d * 0.5; }
      else if (side === 2) { px = x + w * 0.5; pz = z + (rand() - 0.5) * d; }
      else { px = x - w * 0.5; pz = z + (rand() - 0.5) * d; }

      const outX = px - x;
      const outZ = pz - z;
      const inv = 1 / Math.max(Math.hypot(outX, outZ), 0.1);
      const spd = 0.8 + rand() * 1.4;
      p.active = true;
      p.x = px;
      p.y = y - BLOCK_HEIGHT * 0.38 + rand() * 0.15;
      p.z = pz;
      p.vx = outX * inv * spd;
      p.vy = (isGold ? 1.4 : 0.45) + rand() * (isGold ? 1.8 : 0.75);
      p.vz = outZ * inv * spd;
      p.age = 0;
      p.life = isGold ? (0.85 + rand() * 0.55) : (0.45 + rand() * 0.32);
      p.scale = isGold ? (0.72 + rand() * 0.48) : (0.55 + rand() * 0.40);
      // 真线性空间琥珀金箔（sRGB≈#e6bb68）与温砂微尘（sRGB≈#e5cea0），杜绝纯白像素
      p.r = isGold ? 0.66 : 0.60;
      p.g = isGold ? 0.40 : 0.45;
      p.b = isGold ? 0.08 : 0.22;
    }
  }

  function clearTransient() {
    for (let i = 0; i < MAX_HALOS; i += 1) halos[i].active = false;
    for (let i = 0; i < MAX_PARTICLES; i += 1) particles[i].active = false;
    haloInst.count = 0;
    partInst.count = 0;
    feverSpawnAccum = 0;
  }

  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  const camQuat = new THREE.Quaternion();

  /** 按帧同步纸艺飞鸟、暮空天灯、双层金环与微尘金箔 */
  function update(dt, world, atmo, focusY, camera) {
    if (camera) camQuat.copy(camera.quaternion);
    const timeSec = world.timeSec;

    // 1. 纸艺飞鸟（仅在低空翼侧扇区滑翔，严格避开顶栏与塔身中心）
    if (atmo.birdWeight > 0.05 && world.phase !== 'gameover') {
      const targetBirds = Math.min(4, Math.max(1, Math.round(4 * atmo.birdWeight)));
      for (let i = 0; i < targetBirds; i += 1) {
        const b = birds[i];
        // 在左右两翼安全弧段缓慢往复盘旋，永不飞入顶栏或穿塔
        const baseAng = i < 2 ? 2.42 : 5.62;
        const ang = baseAng + Math.sin(timeSec * b.speed + b.phase) * 0.34;
        const bx = Math.cos(ang) * b.radius;
        const bz = Math.sin(ang) * b.radius;
        const by = focusY - 1.4 + b.yOff + Math.sin(timeSec * 1.3 + b.phase) * 0.28;
        const flap = 0.58 + 0.52 * Math.sin(timeSec * 7.5 + b.phase);
        dummy.position.set(bx, by, bz);
        dummy.rotation.set(0, -ang + Math.PI * 0.5, 0);
        dummy.scale.set(b.scale, b.scale * flap, b.scale);
        dummy.updateMatrix();
        birdInst.setMatrixAt(i, dummy.matrix);
      }
      birdInst.count = targetBirds;
      birdInst.instanceMatrix.needsUpdate = true;
    } else {
      birdInst.count = 0;
    }

    // 2. 暮紫与极光星穹漂浮暖光天灯（纵界锁在 focusY-6.2 .. focusY+2.4，避开顶部 120px HUD）
    if (atmo.lanternWeight > 0.04) {
      const targetLanterns = Math.max(4, Math.round(MAX_LANTERNS * atmo.lanternWeight));
      tmpCol.setRGB(1.05 * atmo.lanternWeight, 0.72 * atmo.lanternWeight, 0.28 * atmo.lanternWeight);
      for (let i = 0; i < targetLanterns; i += 1) {
        const l = lanterns[i];
        l.yPhase = (l.yPhase + l.riseSpeed * dt) % 6.2;
        const lx = l.x + Math.sin(timeSec * 0.7 + l.swayPhase) * 0.35;
        const lz = l.z + Math.cos(timeSec * 0.6 + l.swayPhase) * 0.35;
        // 抵消等距视角下后景坐标上抬偏移，确保全部天灯严处顶部 120px HUD 安全线下方
        const backDepth = Math.max(0, -(lx + lz) * 0.7071);
        const ly = focusY - 4.8 + l.yPhase - backDepth * 0.58;

        dummy.position.set(lx, ly, lz);
        dummy.rotation.set(0, timeSec * 0.4 + l.swayPhase, 0);
        dummy.scale.setScalar(l.scale);
        dummy.updateMatrix();
        lanternInst.setMatrixAt(i, dummy.matrix);

        dummy.quaternion.copy(camQuat);
        dummy.scale.setScalar(l.scale * 1.18);
        dummy.updateMatrix();
        lanternGlowInst.setMatrixAt(i, dummy.matrix);
        lanternGlowInst.setColorAt(i, tmpCol);
      }
      lanternInst.count = targetLanterns;
      lanternGlowInst.count = targetLanterns;
      lanternInst.instanceMatrix.needsUpdate = true;
      lanternGlowInst.instanceMatrix.needsUpdate = true;
      if (lanternGlowInst.instanceColor) lanternGlowInst.instanceColor.needsUpdate = true;
    } else {
      lanternInst.count = 0;
      lanternGlowInst.count = 0;
    }

    // 3. 8 连 FEVER 期间持续升起飘浮金箔微尘（随 feverFactor 0.6s 平滑停止）
    if (world.feverFactor > 0.08 && world.layers.length > 0 && dt > 0) {
      feverSpawnAccum += dt * 36 * world.feverFactor;
      const top = world.layers[world.layers.length - 1];
      while (feverSpawnAccum >= 1) {
        feverSpawnAccum -= 1;
        spawnCeramicDust(top.x, top.y + 0.2, top.z, top.w * 1.15, top.d * 1.15, 1, true);
      }
    }

    // 4. 更新双层完美/回血扩波金环（0.55s 内从 1.0× 扩至 1.68×）
    let hc = 0;
    for (let i = 0; i < MAX_HALOS; i += 1) {
      const h = halos[i];
      if (!h.active) continue;
      h.age += dt;
      if (h.age >= h.life) {
        h.active = false;
        continue;
      }
      const p = h.age / h.life;
      const ease = 1.0 - Math.pow(1.0 - p, 2.4);
      const scaleMult = 1.0 + 0.68 * ease;
      const fade = Math.pow(1.0 - p, 1.55);
      dummy.position.set(h.x, h.y, h.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(h.w * scaleMult * 1.15, 1, h.d * scaleMult * 1.15);
      dummy.updateMatrix();
      haloInst.setMatrixAt(hc, dummy.matrix);
      tmpCol.setRGB(h.r * fade, h.g * fade, h.b * fade);
      haloInst.setColorAt(hc, tmpCol);
      hc += 1;
    }
    haloInst.count = hc;
    if (hc > 0) {
      haloInst.instanceMatrix.needsUpdate = true;
      if (haloInst.instanceColor) haloInst.instanceColor.needsUpdate = true;
    }

    // 5. 更新柔边釉陶微尘与金箔粒子（面向相机公告牌）
    let pc = 0;
    const damp = Math.exp(-dt * 2.4);
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const p = particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      p.vx *= damp;
      p.vz *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const fade = 1.0 - p.age / p.life;
      dummy.position.set(p.x, p.y, p.z);
      dummy.quaternion.copy(camQuat);
      dummy.scale.setScalar(p.scale * (0.45 + 0.55 * fade));
      dummy.updateMatrix();
      partInst.setMatrixAt(pc, dummy.matrix);
      tmpCol.setRGB(p.r * fade, p.g * fade, p.b * fade);
      partInst.setColorAt(pc, tmpCol);
      pc += 1;
    }
    partInst.count = pc;
    if (pc > 0) {
      partInst.instanceMatrix.needsUpdate = true;
      if (partInst.instanceColor) partInst.instanceColor.needsUpdate = true;
    }
  }

  /** 启动 PSO 预热钩子：无条件初始化全部着色实例池的 instanceColor（C10） */
  function getWarmupHook() {
    const allInsts = [birdInst, lanternInst, lanternGlowInst, haloInst, partInst];
    const colored = [lanternGlowInst, haloInst, partInst];
    const prevCounts = allInsts.map((m) => m.count);

    dummy.position.set(0, -20, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0.01);
    dummy.updateMatrix();
    tmpCol.setRGB(1.0, 0.82, 0.38);

    for (let i = 0; i < colored.length; i += 1) {
      colored[i].setColorAt(0, tmpCol);
      colored[i].instanceColor.needsUpdate = true;
    }
    for (let i = 0; i < allInsts.length; i += 1) {
      const m = allInsts[i];
      if (m.count === 0) {
        m.setMatrixAt(0, dummy.matrix);
        m.instanceMatrix.needsUpdate = true;
        m.count = 1;
      }
    }
    return () => {
      for (let i = 0; i < allInsts.length; i += 1) allInsts[i].count = prevCounts[i];
    };
  }

  /** 页面卸载时显式释放全部 InstancedMesh、几何与材质显存（C04） */
  function dispose() {
    scene.remove(root);
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose();
    }
  }

  return {
    root,
    spawnPerfectHalos,
    spawnWidenHalo,
    spawnCeramicDust,
    clearTransient,
    update,
    getWarmupHook,
    dispose,
  };
}
