// L1 软体物理与着色注入层：底部 y=0 锚定二阶弹簧形变、GPU 世界空间着色注入器与 CPU 精确正逆采样

import * as THREE from 'three';
import { SLICE_HEIGHT_REF, clamp, lerp } from './mathNoise.js';

/** 共享世界空间果冻形变 GLSL（确保地形、水体、植物、栈桥与巨蟹脚尖零相对漂移） */
export const GLSL_JELLY_DEFORM_CHUNK = /* glsl */ `
uniform vec2 uJellyTilt;
uniform float uJellySquash;
uniform vec3 uJellyWave;
uniform vec4 uJellyImpact0;
uniform vec4 uJellyImpact1;

vec3 gpEvalJellyDeform(vec3 wp) {
  float hNorm = clamp(wp.y / ${SLICE_HEIGHT_REF.toFixed(2)}, 0.0, 1.35);
  float hClamp = min(hNorm, 1.0);
  // y = 0 处严格为 0，底部牢牢锚定在画廊舞台上
  float bend = hClamp * hClamp * (1.32 - 0.32 * hClamp) + max(hNorm - 1.0, 0.0) * 0.95;

  // 水平弹性剪切摇晃 + 垂直软弹压扁
  vec3 outP = wp;
  outP.x += uJellyTilt.x * bend * 0.54;
  outP.z += uJellyTilt.y * bend * 0.54;
  outP.y += uJellySquash * hNorm * 0.22;

  // 体积守恒微鼓腹（中部最大、底与顶柔和收敛）
  float bulge = -0.36 * uJellySquash * sin(3.14159265 * hClamp);
  outP.x *= (1.0 + bulge * 0.14);
  outP.z *= (1.0 + bulge * 0.14);

  // 轻柔行波余震（沿高程滞后）
  float wPhase = uJellyWave.x - hClamp * 2.1;
  float wAmp = uJellyWave.y * bend;
  outP.x += cos(uJellyWave.z) * sin(wPhase) * wAmp;
  outP.z += sin(uJellyWave.z) * sin(wPhase) * wAmp;

  // 2 槽局部拍水径向果冻微颤
  if (abs(uJellyImpact0.z) > 0.0005) {
    float d0 = length(wp.xz - uJellyImpact0.xy);
    float env0 = exp(-d0 * 0.85) * uJellyImpact0.z * hClamp;
    outP.y += sin(d0 * 3.8 - uJellyImpact0.w) * env0 * 0.095;
  }
  if (abs(uJellyImpact1.z) > 0.0005) {
    float d1 = length(wp.xz - uJellyImpact1.xy);
    float env1 = exp(-d1 * 0.85) * uJellyImpact1.z * hClamp;
    outP.y += sin(d1 * 3.8 - uJellyImpact1.w) * env1 * 0.095;
  }

  return outP;
}
`;

