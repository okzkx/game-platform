/**
 * L0 纯算数学、闭合消扭平行传输样条（PTF）、静合批与 Alpha 保护材质工具
 * 职责边界：纯数学与几何工具层，不持有 DOM、WebAudio 或 WebGLRenderer。
 */
import * as THREE from 'three';

/** 标量夹逼 */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 线性插值 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Hermite 平滑阶跃 */
export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 将弧长进度归一化至 [0, 1) */
export function wrap01(s) {
  const m = s % 1;
  return m < 0 ? m + 1 : m;
}

/** 计算环形进度 [0, 1) 上从 a 到 b 的最短有向差值 (-0.5, 0.5] */
export function signedWrapDelta(a, b) {
  let d = (b - a) % 1;
  if (d > 0.5) d -= 1;
  if (d <= -0.5) d += 1;
  return d;
}

/** 可复现线性同余伪随机数生成器（确定性地形与装饰排布） */
export function createPrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 高刷安全的指数阻尼系数：60Hz 与 240Hz 下收敛速率一致 */
export function expDampFactor(lambda, dt) {
  return 1 - Math.exp(-lambda * dt);
}

/**
 * 为加色光效材质统一启用 Alpha 保护混合：
 * 只累加 RGB 亮度，保持 sceneRT Alpha 不变，杜绝透明背景或天空合成被挖洞。
 */
export function configureAdditiveAlphaSafe(mat) {
  mat.transparent = true;
  mat.depthWrite = false;
  mat.blending = THREE.CustomBlending;
  mat.blendEquation = THREE.AddEquation;
  mat.blendSrc = THREE.SrcAlphaFactor;
  mat.blendDst = THREE.OneFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
  return mat;
}

/**
 * 构建封闭 CatmullRomCurve3 的闭合消扭平行传输坐标系（PTF）并叠加赛道侧倾角：
 * 1) Rodrigues 递推消除普通 Frenet 在曲率拐点的 180° 翻转；
 * 2) 测算首尾全纯扭转角 Δφ 并沿弧长均匀回补，保证 s=0/1 接缝 C1 闭合；
 * 3) 对齐世界竖直基准后再叠加平滑侧倾角 bankAngleFn(s)，生成 N(s) 与 R(s)。
 */
export function buildClosedTrackFrames(controlPoints, bankAngleFn, segments = 600) {
  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'centripetal', 0.5);
  const totalLength = curve.getLength();
  const upWorld = new THREE.Vector3(0, 1, 0);

  const points = new Array(segments + 1);
  const tangents = new Array(segments + 1);
  const ptfUps = new Array(segments + 1);

  for (let i = 0; i <= segments; i++) {
    const s = i === segments ? 0 : i / segments;
    points[i] = curve.getPointAt(s);
    tangents[i] = curve.getTangentAt(s).normalize();
  }
  tangents[segments].copy(tangents[0]);

  // 初始正交法平面基底
  const right0 = new THREE.Vector3().crossVectors(tangents[0], upWorld);
  if (right0.lengthSq() < 1e-6) right0.set(1, 0, 0);
  right0.normalize();
  ptfUps[0] = new THREE.Vector3().crossVectors(right0, tangents[0]).normalize();

  const rotAxis = new THREE.Vector3();
  const rotQuat = new THREE.Quaternion();
  const nextUp = new THREE.Vector3();

  // Rodrigues 平行传输递推
  for (let i = 0; i < segments; i++) {
    const t0 = tangents[i];
    const t1 = tangents[i + 1];
    rotAxis.crossVectors(t0, t1);
    const axisLen = rotAxis.length();
    nextUp.copy(ptfUps[i]);
    if (axisLen > 1e-7) {
      rotAxis.divideScalar(axisLen);
      const angle = Math.acos(clamp(t0.dot(t1), -1, 1));
      rotQuat.setFromAxisAngle(rotAxis, angle);
      nextUp.applyQuaternion(rotQuat);
    }
    // Gram-Schmidt 正交化消除累积数值漂移
    nextUp.addScaledVector(t1, -nextUp.dot(t1)).normalize();
    ptfUps[i + 1] = nextUp.clone();
  }

  // 计算闭合首尾全纯扭转角 Δφ 并均匀回补
  const crossEnd = new THREE.Vector3().crossVectors(ptfUps[0], ptfUps[segments]);
  const sinPhi = crossEnd.dot(tangents[0]);
  const cosPhi = clamp(ptfUps[0].dot(ptfUps[segments]), -1, 1);
  const holonomyTwist = Math.atan2(sinPhi, cosPhi);

  const closedUps = new Array(segments + 1);
  const closedRights = new Array(segments + 1);
  const rawPsi = new Float64Array(segments + 1);

  for (let i = 0; i <= segments; i++) {
    const frac = i / segments;
    rotQuat.setFromAxisAngle(tangents[i], -holonomyTwist * frac);
    const u = ptfUps[i].clone().applyQuaternion(rotQuat);
    u.addScaledVector(tangents[i], -u.dot(tangents[i])).normalize();
    const r = new THREE.Vector3().crossVectors(tangents[i], u).normalize();
    closedUps[i] = u;
    closedRights[i] = r;
    rawPsi[i] = Math.atan2(upWorld.dot(r), upWorld.dot(u));
  }

  // 展开世界竖直参考角 ψ(s) 并叠加用户侧倾角 β(s)
  const normals = new Array(segments + 1);
  const rights = new Array(segments + 1);
  const banks = new Float32Array(segments + 1);
  const curvatures = new Float32Array(segments + 1);

  let unwrappedPsi = rawPsi[0];
  for (let i = 0; i <= segments; i++) {
    if (i > 0) {
      let delta = rawPsi[i] - rawPsi[i - 1];
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      unwrappedPsi += delta;
    }
    const s = i === segments ? 0 : i / segments;
    const bank = bankAngleFn ? bankAngleFn(s) : 0;
    banks[i] = bank;

    const alpha = unwrappedPsi + bank;
    const cosA = Math.cos(alpha);
    const sinA = Math.sin(alpha);
    const n = new THREE.Vector3()
      .addScaledVector(closedUps[i], cosA)
      .addScaledVector(closedRights[i], sinA)
      .normalize();
    const r = new THREE.Vector3().crossVectors(tangents[i], n).normalize();
    normals[i] = n;
    rights[i] = r;
  }

  // 强制接缝末点严格一致
  points[segments].copy(points[0]);
  tangents[segments].copy(tangents[0]);
  normals[segments].copy(normals[0]);
  rights[segments].copy(rights[0]);
  banks[segments] = banks[0];

  // 计算水平有向曲率 κ(s)（右弯为正、左弯为负，供 AI 预判漂移）
  const stepDist = totalLength / segments;
  const dtVec = new THREE.Vector3();
  for (let i = 0; i < segments; i++) {
    const prevIdx = (i - 1 + segments) % segments;
    const nextIdx = (i + 1) % segments;
    dtVec.subVectors(tangents[nextIdx], tangents[prevIdx]);
    curvatures[i] = dtVec.dot(rights[i]) / (2 * stepDist);
  }
  curvatures[segments] = curvatures[0];

  return {
    curve,
    segments,
    totalLength,
    points,
    tangents,
    normals,
    rights,
    banks,
    curvatures,
  };
}

