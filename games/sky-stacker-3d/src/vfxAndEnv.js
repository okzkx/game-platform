/**
 * 零 GC 海拔生态与特效实例池：体积飘云、纸艺飞鸟、暮空天灯、双层完美金环与柔边微尘金箔。
 */

import * as THREE from 'three';
import { BLOCK_HEIGHT } from './constants.js';
import { configureAlphaSafeBlending } from './renderer.js';

const MAX_CLOUDS = 30;
const MAX_BIRDS = 6;
const MAX_LANTERNS = 32;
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
  // 贴合方塔轮廓的圆角方环（内外双层扩波，R4.3 Alpha 保护）
  vec2 p = abs(vUv * 2.0 - 1.0);
  float d = length(max(p - vec2(0.58), 0.0)) + min(max(p.x - 0.58, p.y - 0.58), 0.0);
  float outer = exp(-pow((d - 0.28) / 0.042, 2.0));
  float inner = exp(-pow((d - 0.14) / 0.032, 2.0)) * 0.58;
  float alpha = (outer + inner) * (1.0 - smoothstep(0.36, 0.42, d));
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(min(vColor, vec3(1.32)), clamp(alpha * 0.86, 0.0, 0.86));
}
`;

// 柔边陶粉/金箔星芒粒子着色器（严禁实心白球，C06 无条件 varying）
const PARTICLE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0, 0.9, 0.7);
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
  float diamond = exp(-(abs(p.x) + abs(p.y)) * 3.0);
  float soft = exp(-r * r * 5.2);
  float alpha = clamp((soft * 0.7 + diamond * 0.45) * (1.0 - smoothstep(0.72, 1.0, r)), 0.0, 0.88);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(min(vColor, vec3(1.30)), alpha);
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

/** 构造柔边多瓣云簇几何（哑光扁椭球，非硬白球） */
function createCloudPuffGeo() {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  geo.scale(1.65, 0.42, 1.12);
  return geo;
}

/** 构造轻量双翼纸艺飞鸟剪影几何 */
function createPaperBirdGeo() {
  const geo = new THREE.BufferGeometry();
  const verts = new Float32Array([
    // 左翼
    0, 0, 0.14,   -0.42, 0.12, -0.06,   0, 0, -0.14,
    // 右翼
    0, 0, 0.14,    0, 0, -0.14,          0.42, 0.12, -0.06,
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

  // --- 1. 柔边体积层云簇（30 槽，围绕塔身外环缓慢飘移）---
  const cloudGeo = track(createCloudPuffGeo());
  const cloudMat = track(configureAlphaSafeBlending(new THREE.MeshLambertMaterial({
    color: '#ffffff',
    opacity: 0.72,
  }), 'normal'));
  const cloudInst = track(new THREE.InstancedMesh(cloudGeo, cloudMat, MAX_CLOUDS));
  cloudInst.frustumCulled = false;
  cloudInst.renderOrder = 1;
  root.add(cloudInst);

  const clouds = [];
  for (let i = 0; i < MAX_CLOUDS; i += 1) {
    const ang = rand() * Math.PI * 2;
    const rad = 6.2 + rand() * 8.5;
    clouds.push({
      x: Math.cos(ang) * rad,
      yOff: -3.2 + rand() * 14.0,
      z: Math.sin(ang) * rad,
      sx: 0.9 + rand() * 1.4,
      sy: 0.75 + rand() * 0.65,
      sz: 0.85 + rand() * 1.15,
      speed: 0.18 + rand() * 0.28,
      yaw: rand() * Math.PI,
    });
  }

  // --- 2. 晨光/杏桃纸艺飞鸟（6 槽）---
  const birdGeo = track(createPaperBirdGeo());
  const birdMat = track(new THREE.MeshBasicMaterial({
    color: '#6b5e54',
    side: THREE.DoubleSide,
  }));
  const birdInst = track(new THREE.InstancedMesh(birdGeo, birdMat, MAX_BIRDS));
  birdInst.frustumCulled = false;
  root.add(birdInst);

  const birds = [];
  for (let i = 0; i < MAX_BIRDS; i += 1) {
    birds.push({
      angle: rand() * Math.PI * 2,
      radius: 5.5 + rand() * 4.5,
      yOff: 1.5 + rand() * 5.2,
      speed: 0.28 + rand() * 0.18,
      phase: rand() * Math.PI * 2,
      scale: 0.75 + rand() * 0.45,
    });
  }

  // --- 3. 暮紫/星夜漂浮暖光天灯（32 槽灯身 + 32 槽柔晕，R4.3 Alpha 保护）---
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
    const ang = rand() * Math.PI * 2;
    const rad = 4.2 + rand() * 8.2;
    lanterns.push({
      x: Math.cos(ang) * rad,
      yPhase: rand() * 16.0,
      z: Math.sin(ang) * rad,
      riseSpeed: 0.42 + rand() * 0.36,
      swayPhase: rand() * Math.PI * 2,
      scale: 0.78 + rand() * 0.55,
    });
  }

  // --- 4. 双层完美/拓宽扩波金环（16 槽，R4.3 Alpha 保护）---
  const haloGeo = track(new THREE.PlaneGeometry(1.0, 1.0));
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: HALO_VERT,
    fragmentShader: HALO_FRAG,
    side: THREE.DoubleSide,
  }), 'additive'));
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
      r: 1.0, g: 0.80, b: 0.36,
    });
  }
  let haloCursor = 0;

  // --- 5. 釉陶微尘与 8 连 FEVER 飘浮金箔粒子（160 槽）---
  const partGeo = track(new THREE.PlaneGeometry(0.28, 0.28));
  const partMat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    side: THREE.DoubleSide,
  }), 'additive'));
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
    h.r = isFever ? 1.15 : 1.02;
    h.g = isFever ? 0.88 : 0.78;
    h.b = isFever ? 0.32 : 0.38;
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
    h.r = 0.96;
    h.g = 0.84;
    h.b = 0.44;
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
      p.scale = isGold ? (0.85 + rand() * 0.8) : (0.65 + rand() * 0.55);
      p.r = isGold ? 1.08 : 0.94;
      p.g = isGold ? 0.84 : 0.86;
      p.b = isGold ? 0.34 : 0.72;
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

  /** 按帧同步体积飘云、纸艺飞鸟、暮空天灯、双层金环与微尘金箔 */
  function update(dt, world, atmo, focusY, camera) {
    if (camera) camQuat.copy(camera.quaternion);
    const timeSec = world.timeSec;

    // 1. 柔边体积飘云（围绕当前焦点高度循环分层飘移）
    const cloudVis = atmo.cloudWeight > 0.04;
    if (cloudVis) {
      cloudMat.color.setRGB(atmo.cloudTint[0], atmo.cloudTint[1], atmo.cloudTint[2], THREE.SRGBColorSpace);
      cloudMat.opacity = 0.68 * atmo.cloudWeight;
      let cc = 0;
      for (let i = 0; i < MAX_CLOUDS; i += 1) {
        const c = clouds[i];
        c.x += c.speed * dt;
        if (c.x > 16) c.x = -16;
        // 避开中心塔体柱状净空（水平半径 >= 4.8m）
        const distXZ = Math.hypot(c.x, c.z);
        const cx = distXZ < 4.8 ? c.x + (c.x >= 0 ? 4.8 : -4.8) : c.x;
        const cy = focusY - 5.2 + ((c.yOff + focusY * 0.15) % 14.5);
        dummy.position.set(cx, cy, c.z);
        dummy.rotation.set(0, c.yaw, 0);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        cloudInst.setMatrixAt(cc, dummy.matrix);
        cc += 1;
      }
      cloudInst.count = cc;
      cloudInst.instanceMatrix.needsUpdate = true;
    } else {
      cloudInst.count = 0;
    }

    // 2. 纸艺飞鸟（晨光与杏桃低空悠然盘旋）
    if (atmo.birdWeight > 0.05) {
      const targetBirds = Math.max(1, Math.round(MAX_BIRDS * atmo.birdWeight));
      for (let i = 0; i < targetBirds; i += 1) {
        const b = birds[i];
        b.angle += b.speed * dt;
        const bx = Math.cos(b.angle) * b.radius;
        const bz = Math.sin(b.angle) * b.radius;
        const by = focusY + b.yOff - 2.0 + Math.sin(timeSec * 1.4 + b.phase) * 0.45;
        const flap = 0.65 + 0.55 * Math.sin(timeSec * 8.5 + b.phase);
        dummy.position.set(bx, by, bz);
        dummy.rotation.set(0, -b.angle, 0);
        dummy.scale.set(b.scale, b.scale * flap, b.scale);
        dummy.updateMatrix();
        birdInst.setMatrixAt(i, dummy.matrix);
      }
      birdInst.count = targetBirds;
      birdInst.instanceMatrix.needsUpdate = true;
    } else {
      birdInst.count = 0;
    }

    // 3. 暮紫与极光星穹漂浮暖光天灯
    if (atmo.lanternWeight > 0.04) {
      const targetLanterns = Math.max(4, Math.round(MAX_LANTERNS * atmo.lanternWeight));
      tmpCol.setRGB(1.05 * atmo.lanternWeight, 0.72 * atmo.lanternWeight, 0.28 * atmo.lanternWeight);
      for (let i = 0; i < targetLanterns; i += 1) {
        const l = lanterns[i];
        l.yPhase = (l.yPhase + l.riseSpeed * dt) % 16.0;
        const lx = l.x + Math.sin(timeSec * 0.7 + l.swayPhase) * 0.35;
        const lz = l.z + Math.cos(timeSec * 0.6 + l.swayPhase) * 0.35;
        const ly = focusY - 7.5 + l.yPhase;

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

    // 4. 8 连 FEVER 期间持续升起飘浮金箔微尘（随 feverFactor 0.6s 平滑停止）
    if (world.feverFactor > 0.08 && world.layers.length > 0 && dt > 0) {
      feverSpawnAccum += dt * 36 * world.feverFactor;
      const top = world.layers[world.layers.length - 1];
      while (feverSpawnAccum >= 1) {
        feverSpawnAccum -= 1;
        spawnCeramicDust(top.x, top.y + 0.2, top.z, top.w * 1.15, top.d * 1.15, 1, true);
      }
    }

    // 5. 更新双层完美/回血扩波金环（0.55s 内从 1.0× 扩至 1.68×）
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

    // 6. 更新柔边釉陶微尘与金箔粒子（面向相机公告牌）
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
    const allInsts = [cloudInst, birdInst, lanternInst, lanternGlowInst, haloInst, partInst];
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
