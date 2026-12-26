/**
 * L1 1/120s 固定子步柔体求解器：10 质点 Verlet 航海红白围巾（4 次约束迭代 + 防穿体/后轮）与二阶弹簧大喉囊
 * 职责边界：纯局部物理状态与零 GC 立体丝带缓冲更新，严禁接触渲染器或 DOM。
 */
import * as THREE from 'three';
import { clamp } from './mathKinematics.js';

export const SCARF_NODES = 10;
export const SCARF_LENGTH = 0.85;
const SEG_LEN = SCARF_LENGTH / (SCARF_NODES - 1);
const VERLET_DAMPING = 0.962;
const MAX_STEP_MOVE = 0.045;

/** 鹈鹕颈背与后轮防穿模碰撞球（位于单车 bikeTiltGroup 局部坐标系） */
const COLLIDERS = [
  { x: 0.0, y: 1.32, z: 0.06, r: 0.145 }, // 颈部
  { x: 0.0, y: 1.04, z: 0.25, r: 0.245 }, // 圆润羽背
  { x: 0.0, y: 0.42, z: 0.69, r: 0.465 }, // 后轮防护球，严防围巾穿入后胎
];

/**
 * 创建 10 质点 Verlet 红白条纹围巾求解器与带厚度立体网格（含流苏）
 */