/**
 * 按归一化弧长 s ∈ [0, 1) 从预计算 PTF 表中零分配线性插值标架。
 */
export function sampleTrackFrame(frameData, s, outPoint, outTangent, outNormal, outRight) {
  const sn = wrap01(s);
  const f = sn * frameData.segments;
  const i0 = Math.floor(f) % frameData.segments;
  const i1 = (i0 + 1) % frameData.segments;
  const t = f - Math.floor(f);

  outPoint.lerpVectors(frameData.points[i0], frameData.points[i1], t);
  outTangent.lerpVectors(frameData.tangents[i0], frameData.tangents[i1], t).normalize();
  outNormal.lerpVectors(frameData.normals[i0], frameData.normals[i1], t).normalize();
  outRight.crossVectors(outTangent, outNormal).normalize();
  return lerp(frameData.curvatures[i0], frameData.curvatures[i1], t);
}

const _projDiff = new THREE.Vector3();

/**
 * 时序窗口 Frenet-Progress 样条投影器：
 * 在 [prevS - windowHalf, prevS + windowHalf] 内搜寻最近段并做 2 次切线牛顿细化，
 * 根除双层高架交叉上下错层吸附，且恒定 O(1)、零堆内存分配。
 */
export function projectPointOnFrames(frameData, worldPos, prevS, windowHalf, outSample) {
  const N = frameData.segments;
  const pts = frameData.points;
  const fullScan = prevS === null || prevS === undefined || windowHalf >= 0.49;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (fullScan) {
    for (let i = 0; i < N; i++) {
      const dSq = pts[i].distanceToSquared(worldPos);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  } else {
    const center = Math.round(wrap01(prevS) * N) % N;
    const halfSteps = Math.max(4, Math.ceil(windowHalf * N));
    for (let offset = -halfSteps; offset <= halfSteps; offset++) {
      const idx = (center + offset + N * 4) % N;
      const dSq = pts[idx].distanceToSquared(worldPos);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  // 2 次沿切向弧长牛顿细化
  let s = bestIdx / N;
  const invLen = 1 / frameData.totalLength;
  for (let iter = 0; iter < 2; iter++) {
    sampleTrackFrame(frameData, s, outSample.point, outSample.tangent, outSample.normal, outSample.right);
    _projDiff.subVectors(worldPos, outSample.point);
    const along = _projDiff.dot(outSample.tangent);
    s = wrap01(s + along * invLen);
  }

  const curvature = sampleTrackFrame(
    frameData,
    s,
    outSample.point,
    outSample.tangent,
    outSample.normal,
    outSample.right,
  );
  _projDiff.subVectors(worldPos, outSample.point);

  outSample.s = s;
  outSample.lateralOffset = _projDiff.dot(outSample.right);
  outSample.curvature = curvature;
  return outSample;
}

/**
 * 构建带平滑倒角的圆角盒几何体（用于替代尖锐方块，确保精雕玩具质感）
 */
export function createRoundedBoxGeometry(width, height, depth, radius = 0.04, bevelSegments = 2) {
  const r = Math.min(radius, width * 0.45, height * 0.45, depth * 0.45);
  const hw = width * 0.5 - r;
  const hh = height * 0.5 - r;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh - r);
  shape.lineTo(hw, -hh - r);
  shape.quadraticCurveTo(hw + r, -hh - r, hw + r, -hh);
  shape.lineTo(hw + r, hh);
  shape.quadraticCurveTo(hw + r, hh + r, hw, hh + r);
  shape.lineTo(-hw, hh + r);
  shape.quadraticCurveTo(-hw - r, hh + r, -hw - r, hh);
  shape.lineTo(-hw - r, -hh);
  shape.quadraticCurveTo(-hw - r, -hh - r, -hw, -hh - r);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, depth - r * 2),
    bevelEnabled: true,
    bevelThickness: r,
    bevelSize: r,
    bevelSegments,
    curveSegments: 4,
  });
  geo.center();
  return geo;
}

