/**
 * L1 1/120s 固定子步柔体求解器：10 质点 Verlet 航海红白围巾（4 次约束迭代 + 防穿体/后轮）与二阶弹簧大喉囊
 * 职责边界：纯局部物理状态与零 GC 立体丝带缓冲更新，严禁接触渲染器或 DOM。
 */
import * as THREE from 'three';
import { clamp } from './mathKinematics.js';

export const SCARF_NODES = 10;
export const SCARF_LENGTH = 1.08;
const MESH_SEGS = 28; // Catmull-Rom 平滑细分截面数，消除生硬折板感
const SEG_LEN = SCARF_LENGTH / (SCARF_NODES - 1);
const VERLET_DAMPING = 0.962;
const MAX_STEP_MOVE = 0.045;
const RING_SX = [-1, 1, 1, -1];
const RING_SY = [1, 1, -1, -1];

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

  // 预分配 Catmull-Rom 28 截面平滑立体布带缓冲（零 GC，细柔波浪扭转）
  const ringVerts = 4;
  const vertCount = MESH_SEGS * ringVerts;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];

  const red = new THREE.Color(0xd9483b);
  const cream = new THREE.Color(0xfaf6ee);
  for (let i = 0; i < MESH_SEGS; i++) {
    const stripeIdx = Math.floor((i / (MESH_SEGS - 1)) * 7.5);
    const col = stripeIdx % 2 === 0 ? red : cream;
    for (let k = 0; k < ringVerts; k++) {
      const idx = (i * ringVerts + k) * 3;
      colors[idx] = col.r;
      colors[idx + 1] = col.g;
      colors[idx + 2] = col.b;
    }
  }

  for (let i = 0; i < MESH_SEGS - 1; i++) {
    const a = i * ringVerts;
    const b = (i + 1) * ringVerts;
    for (let k = 0; k < ringVerts; k++) {
      const kn = (k + 1) % ringVerts;
      indices.push(a + k, b + k, a + kn);
      indices.push(a + kn, b + k, b + kn);
    }
  }
  // 末端封口面（外法线朝 +Z）
  const endBase = (MESH_SEGS - 1) * ringVerts;
  indices.push(endBase, endBase + 2, endBase + 1);
  indices.push(endBase, endBase + 3, endBase + 2);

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

  // 末端 5 条柔垂弯折丝带流苏（薄软布片，取代僵硬圆柱叉齿）
  const tasselGroup = new THREE.Group();
  const tasselGeo = new THREE.PlaneGeometry(0.018, 0.095, 1, 3);
  const tPos = tasselGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const ty = tPos.getY(i);
    const frac = (0.0475 - ty) / 0.095; // 0 根部 → 1 末梢
    tPos.setXYZ(i, tPos.getX(i) * (1 - frac * 0.45), -frac * frac * 0.032, frac * 0.092);
  }
  tasselGeo.computeVertexNormals();
  const tasselMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0x2a241c),
    emissiveIntensity: 0.25,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  const tassels = [];
  for (let t = -2; t <= 2; t++) {
    const m = new THREE.Mesh(tasselGeo, tasselMat);
    m.position.set(t * 0.036, 0, 0.0);
    m.rotation.set(0.18 + Math.abs(t) * 0.06, t * 0.08, 0);
    tasselGroup.add(m);
    tassels.push(m);
  }
  const group = new THREE.Group();
  group.add(mesh);
  group.add(tasselGroup);

  const _diff = new THREE.Vector3();
  const _tang = new THREE.Vector3();
  const _side = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _rotSide = new THREE.Vector3();
  const _rotUp = new THREE.Vector3();
  const _sampleP = new THREE.Vector3();
  const _tailPos = new THREE.Vector3();
  const _tailTang = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  const _lookTarget = new THREE.Vector3();
  const _spline = new THREE.CatmullRomCurve3(curr, false, 'centripetal', 0.5);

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

    // 1. 质点 Verlet 积分（强风吹拂飘扬 + 柔和海风侧吹与波动，单步位移限幅防炸链）
    const dragWindZ = 6.2 + speed * 2.15;
    for (let i = 1; i < SCARF_NODES; i++) {
      const c = curr[i];
      const p = prev[i];
      let vx = (c.x - p.x) * VERLET_DAMPING;
      let vy = (c.y - p.y) * VERLET_DAMPING;
      let vz = (c.z - p.z) * VERLET_DAMPING;

      // 尾部迎风 flutter 飘动波（轻盈升力托起尾段向后上方甩出身体轮廓 1+ 个头宽，呈飘逸 S 形绸带）
      const flutterScale = (i / (SCARF_NODES - 1)) * (0.72 + Math.min(2.2, speed * 0.24));
      const phase = elapsed * (8.5 + speed * 0.65) - i * 0.72;
      const ax = crossWindX * 5.6 + Math.sin(phase) * 6.8 * flutterScale;
      const ay = -4.2 + Math.cos(phase * 1.25) * 4.2 * flutterScale + Math.min(5.6, speed * 0.56);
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

  /** 将 10 质点经 Catmull-Rom 平滑细分为 28 截面波浪扭转软布围巾与垂坠丝带流苏（零 GC） */
  function syncMeshGeometry(elapsed = 0) {
    for (let i = 0; i < MESH_SEGS; i++) {
      const t = i / (MESH_SEGS - 1);
      _spline.getPoint(t, _sampleP);
      _spline.getTangent(t, _tang);
      if (_tang.lengthSq() < 1e-7) _tang.set(0, 0, 1);
      else _tang.normalize();

      // 沿围巾长度施加明显双反向 S 形飘逸弧线（根部下垂 → 中段上扬 → 尾端再下摆）与轻薄扭转，彻底告别直板感
      const env = Math.min(1, t * 2.4);
      const sCurveY = -Math.sin(t * Math.PI * 2.15 + elapsed * 3.8) * (0.14 * env);
      const sCurveX = Math.sin(t * Math.PI * 2.0 - elapsed * 3.2 + 0.7) * (0.11 * env);
      _sampleP.y += sCurveY;
      _sampleP.x += sCurveX;

      _side.crossVectors(_worldUp, _tang);
      if (_side.lengthSq() < 1e-5) _side.set(1, 0, 0);
      else _side.normalize();
      _up.crossVectors(_tang, _side).normalize();

      const twist = (Math.sin(t * Math.PI * 2.2 - elapsed * 4.2 + 0.5) * 0.78 + t * 0.48) * env;
      const ct = Math.cos(twist);
      const stw = Math.sin(twist);
      _rotSide.set(
        _side.x * ct + _up.x * stw,
        _side.y * ct + _up.y * stw,
        _side.z * ct + _up.z * stw,
      );
      _rotUp.set(
        -_side.x * stw + _up.x * ct,
        -_side.y * stw + _up.y * ct,
        -_side.z * stw + _up.z * ct,
      );

      const halfW = 0.052 + t * 0.016;
      const halfH = 0.0032;
      const base = i * ringVerts * 3;

      for (let k = 0; k < 4; k++) {
        const ow = RING_SX[k] * halfW;
        const oh = RING_SY[k] * halfH;
        positions[base + k * 3] = _sampleP.x + _rotSide.x * ow + _rotUp.x * oh;
        positions[base + k * 3 + 1] = _sampleP.y + _rotSide.y * ow + _rotUp.y * oh;
        positions[base + k * 3 + 2] = _sampleP.z + _rotSide.z * ow + _rotUp.z * oh;
      }
      if (i === MESH_SEGS - 1) {
        _tailPos.copy(_sampleP);
        _tailTang.copy(_tang);
      }
    }
    posAttr.needsUpdate = true;
    geometry.computeVertexNormals();

    // 同步末梢 5 条柔垂软布流苏（严格锚定在位移后围巾末截面中心，零脱节浮空）
    tasselGroup.position.copy(_tailPos);
    _lookTarget.copy(_tailPos).add(_tailTang);
    tasselGroup.lookAt(_lookTarget);
    for (let j = 0; j < tassels.length; j++) {
      tassels[j].rotation.x = 0.22 + Math.sin(elapsed * 9.5 + j * 1.1) * 0.14;
    }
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