export function createVerletScarf() {
  const curr = Array.from({ length: SCARF_NODES }, () => new THREE.Vector3());
  const prev = Array.from({ length: SCARF_NODES }, () => new THREE.Vector3());

  // 预分配带厚度四面体环立体围巾缓冲（10 截面 × 4 角 = 40 顶点，厚 0.016、宽 0.105→0.135）
  const ringVerts = 4;
  const vertCount = SCARF_NODES * ringVerts;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];

  const red = new THREE.Color(0xd9483b);
  const cream = new THREE.Color(0xfaf6ee);
  for (let i = 0; i < SCARF_NODES; i++) {
    const col = i % 2 === 0 ? red : cream;
    for (let k = 0; k < ringVerts; k++) {
      const idx = (i * ringVerts + k) * 3;
      colors[idx] = col.r;
      colors[idx + 1] = col.g;
      colors[idx + 2] = col.b;
    }
  }

  for (let i = 0; i < SCARF_NODES - 1; i++) {
    const a = i * ringVerts;
    const b = (i + 1) * ringVerts;
    for (let k = 0; k < ringVerts; k++) {
      const kn = (k + 1) % ringVerts;
      indices.push(a + k, b + k, a + kn);
      indices.push(a + kn, b + k, b + kn);
    }
  }
  // 末端封口面
  const endBase = (SCARF_NODES - 1) * ringVerts;
  indices.push(endBase, endBase + 1, endBase + 2);
  indices.push(endBase, endBase + 2, endBase + 3);

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // 末端 3 束小流苏（随末节点姿态更新）
  const tasselGroup = new THREE.Group();
  const tasselGeo = new THREE.CylinderGeometry(0.008, 0.005, 0.075, 6);
  tasselGeo.rotateX(Math.PI / 2);
  const tasselMat = new THREE.MeshStandardMaterial({ color: 0xfaf6ee, roughness: 0.9 });
  for (let t = -1; t <= 1; t++) {
    const m = new THREE.Mesh(tasselGeo, tasselMat);
    m.position.set(t * 0.042, 0, 0.038);
    tasselGroup.add(m);
  }
  const group = new THREE.Group();
  group.add(mesh);
  group.add(tasselGroup);

  const _diff = new THREE.Vector3();
  const _tang = new THREE.Vector3();
  const _side = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _lookTarget = new THREE.Vector3();

  /** 重置全部 10 质点沿颈后自然垂展 */
  function reset(anchorPos) {
    for (let i = 0; i < SCARF_NODES; i++) {
      curr[i].set(
        anchorPos.x,
        anchorPos.y - i * SEG_LEN * 0.16,
        anchorPos.z + i * SEG_LEN * 0.98,
      );
      prev[i].copy(curr[i]);
    }
    syncMeshGeometry();
  }

  /**
   * 执行单次 1/120s Verlet 步进与 4 次距离/抗折弯/防穿体约束迭代
   */
  function stepFixed(dt, anchorPos, speed, crossWindX, elapsed) {
    const dt2 = dt * dt;
    curr[0].copy(anchorPos);
    prev[0].copy(anchorPos);

    // 1. 质点 Verlet 积分（含重力、迎面表观风、海风侧吹、行波飘动与单步位移限幅防炸链）
    const dragWindZ = 2.6 + speed * 1.48;
    for (let i = 1; i < SCARF_NODES; i++) {
      const c = curr[i];
      const p = prev[i];
      let vx = (c.x - p.x) * VERLET_DAMPING;
      let vy = (c.y - p.y) * VERLET_DAMPING;
      let vz = (c.z - p.z) * VERLET_DAMPING;

      // 尾部迎风 flutter 飘动波
      const flutterScale = (i / (SCARF_NODES - 1)) * (0.45 + Math.min(1.6, speed * 0.16));
      const phase = elapsed * (7.5 + speed * 0.55) - i * 0.72;
      const ax = crossWindX * 3.4 + Math.sin(phase) * 3.8 * flutterScale;
      const ay = -8.6 + Math.cos(phase * 1.25) * 2.4 * flutterScale + Math.min(3.8, speed * 0.34);
      const az = dragWindZ;

      const dx = clamp(vx + ax * dt2, -MAX_STEP_MOVE, MAX_STEP_MOVE);
      const dy = clamp(vy + ay * dt2, -MAX_STEP_MOVE, MAX_STEP_MOVE);
      const dz = clamp(vz + az * dt2, -MAX_STEP_MOVE, MAX_STEP_MOVE);

      p.copy(c);
      c.set(c.x + dx, c.y + dy, c.z + dz);
    }

    // 2. 4 次距离约束 + 隔点抗折弯约束 + 躯干/后轮球体排斥
    for (let iter = 0; iter < 4; iter++) {
      curr[0].copy(anchorPos);

      // 相邻等距约束
      for (let i = 0; i < SCARF_NODES - 1; i++) {
        const a = curr[i];
        const b = curr[i + 1];
        _diff.subVectors(b, a);
        const dist = _diff.length();
        if (dist < 1e-6) continue;
        const err = (dist - SEG_LEN) / dist;
        if (i === 0) {
          b.addScaledVector(_diff, -err);
        } else {
          a.addScaledVector(_diff, err * 0.5);
          b.addScaledVector(_diff, -err * 0.5);
        }
      }

      // 隔点温和抗折弯（避免锐角折叠）
      const bendMin = SEG_LEN * 1.72;
      for (let i = 0; i < SCARF_NODES - 2; i++) {
        const a = curr[i];
        const c = curr[i + 2];
        _diff.subVectors(c, a);
        const dist = _diff.length();
        if (dist > 1e-6 && dist < bendMin) {
          const push = ((bendMin - dist) / dist) * 0.18;
          if (i > 0) a.addScaledVector(_diff, -push * 0.5);
          c.addScaledVector(_diff, push * 0.5);
        }
      }

      // 躯干与后轮防穿模球排斥 + 最低不穿木栈道
      for (let i = 1; i < SCARF_NODES; i++) {
        const n = curr[i];
        for (let cIdx = 0; cIdx < COLLIDERS.length; cIdx++) {
          const col = COLLIDERS[cIdx];
          const rx = n.x - col.x;
          const ry = n.y - col.y;
          const rz = n.z - col.z;
          const d2 = rx * rx + ry * ry + rz * rz;
          if (d2 < col.r * col.r && d2 > 1e-8) {
            const d = Math.sqrt(d2);
            const scale = col.r / d;
            n.set(col.x + rx * scale, col.y + ry * scale, col.z + rz * scale);
          }
        }
        if (n.y < 0.08) n.y = 0.08;
      }
    }
  }

  /** 将 10 质点写入带厚度四棱带几何缓冲与末梢流苏（零 GC） */
  function syncMeshGeometry() {
    for (let i = 0; i < SCARF_NODES; i++) {
      if (i === 0) {
        _tang.subVectors(curr[1], curr[0]);
      } else if (i === SCARF_NODES - 1) {
        _tang.subVectors(curr[i], curr[i - 1]);
      } else {
        _tang.subVectors(curr[i + 1], curr[i - 1]);
      }
      if (_tang.lengthSq() < 1e-7) _tang.set(0, 0, 1);
      else _tang.normalize();

      _side.crossVectors(_worldUp, _tang);
      if (_side.lengthSq() < 1e-5) _side.set(1, 0, 0);
      else _side.normalize();
      _up.crossVectors(_tang, _side).normalize();

      const t = i / (SCARF_NODES - 1);
      const halfW = (0.052 + t * 0.018);
      const halfH = 0.0085;
      const p = curr[i];
      const base = i * ringVerts * 3;

      // 0: 左上, 1: 右上, 2: 右下, 3: 左下
      const offsets = [
        [-halfW, halfH],
        [halfW, halfH],
        [halfW, -halfH],
        [-halfW, -halfH],
      ];
      for (let k = 0; k < 4; k++) {
        const ow = offsets[k][0];
        const oh = offsets[k][1];
        positions[base + k * 3] = p.x + _side.x * ow + _up.x * oh;
        positions[base + k * 3 + 1] = p.y + _side.y * ow + _up.y * oh;
        positions[base + k * 3 + 2] = p.z + _side.z * ow + _up.z * oh;
      }
    }
    posAttr.needsUpdate = true;
    geometry.computeVertexNormals();

    // 同步末梢流苏
    const tail = curr[SCARF_NODES - 1];
    const tailPrev = curr[SCARF_NODES - 2];
    tasselGroup.position.copy(tail);
    _lookTarget.copy(tail).add(tail).sub(tailPrev);
    tasselGroup.lookAt(_lookTarget);
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
    tasselGeo.dispose();
    tasselMat.dispose();
  }

  return {
    group,
    nodes: curr,
    reset,
    stepFixed,
    syncMeshGeometry,
    dispose,
  };
}

/**
 * 二阶阻尼弹簧大喉囊物理状态（随接鱼 0/1/2/3 鼓大并受颠簸与吞咽激励晃荡）
 */
export function createSpringPouch() {
  let value = 0.12;
  let vel = 0;
  let target = 0.12;

  function setTarget(t) {
    target = clamp(t, 0.08, 1.35);
  }

  function impulse(dv) {
    vel += dv;
  }

  function stepFixed(dt, bobAccel = 0) {
    const accel = -145 * (value - target) - 11.5 * vel + bobAccel;
    vel += accel * dt;
    value = clamp(value + vel * dt, 0.05, 1.45);
    return value;
  }

  function reset() {
    value = 0.12;
    vel = 0;
    target = 0.12;
  }

  return {
    setTarget,
    impulse,
    stepFixed,
    reset,
    getValue: () => value,
  };
}
