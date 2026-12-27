/**
 * 零 GC 光学粒子与震波特效池：多面碎晶、径向星芒火花、超新星十字光矛与双层等离子震波。
 */

import * as THREE from 'three';
import { LINEAR_COLORS, SUPERNOVA_RADIUS } from './constants.js';
import { configureAlphaSafeBlending } from './renderer.js';

const MAX_SHARDS = 192;
const MAX_SPARKS = 144;
const MAX_WAVES = 18;
const MAX_CROSSES = 8;

// 多面体碎晶自定义着色器：无条件 varying 传递 instanceColor（C06）
const SHARD_VERT = /* glsl */ `
varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vViewPos;
void main() {
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0);
  #endif
  vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vViewPos = -mvPos.xyz;
  vNormal = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * mvPos;
}
`;

const SHARD_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vViewPos;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(vViewPos);
  vec3 L = normalize(vec3(-0.55, 0.78, 0.25));
  float ndl = max(dot(N, L), 0.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
  vec3 col = vColor * (0.45 + 0.65 * ndl + 0.55 * fres);
  gl_FragColor = vec4(min(col, vec3(1.35)), 1.0);
}
`;

// 径向柔边光晕火花（非实心圆球）
const SPARK_VERT = /* glsl */ `
varying vec3 vColor;
varying vec2 vUv;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0);
  #endif
  vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

const SPARK_FRAG = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float star = exp(-r * 3.8) + exp(-abs(p.x) * 8.0 - abs(p.y) * 2.2) * 0.42
             + exp(-abs(p.y) * 8.0 - abs(p.x) * 2.2) * 0.42;
  float alpha = clamp(star * (1.0 - smoothstep(0.65, 1.0, r)), 0.0, 0.92);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(min(vColor * 1.15, vec3(1.32)), alpha);
}
`;

// 冲击波环形着色器（双层清晰锋面 + 指数淡出，R4.3 Alpha 保护）
const RING_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0, 0.7, 0.3);
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

const RING_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float outer = exp(-pow((r - 0.86) / 0.065, 2.0));
  float inner = exp(-pow((r - 0.62) / 0.055, 2.0)) * 0.45;
  float alpha = (outer + inner) * (1.0 - smoothstep(0.94, 1.0, r));
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(min(vColor, vec3(1.30)), clamp(alpha * 0.82, 0.0, 0.82));
}
`;