/**
 * 静态几何体合批器（强制校验镜像负行列式并自动翻转三角形绕序）：
 * 接收 [{ geometry, matrix, color }]，统一展开为非索引 BufferGeometry，
 * 当 matrix.determinant() < 0 时自动交换顶点 (1, 2) 绕序并经逆转置矩阵校正法线。
 */
export function mergeStaticParts(parts) {
  let totalVerts = 0;
  const prepared = [];

  for (const part of parts) {
    const src = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (!src.getAttribute('normal')) src.computeVertexNormals();
    const pos = src.getAttribute('position');
    totalVerts += pos.count;
    prepared.push({ geo: src, matrix: part.matrix || null, color: part.color || null });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  const vPos = new THREE.Vector3();
  const vNor = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();
  const tmpColor = new THREE.Color();

  let writeVert = 0;
  for (const item of prepared) {
    const { geo, matrix, color } = item;
    const posAttr = geo.getAttribute('position');
    const norAttr = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const colAttr = geo.getAttribute('color');

    const flipped = Boolean(matrix && matrix.determinant() < 0);
    if (matrix) normalMat.getNormalMatrix(matrix);
    if (color !== null) tmpColor.set(color);

    const count = posAttr.count;
    for (let i = 0; i < count; i += 3) {
      // 负行列式镜像部件翻转三角绕序，保证正面法线与背面剔除正确
      const order0 = i;
      const order1 = flipped ? i + 2 : i + 1;
      const order2 = flipped ? i + 1 : i + 2;
      const indices = [order0, order1, order2];

      for (let k = 0; k < 3; k++) {
        const srcIdx = indices[k];
        const dst = writeVert++;

        vPos.fromBufferAttribute(posAttr, srcIdx);
        vNor.fromBufferAttribute(norAttr, srcIdx);
        if (matrix) {
          vPos.applyMatrix4(matrix);
          vNor.applyMatrix3(normalMat).normalize();
        }

        positions[dst * 3] = vPos.x;
        positions[dst * 3 + 1] = vPos.y;
        positions[dst * 3 + 2] = vPos.z;

        normals[dst * 3] = vNor.x;
        normals[dst * 3 + 1] = vNor.y;
        normals[dst * 3 + 2] = vNor.z;

        if (uvAttr) {
          uvs[dst * 2] = uvAttr.getX(srcIdx);
          uvs[dst * 2 + 1] = uvAttr.getY(srcIdx);
        }

        if (color !== null) {
          colors[dst * 3] = tmpColor.r;
          colors[dst * 3 + 1] = tmpColor.g;
          colors[dst * 3 + 2] = tmpColor.b;
        } else if (colAttr) {
          colors[dst * 3] = colAttr.getX(srcIdx);
          colors[dst * 3 + 1] = colAttr.getY(srcIdx);
          colors[dst * 3 + 2] = colAttr.getZ(srcIdx);
        } else {
          colors[dst * 3] = 1;
          colors[dst * 3 + 1] = 1;
          colors[dst * 3 + 2] = 1;
        }
      }
    }
    geo.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.computeBoundingSphere();
  return out;
}