export function createJellySpring() {
  const state = {
    tx: 0,
    tz: 0,
    vx: 0,
    vz: 0,
    squash: 0,
    vSquash: 0,
    wavePhase: 0,
    waveAmp: 0,
    waveAngle: 0.6,
    energy: 0,
    impacts: [
      { x: 0, z: 0, amp: 0, phase: 0 },
      { x: 0, z: 0, amp: 0, phase: 0 },
    ],
    nextImpactSlot: 0,
  };

  const uniforms = {
    uJellyTilt: { value: new THREE.Vector2(0, 0) },
    uJellySquash: { value: 0 },
    uJellyWave: { value: new THREE.Vector3(0, 0, 0.6) },
    uJellyImpact0: { value: new THREE.Vector4(0, 0, 0, 0) },
    uJellyImpact1: { value: new THREE.Vector4(0, 0, 0, 0) },
  };

  let softness = 0.58;

  function setSoftness(val) {
    softness = clamp(val, 0, 1);
  }

  /** 注入水平剪切冲量（划水/巨蟹苏醒晃动） */
  function addShearImpulse(ix, iz) {
    const gain = lerp(0.52, 1.45, softness);
    state.vx = clamp(state.vx + ix * gain, -4.5, 4.5);
    state.vz = clamp(state.vz + iz * gain, -4.5, 4.5);
    const mag = Math.hypot(ix, iz);
    if (mag > 0.01) {
      state.waveAngle = Math.atan2(iz, ix);
      state.waveAmp = clamp(state.waveAmp + mag * 0.055 * gain, 0, 0.16);
    }
  }

  /** 注入垂直 Q 弹压扁/回弹冲量（双击/落水/巨蟹起身落地） */
  function addVerticalBounce(strength) {
    const gain = lerp(0.55, 1.45, softness);
    state.vSquash = clamp(state.vSquash + strength * gain, -4.5, 4.5);
  }

  /** 在水面局部点位注入径向果冻波纹 */
  function addImpactAt(x, z, strength = 0.45) {
    const gain = lerp(0.55, 1.35, softness);
    const slot = state.impacts[state.nextImpactSlot];
    state.nextImpactSlot = (state.nextImpactSlot + 1) & 1;
    slot.x = x;
    slot.z = z;
    slot.amp = clamp(strength * gain, 0, 1.2);
    slot.phase = 0;
  }

  /** 固定子步长二阶弹簧阻尼积分（dt 已在外层钳位 <= 0.033） */
  function step(dt) {
    const stiffness = lerp(165, 58, softness);
    const damping = lerp(6.8, 2.35, softness);
    const vStiff = stiffness * 1.28;
    const vDamp = damping * 1.08;

    const subSteps = 2;
    const h = dt / subSteps;
    for (let s = 0; s < subSteps; s += 1) {
      const ax = -stiffness * state.tx - damping * state.vx;
      const az = -stiffness * state.tz - damping * state.vz;
      state.vx += ax * h;
      state.vz += az * h;
      state.tx = clamp(state.tx + state.vx * h, -0.58, 0.58);
      state.tz = clamp(state.tz + state.vz * h, -0.58, 0.58);

      const ay = -vStiff * state.squash - vDamp * state.vSquash;
      state.vSquash += ay * h;
      state.squash = clamp(state.squash + state.vSquash * h, -0.45, 0.45);
    }

    state.wavePhase += dt * lerp(11.5, 7.2, softness);
    state.waveAmp *= Math.exp(-dt * lerp(4.2, 1.7, softness));
    if (state.waveAmp < 1e-4) state.waveAmp = 0;

    for (let i = 0; i < 2; i += 1) {
      const imp = state.impacts[i];
      if (imp.amp > 1e-4) {
        imp.phase += dt * 11.5;
        imp.amp *= Math.exp(-dt * lerp(4.8, 2.1, softness));
      } else {
        imp.amp = 0;
      }
    }

    state.energy =
      Math.hypot(state.tx, state.tz) * 2.2 +
      Math.hypot(state.vx, state.vz) * 0.24 +
      Math.abs(state.squash) * 1.8 +
      Math.abs(state.vSquash) * 0.2;

    uniforms.uJellyTilt.value.set(state.tx, state.tz);
    uniforms.uJellySquash.value = state.squash;
    uniforms.uJellyWave.value.set(state.wavePhase, state.waveAmp, state.waveAngle);
    uniforms.uJellyImpact0.value.set(
      state.impacts[0].x,
      state.impacts[0].z,
      state.impacts[0].amp,
      state.impacts[0].phase,
    );
    uniforms.uJellyImpact1.value.set(
      state.impacts[1].x,
      state.impacts[1].z,
      state.impacts[1].amp,
      state.impacts[1].phase,
    );
  }

  /** CPU 同构正形变采样（与 GLSL gpEvalJellyDeform 严格等价） */
  function deformPointCPU(src, out = new THREE.Vector3()) {
    const hNorm = clamp(src.y / SLICE_HEIGHT_REF, 0, 1.35);
    const hClamp = Math.min(hNorm, 1);
    const bend = hClamp * hClamp * (1.32 - 0.32 * hClamp) + Math.max(hNorm - 1, 0) * 0.95;

    let x = src.x + state.tx * bend * 0.54;
    let z = src.z + state.tz * bend * 0.54;
    let y = src.y + state.squash * hNorm * 0.22;

    const bulge = -0.36 * state.squash * Math.sin(Math.PI * hClamp);
    x *= 1 + bulge * 0.14;
    z *= 1 + bulge * 0.14;

    const wPhase = state.wavePhase - hClamp * 2.1;
    const wAmp = state.waveAmp * bend;
    x += Math.cos(state.waveAngle) * Math.sin(wPhase) * wAmp;
    z += Math.sin(state.waveAngle) * Math.sin(wPhase) * wAmp;

    for (let i = 0; i < 2; i += 1) {
      const imp = state.impacts[i];
      if (Math.abs(imp.amp) > 0.0005) {
        const d = Math.hypot(src.x - imp.x, src.z - imp.z);
        const env = Math.exp(-d * 0.85) * imp.amp * hClamp;
        y += Math.sin(d * 3.8 - imp.phase) * env * 0.095;
      }
    }

    return out.set(x, y, z);
  }

  const _tmpInv = new THREE.Vector3();
  const _tmpDef = new THREE.Vector3();

  /** 3 步 Picard 不动点逆形变（将屏幕射线转回未形变切片空间用于精确拾取） */
  function undeformPointCPU(deformedPt, out = new THREE.Vector3()) {
    out.copy(deformedPt);
    if (state.energy < 0.002) return out;
    for (let iter = 0; iter < 3; iter += 1) {
      deformPointCPU(out, _tmpDef);
      _tmpInv.copy(deformedPt).sub(_tmpDef);
      out.add(_tmpInv);
    }
    return out;
  }

  /**
   * 为任意 Three.js r175 标准/物理材质注入共享世界空间果冻形变，
   * 可选附带 extraCompile(shader) 以在同一遍中挂载地层/湿沙/焦散等片段着色逻辑。
   */
  function injectMaterial(material, options = {}) {
    const { cacheTag = 'gp-jelly-std', extraCompile = null, exportUndeformed = false } = options;
    material.customProgramCacheKey = () => cacheTag;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uJellyTilt = uniforms.uJellyTilt;
      shader.uniforms.uJellySquash = uniforms.uJellySquash;
      shader.uniforms.uJellyWave = uniforms.uJellyWave;
      shader.uniforms.uJellyImpact0 = uniforms.uJellyImpact0;
      shader.uniforms.uJellyImpact1 = uniforms.uJellyImpact1;

      const varyingDecl = exportUndeformed ? 'varying vec3 vGpUndeformedPos;\n' : '';
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>\n${varyingDecl}${GLSL_JELLY_DEFORM_CHUNK}`,
      );

      // 替换 project_vertex：先算未形变世界坐标，再统一施加果冻形变并投影
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 gpWorldPos = modelMatrix * mvPosition;
        ${exportUndeformed ? 'vGpUndeformedPos = gpWorldPos.xyz;' : ''}
        gpWorldPos.xyz = gpEvalJellyDeform( gpWorldPos.xyz );
        mvPosition = viewMatrix * gpWorldPos;
        gl_Position = projectionMatrix * mvPosition;
        `,
      );

      // 同步 worldpos_vertex 使阴影采样与世界光照与形变顶点保持一致
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
        #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
          vec4 worldPosition = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            worldPosition = instanceMatrix * worldPosition;
          #endif
          worldPosition = modelMatrix * worldPosition;
          worldPosition.xyz = gpEvalJellyDeform( worldPosition.xyz );
        #endif
        `,
      );

      if (exportUndeformed) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vGpUndeformedPos;\n',
        );
      }

      if (typeof extraCompile === 'function') {
        extraCompile(shader);
      }
    };
    material.needsUpdate = true;
    return material;
  }

  /** 构造共享阴影深度材质，确保投射阴影随果冻同步 Q 弹形变 */
  const sharedDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  injectMaterial(sharedDepthMaterial, { cacheTag: 'gp-jelly-depth' });

  function reset() {
    state.tx = 0;
    state.tz = 0;
    state.vx = 0;
    state.vz = 0;
    state.squash = 0;
    state.vSquash = 0;
    state.waveAmp = 0;
    state.energy = 0;
    state.impacts[0].amp = 0;
    state.impacts[1].amp = 0;
    step(0.001);
  }

  function dispose() {
    sharedDepthMaterial.dispose();
  }

  return {
    state,
    uniforms,
    sharedDepthMaterial,
    setSoftness,
    addShearImpulse,
    addVerticalBounce,
    addImpactAt,
    step,
    deformPointCPU,
    undeformPointCPU,
    injectMaterial,
    reset,
    dispose,
  };
}