export function createVfxPool(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const disposables = [];
  const track = (item) => {
    disposables.push(item);
    return item;
  };

  // 1. 多面体旋转碎晶池（192 槽）
  const shardGeo = track(new THREE.OctahedronGeometry(0.16, 0));
  shardGeo.scale(1.25, 0.72, 0.85);
  const shardMat = track(new THREE.ShaderMaterial({
    vertexShader: SHARD_VERT,
    fragmentShader: SHARD_FRAG,
  }));
  const shardInst = track(new THREE.InstancedMesh(shardGeo, shardMat, MAX_SHARDS));
  shardInst.frustumCulled = false;
  shardInst.count = 0;
  root.add(shardInst);

  const shards = [];
  for (let i = 0; i < MAX_SHARDS; i += 1) {
    shards.push({
      active: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0,
      vrx: 0, vry: 0, vrz: 0,
      age: 0, life: 0.7, scale: 1,
      r: 1, g: 1, b: 1,
    });
  }
  let shardCursor = 0;

  // 2. 径向星芒柔边火花池（144 槽）
  const sparkGeo = track(new THREE.PlaneGeometry(0.54, 0.54));
  sparkGeo.rotateX(-Math.PI / 2);
  const sparkMat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: SPARK_VERT,
    fragmentShader: SPARK_FRAG,
    side: THREE.DoubleSide,
  }), 'additive'));
  const sparkInst = track(new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS));
  sparkInst.frustumCulled = false;
  sparkInst.renderOrder = 5;
  sparkInst.count = 0;
  root.add(sparkInst);

  const sparks = [];
  for (let i = 0; i < MAX_SPARKS; i += 1) {
    sparks.push({
      active: false,
      x: 0, y: 0, z: 0,
      vx: 0, vz: 0,
      age: 0, life: 0.35, scale: 1,
      r: 1, g: 1, b: 1,
    });
  }
  let sparkCursor = 0;

  // 3. 双层硬切/柔边等离子震波环（18 槽）
  const waveGeo = track(new THREE.PlaneGeometry(2.0, 2.0));
  waveGeo.rotateX(-Math.PI / 2);
  const waveMat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    side: THREE.DoubleSide,
  }), 'additive'));
  const waveInst = track(new THREE.InstancedMesh(waveGeo, waveMat, MAX_WAVES));
  waveInst.frustumCulled = false;
  waveInst.renderOrder = 5;
  waveInst.count = 0;
  root.add(waveInst);

  const waves = [];
  for (let i = 0; i < MAX_WAVES; i += 1) {
    waves.push({
      active: false,
      x: 0, z: 0,
      age: 0, life: 0.45,
      r0: 0.3, r1: 3.4,
      r: 1, g: 0.7, b: 0.3,
    });
  }
  let waveCursor = 0;

  // 4. 超新星十字等离子光矛（8 槽正交双束：琥珀金核心渐变为品红尾端，清晰可读不冲白）
  const crossGeo = track(new THREE.PlaneGeometry(1.0, 0.68));
  crossGeo.rotateX(-Math.PI / 2);
  const crossMat = track(configureAlphaSafeBlending(new THREE.ShaderMaterial({
    vertexShader: SPARK_VERT,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vColor;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float distX = abs(p.x);
        float beam = exp(-abs(p.y) * 2.5) * (1.0 - smoothstep(0.68, 1.0, distX));
        if (beam < 0.01) discard;
        // 沿十字臂从暖金 #ffb347 渐变至洋红 #ff4fd8，中心限幅 <= 1.28 绝不冲白洞
        vec3 colGold = vec3(1.0, 0.62, 0.16);
        vec3 colMagenta = vec3(0.98, 0.18, 0.68);
        vec3 armCol = mix(colGold, colMagenta, smoothstep(0.06, 0.82, distX)) * vColor * 1.18;
        gl_FragColor = vec4(min(armCol, vec3(1.28)), clamp(beam * 0.94, 0.0, 0.94));
      }
    `,
    side: THREE.DoubleSide,
  }), 'additive'));
  const crossInst = track(new THREE.InstancedMesh(crossGeo, crossMat, MAX_CROSSES * 2));
  crossInst.frustumCulled = false;
  crossInst.renderOrder = 5;
  crossInst.count = 0;
  root.add(crossInst);

  const crosses = [];
  for (let i = 0; i < MAX_CROSSES; i += 1) {
    crosses.push({ active: false, x: 0, z: 0, age: 0, life: 0.42, maxLen: SUPERNOVA_RADIUS * 2.0 });
  }
  let crossCursor = 0;

  // 轻量确定性哈希序列用于碎晶速度分布（零 GC）
  let rngState = 0x51a7c3d1;
  function rand() {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  }

  function spawnShards(x, z, linearRgb, count = 10, speedScale = 1.0) {
    for (let i = 0; i < count; i += 1) {
      const s = shards[shardCursor];
      shardCursor = (shardCursor + 1) % MAX_SHARDS;
      const ang = rand() * Math.PI * 2;
      const spd = (2.2 + rand() * 5.2) * speedScale;
      s.active = true;
      s.x = x + (rand() - 0.5) * 0.55;
      s.y = 0.38 + rand() * 0.32;
      s.z = z + (rand() - 0.5) * 0.35;
      s.vx = Math.cos(ang) * spd;
      s.vy = (2.8 + rand() * 4.4) * speedScale;
      s.vz = Math.sin(ang) * spd;
      s.rx = rand() * 6.28;
      s.ry = rand() * 6.28;
      s.rz = rand() * 6.28;
      s.vrx = (rand() - 0.5) * 14.0;
      s.vry = (rand() - 0.5) * 14.0;
      s.vrz = (rand() - 0.5) * 14.0;
      s.age = 0;
      s.life = 0.48 + rand() * 0.34;
      s.scale = 0.72 + rand() * 0.75;
      s.r = linearRgb[0];
      s.g = linearRgb[1];
      s.b = linearRgb[2];
    }
  }

  function spawnSparks(x, z, linearRgb, count = 8, speedScale = 1.0) {
    for (let i = 0; i < count; i += 1) {
      const sp = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      const ang = rand() * Math.PI * 2;
      const spd = (2.8 + rand() * 6.0) * speedScale;
      sp.active = true;
      sp.x = x;
      sp.y = 0.48 + rand() * 0.16;
      sp.z = z;
      sp.vx = Math.cos(ang) * spd;
      sp.vz = Math.sin(ang) * spd;
      sp.age = 0;
      sp.life = 0.24 + rand() * 0.18;
      sp.scale = 0.75 + rand() * 0.75;
      sp.r = linearRgb[0];
      sp.g = linearRgb[1];
      sp.b = linearRgb[2];
    }
  }

  function spawnShockwave(x, z, linearRgb, r0 = 0.35, r1 = 2.6, life = 0.36) {
    const w = waves[waveCursor];
    waveCursor = (waveCursor + 1) % MAX_WAVES;
    w.active = true;
    w.x = x;
    w.z = z;
    w.age = 0;
    w.life = life;
    w.r0 = r0;
    w.r1 = r1;
    w.r = linearRgb[0];
    w.g = linearRgb[1];
    w.b = linearRgb[2];
  }

  function spawnSupernova(x, z) {
    spawnShockwave(x, z, LINEAR_COLORS.fireOrange, 0.55, SUPERNOVA_RADIUS * 1.10, 0.48);
    spawnShockwave(x, z, LINEAR_COLORS.gold, 0.35, SUPERNOVA_RADIUS * 0.74, 0.36);
    spawnShards(x, z, LINEAR_COLORS.fireOrange, 14, 1.28);
    spawnSparks(x, z, LINEAR_COLORS.gold, 10, 1.22);

    const cr = crosses[crossCursor];
    crossCursor = (crossCursor + 1) % MAX_CROSSES;
    cr.active = true;
    cr.x = x;
    cr.z = z;
    cr.age = 0;
    cr.life = 0.52;
    cr.maxLen = SUPERNOVA_RADIUS * 2.45;
  }

  function clear() {
    for (let i = 0; i < MAX_SHARDS; i += 1) shards[i].active = false;
    for (let i = 0; i < MAX_SPARKS; i += 1) sparks[i].active = false;
    for (let i = 0; i < MAX_WAVES; i += 1) waves[i].active = false;
    for (let i = 0; i < MAX_CROSSES; i += 1) crosses[i].active = false;
    shardInst.count = 0;
    sparkInst.count = 0;
    waveInst.count = 0;
    crossInst.count = 0;
  }

  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();

  function update(dt) {
    // 碎晶更新（带重力与台面反弹）
    let sc = 0;
    for (let i = 0; i < MAX_SHARDS; i += 1) {
      const s = shards[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        continue;
      }
      s.vy -= 14.5 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.y < 0.12) {
        s.y = 0.12;
        s.vy = Math.abs(s.vy) * 0.42;
        s.vx *= 0.84;
        s.vz *= 0.84;
      }
      s.rx += s.vrx * dt;
      s.ry += s.vry * dt;
      s.rz += s.vrz * dt;
      const t = s.age / s.life;
      const curScale = s.scale * (1.0 - t * t);
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(s.rx, s.ry, s.rz);
      dummy.scale.setScalar(curScale);
      dummy.updateMatrix();
      shardInst.setMatrixAt(sc, dummy.matrix);
      tmpCol.setRGB(s.r, s.g, s.b);
      shardInst.setColorAt(sc, tmpCol);
      sc += 1;
    }
    shardInst.count = sc;
    if (sc > 0) {
      shardInst.instanceMatrix.needsUpdate = true;
      if (shardInst.instanceColor) shardInst.instanceColor.needsUpdate = true;
    }

    // 径向柔边火花更新
    let spc = 0;
    const damp = Math.exp(-dt * 4.5);
    for (let i = 0; i < MAX_SPARKS; i += 1) {
      const sp = sparks[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        continue;
      }
      sp.vx *= damp;
      sp.vz *= damp;
      sp.x += sp.vx * dt;
      sp.z += sp.vz * dt;
      const fade = 1.0 - sp.age / sp.life;
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(0, sp.age * 5.0, 0);
      dummy.scale.setScalar(sp.scale * (0.45 + 0.55 * fade));
      dummy.updateMatrix();
      sparkInst.setMatrixAt(spc, dummy.matrix);
      tmpCol.setRGB(sp.r * fade, sp.g * fade, sp.b * fade);
      sparkInst.setColorAt(spc, tmpCol);
      spc += 1;
    }
    sparkInst.count = spc;
    if (spc > 0) {
      sparkInst.instanceMatrix.needsUpdate = true;
      if (sparkInst.instanceColor) sparkInst.instanceColor.needsUpdate = true;
    }

    // 等离子震波环更新
    let wc = 0;
    for (let i = 0; i < MAX_WAVES; i += 1) {
      const w = waves[i];
      if (!w.active) continue;
      w.age += dt;
      if (w.age >= w.life) {
        w.active = false;
        continue;
      }
      const p = w.age / w.life;
      const ease = 1.0 - Math.pow(1.0 - p, 2.4);
      const rad = w.r0 + (w.r1 - w.r0) * ease;
      const fade = Math.pow(1.0 - p, 1.6);
      dummy.position.set(w.x, 0.32, w.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(rad, 1, rad);
      dummy.updateMatrix();
      waveInst.setMatrixAt(wc, dummy.matrix);
      tmpCol.setRGB(w.r * fade, w.g * fade, w.b * fade);
      waveInst.setColorAt(wc, tmpCol);
      wc += 1;
    }
    waveInst.count = wc;
    if (wc > 0) {
      waveInst.instanceMatrix.needsUpdate = true;
      if (waveInst.instanceColor) waveInst.instanceColor.needsUpdate = true;
    }

    // 超新星十字光矛更新
    let cc = 0;
    for (let i = 0; i < MAX_CROSSES; i += 1) {
      const cr = crosses[i];
      if (!cr.active) continue;
      cr.age += dt;
      if (cr.age >= cr.life) {
        cr.active = false;
        continue;
      }
      const p = cr.age / cr.life;
      const ease = 1.0 - Math.pow(1.0 - p, 3.0);
      const len = cr.maxLen * (0.62 + 0.38 * ease);
      const thick = (0.65 + 0.60 * (1.0 - p)) * 1.85;
      const fade = Math.pow(1.0 - p, 1.15);
      tmpCol.setRGB(fade, fade, fade);

      for (let axis = 0; axis < 2; axis += 1) {
        dummy.position.set(cr.x, 0.78, cr.z);
        dummy.rotation.set(0, axis === 0 ? 0 : Math.PI / 2, 0);
        dummy.scale.set(len, 1, thick);
        dummy.updateMatrix();
        crossInst.setMatrixAt(cc, dummy.matrix);
        crossInst.setColorAt(cc, tmpCol);
        cc += 1;
      }
    }
    crossInst.count = cc;
    if (cc > 0) {
      crossInst.instanceMatrix.needsUpdate = true;
      if (crossInst.instanceColor) crossInst.instanceColor.needsUpdate = true;
    }
  }

  function getWarmupHook() {
    const insts = [shardInst, sparkInst, waveInst, crossInst];
    const prev = insts.map((m) => m.count);
    dummy.position.set(0, -4, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0.01);
    dummy.updateMatrix();
    tmpCol.setRGB(0.2, 0.8, 1.0);
    for (let i = 0; i < insts.length; i += 1) {
      const m = insts[i];
      m.setColorAt(0, tmpCol);
      m.instanceColor.needsUpdate = true;
      if (m.count === 0) {
        m.setMatrixAt(0, dummy.matrix);
        m.instanceMatrix.needsUpdate = true;
        m.count = 1;
      }
    }
    return () => {
      for (let i = 0; i < insts.length; i += 1) insts[i].count = prev[i];
    };
  }

  function dispose() {
    scene.remove(root);
    for (let i = 0; i < disposables.length; i += 1) {
      disposables[i].dispose();
    }
  }

  return {
    root,
    spawnShards,
    spawnSparks,
    spawnShockwave,
    spawnSupernova,
    clear,
    update,
    getWarmupHook,
    dispose,
  };
}
