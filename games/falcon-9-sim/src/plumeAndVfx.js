/**
 * L2 航天多阶段尾焰（4 层+马赫环）、MVac 真空紫青大羽流、Max-Q 凝结云锥、水冷软雾与冷氮气 RCS 特效池
 * 职责边界：严格执行对数深度 logdepthbuf 注入、Alpha 保护混合（blendSrcAlpha=Zero, blendDstAlpha=One）、
 * C04（动态 InstancedMesh frustumCulled=false + dispose）与 C06（ShaderMaterial 无条件 varying 传 instanceColor），
 * 全定长 TypedArray 零 GC 对象池，支持跳段时瞬时清空并稳态重建无残影。
 */
import * as THREE from 'three';
import {
  LOGDEPTH_FRAG_MAIN,
  LOGDEPTH_FRAG_PARS,
  LOGDEPTH_VERT_MAIN,
  LOGDEPTH_VERT_PARS,
  ROCKET_DIMS,
  SITE_COORDS,
  clamp,
  configureAlphaSafeBlending,
  createRng,
  smoothstep,
} from './f9Constants.js';

/** 离屏生成 256×256 柔边 FBM 云雾贴图（严禁实心白球充水雾浓烟） */
function createSoftCloudTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const data = img.data;

  const hash = (ix, iy) => {
    let n = (ix * 374761393 + iy * 668265263) | 0;
    n = (n ^ (n >> 13)) * 1274126177;
    return ((n ^ (n >> 16)) >>> 0) / 4294967296;
  };
  const vnoise = (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const d = hash(ix, iy + 1);
    const e = hash(ix + 1, iy + 1);
    return a + (b - a) * u + (d - a) * v + (a - b - d + e) * u * v;
  };

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const nx = (x / S) * 2 - 1;
      const ny = (y / S) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const radial = Math.max(0, 1 - r);
      const fbm =
        0.54 * vnoise(x * 0.032 + 11, y * 0.032 + 7) +
        0.3 * vnoise(x * 0.072 + 23, y * 0.072 + 19) +
        0.16 * vnoise(x * 0.14 + 41, y * 0.14 + 37);
      const alpha = clamp(Math.pow(radial, 1.55) * (0.48 + 0.92 * fbm) * 1.15, 0, 1);
      const lum = Math.round(230 + 25 * fbm);
      const idx = (y * S + x) * 4;
      data[idx] = lum;
      data[idx + 1] = lum + 2;
      data[idx + 2] = Math.min(255, lum + 5);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 构造向下张开的开放式锥壳（顶部 y=0 接喷管，底部 y=-1） */
function createPlumeShellGeometry(topRadius, bottomRadius, radialSegs, heightSegs) {
  const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, 1.0, radialSegs, heightSegs, true);
  geo.translate(0, -0.5, 0);
  return geo;
}

export function createPlumeAndVfx(scene, vehicle) {
  const disposables = [];
  const track = (x) => {
    disposables.push(x);
    return x;
  };
  const softCloudTex = track(createSoftCloudTexture());

  // ==================== 1. 梅林 1D 4 层尾焰（L1 炽白内芯 + L2 马赫环 + L3 橙黄外焰 + L4 真空膨胀羽流） ====================
  const merlinPlumeGroup = new THREE.Group();
  merlinPlumeGroup.name = 'Merlin_Plume_4Layer';
  vehicle.stage1Group.add(merlinPlumeGroup);

  const sharedPlumeGeo = track(createPlumeShellGeometry(0.95, 2.3, 36, 20));
  const merlinPlumeMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uThrottle: { value: 0 },
          uAltKm: { value: 0 },
          uEngineRatio: { value: 1.0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          uniform float uTime;
          uniform float uAltKm;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            // 沿轴向距喷口归一化距离 s ∈ [0, 1]（0 = 喷口出口，1 = 羽流尾端）
            float s = clamp(-position.y, 0.0, 1.0);
            vec3 p = position;
            // 低气压时羽流沿轴向呈钟形指数膨胀
            float vacExpand = smoothstep(10.0, 58.0, uAltKm);
            float bell = 1.0 + vacExpand * pow(s, 0.72) * 5.2;
            float turb = 1.0 + 0.06 * sin(s * 24.0 - uTime * 42.0) * s;
            p.x *= bell * turb;
            p.z *= bell * turb;
            vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
            vViewPos = -mvPos.xyz;
            vNormalV = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mvPos;
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uTime;
          uniform float uThrottle;
          uniform float uAltKm;
          uniform float uEngineRatio;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;

          float hash21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.5);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
              mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }

          void main() {
            if (uThrottle < 0.01) discard;
            float s = clamp(1.0 - vUv.y, 0.0, 1.0);
            vec3 V = normalize(vViewPos);
            float fresnel = abs(dot(normalize(vNormalV), V));
            float edgeSoft = pow(clamp(fresnel, 0.0, 1.0), 1.35);

            // 高频湍流卷动
            float n1 = vnoise(vec2(vUv.x * 8.0, s * 9.0 - uTime * 11.5));
            float n2 = vnoise(vec2(vUv.x * 16.0 + 3.1, s * 18.0 - uTime * 21.0));
            float turb = 0.65 * n1 + 0.35 * n2;
            float flicker = 0.92 + 0.08 * sin(uTime * 138.0 + s * 14.0);

            // L1：喷口炽白内芯（#fff8ea，前 28% 轴向强辉光）
            float coreMask = exp(-s * 4.4) * pow(fresnel, 0.9);
            vec3 coreCol = vec3(1.0, 0.973, 0.918) * (3.2 * coreMask);

            // L2：清晰 5–6 个激波马赫环（严格按海拔平滑消退，真空绝不出现马赫环）
            float machVis = 1.0 - smoothstep(8.0, 22.0, uAltKm);
            float phaseJitter = 0.05 * sin(uTime * 188.0);
            float freq = mix(6.0, 3.2, smoothstep(0.0, 18.0, uAltKm));
            float machWave = pow(0.5 + 0.5 * cos(6.28318 * (s * freq + phaseJitter)), 9.5);
            float machEnv = smoothstep(0.02, 0.1, s) * exp(-s * 2.55) * pow(fresnel, 1.15);
            vec3 machCol = vec3(1.0, 0.945, 0.816) * (2.65 * machWave * machEnv * machVis);

            // L3：橙黄湍流外焰护套（#ff9438 -> #ffb347）
            float sheathEnv = smoothstep(0.0, 0.08, s) * pow(max(0.0, 1.0 - s), 1.28) * (0.62 + 0.58 * turb);
            vec3 sheathCol = mix(vec3(1.0, 0.70, 0.28), vec3(1.0, 0.42, 0.14), smoothstep(0.12, 0.85, s));
            float atmoStay = 1.0 - smoothstep(26.0, 62.0, uAltKm);
            vec3 layer3 = sheathCol * (1.28 * sheathEnv * edgeSoft * (0.25 + 0.75 * atmoStay));

            // L4：高空膨胀真空羽流（核心 #ffd9b0 -> 中段 #8ec8ff -> 外缘 #a580ff）
            float vacVis = smoothstep(14.0, 56.0, uAltKm);
            vec3 vacCol = mix(vec3(1.0, 0.85, 0.69), vec3(0.557, 0.784, 1.0), smoothstep(0.08, 0.46, s));
            vacCol = mix(vacCol, vec3(0.647, 0.502, 1.0), smoothstep(0.42, 0.92, s));
            float vacEnv = smoothstep(0.0, 0.12, s) * pow(max(0.0, 1.0 - s), 1.45) * edgeSoft;
            vec3 layer4 = vacCol * (0.58 * vacEnv * vacVis);

            vec3 totalRgb = (coreCol + machCol + layer3 + layer4) * uThrottle * flicker * (0.55 + 0.45 * uEngineRatio);
            float alpha = clamp((coreMask * 0.95 + machWave * machEnv * machVis * 0.85 + sheathEnv * edgeSoft * 0.72 + vacEnv * vacVis * 0.22) * uThrottle, 0.0, 0.96);
            alpha *= smoothstep(1.0, 0.82, s);
            if (alpha < 0.004) discard;

            gl_FragColor = vec4(totalRgb, alpha);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'additive',
    ),
  );
  const mainPlumeMesh = new THREE.Mesh(sharedPlumeGeo, merlinPlumeMat);
  mainPlumeMesh.renderOrder = 55;
  merlinPlumeGroup.add(mainPlumeMesh);

  // 独立 9 喷口近场炽白火焰内芯锥（喷口下游 0–8m 分束可见，随后汇入主羽流）
  const nozzleCoreGeo = track(createPlumeShellGeometry(0.36, 0.52, 14, 4));
  const nozzleCoreMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uThrottle: { value: 0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            #ifdef USE_INSTANCING
              vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
              vNormalV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
            #else
              vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
              vNormalV = normalize(normalMatrix * normal);
            #endif
            vViewPos = -mvPos.xyz;
            gl_Position = projectionMatrix * mvPos;
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uTime;
          uniform float uThrottle;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            if (uThrottle < 0.01) discard;
            float s = clamp(1.0 - vUv.y, 0.0, 1.0);
            float fresnel = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 0.85);
            float mach = pow(0.5 + 0.5 * cos(s * 18.85 - uTime * 35.0), 6.0);
            vec3 col = mix(vec3(1.0, 0.98, 0.92), vec3(1.0, 0.72, 0.34), s) * (2.6 + 1.1 * mach);
            float a = pow(max(0.0, 1.0 - s), 1.35) * fresnel * uThrottle;
            gl_FragColor = vec4(col, a);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'additive',
    ),
  );
  const nozzleCoreInst = new THREE.InstancedMesh(nozzleCoreGeo, nozzleCoreMat, 9);
  nozzleCoreInst.frustumCulled = false;
  nozzleCoreInst.renderOrder = 70;
  merlinPlumeGroup.add(nozzleCoreInst);
  disposables.push(nozzleCoreInst);

  // ==================== 2. 二级 MVac 近真空淡紫/青蓝大羽流（零马赫环，挂 Layer 0+2） ====================
  const mvacPlumeGeo = track(createPlumeShellGeometry(1.48, 12.8, 40, 16));
  const mvacPlumeMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uThrottle: { value: 0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            float s = clamp(-position.y, 0.0, 1.0);
            vec3 p = position;
            // 真空自由分子流宽大抛物钟形膨胀（张角 > 60°，无激波压缩）
            float flare = 1.0 + pow(s, 0.62) * 1.45;
            p.x *= flare;
            p.z *= flare;
            vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
            vViewPos = -mvPos.xyz;
            vNormalV = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mvPos;
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uTime;
          uniform float uThrottle;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            if (uThrottle < 0.01) discard;
            float s = clamp(1.0 - vUv.y, 0.0, 1.0);
            float fresnel = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.55);
            // 喷口前 5% 亮白紫核心 -> 青蓝 #8ec8ff -> 淡紫 #a580ff -> 外缘透明
            vec3 c0 = vec3(0.96, 0.94, 1.0) * 2.2;
            vec3 c1 = vec3(0.557, 0.784, 1.0);
            vec3 c2 = vec3(0.647, 0.502, 1.0);
            vec3 c3 = vec3(0.478, 0.424, 0.851);
            vec3 col = mix(c0, c1, smoothstep(0.0, 0.14, s));
            col = mix(col, c2, smoothstep(0.14, 0.56, s));
            col = mix(col, c3, smoothstep(0.56, 1.0, s));
            float shimmer = 0.93 + 0.07 * sin(s * 9.0 - uTime * 14.0 + vUv.x * 6.283);
            float env = smoothstep(0.0, 0.05, s) * pow(max(0.0, 1.0 - s), 1.65) * fresnel;
            float alpha = clamp(env * 0.24 * uThrottle, 0.0, 0.28);
            if (alpha < 0.002) discard;
            gl_FragColor = vec4(col * shimmer * 1.15, alpha);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'additive',
    ),
  );
  const mvacPlumeMesh = new THREE.Mesh(mvacPlumeGeo, mvacPlumeMat);
  mvacPlumeMesh.position.y = -ROCKET_DIMS.mvacNozzleLength;
  mvacPlumeMesh.scale.set(1, 34, 1);
  mvacPlumeMesh.renderOrder = 40;
  mvacPlumeMesh.layers.enable(2);
  vehicle.stage2Group.add(mvacPlumeMesh);

  // ==================== 3. Max-Q 跨音速凝结云锥（Normal 混合反光云雾，非发光环，碎裂 FBM 边缘） ====================
  const vaporGroup = new THREE.Group();
  vaporGroup.position.y = ROCKET_DIMS.nozzleLength + ROCKET_DIMS.s1Length + 4.8;
  vehicle.stage1Group.add(vaporGroup);

  const vaporGeoOuter = track(new THREE.ConeGeometry(6.8, 12.5, 44, 8, true));
  const vaporGeoInner = track(new THREE.ConeGeometry(5.6, 10.2, 36, 6, true));
  const vaporMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uMix: { value: 0 },
          uSunDir: { value: new THREE.Vector3(-0.62, 0.52, 0.58).normalize() },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            vNormalW = normalize(mat3(modelMatrix) * normal);
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mvPos.xyz;
            vNormalV = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mvPos;
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uTime;
          uniform float uMix;
          uniform vec3 uSunDir;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vNormalV;
          varying vec3 vViewPos;

          float hash21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.5);
            return fract(p.x * p.y);
          }
          float noise2(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
              mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }
          float fbm(vec2 p) {
            return 0.55 * noise2(p) + 0.30 * noise2(p * 2.1 + 5.2) + 0.15 * noise2(p * 4.3 + 11.7);
          }

          void main() {
            if (uMix < 0.005) discard;
            // vUv.y: 1 顶点靠近整流罩肩部，0 尾缘向后张开
            float flow = fbm(vec2(vUv.x * 7.0, vUv.y * 4.0 + uTime * 2.8));
            float erode = smoothstep(0.28, 0.68, flow);
            float axial = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
            float fresnel = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 0.65);

            // 反光水汽云：受光侧提亮 #ffffff，背光侧偏冷灰蓝 #9fb0c4（非发光霓虹环）
            float sunLit = clamp(dot(normalize(vNormalW), uSunDir) * 0.5 + 0.5, 0.0, 1.0);
            vec3 col = mix(vec3(0.62, 0.69, 0.77), vec3(0.98, 0.99, 1.0), sunLit);

            float alpha = erode * axial * fresnel * uMix * 0.58;
            if (alpha < 0.006) discard;
            gl_FragColor = vec4(col, alpha);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'normal',
    ),
  );
  const vaporOuter = new THREE.Mesh(vaporGeoOuter, vaporMat);
  vaporOuter.renderOrder = 30;
  const vaporInner = new THREE.Mesh(vaporGeoInner, vaporMat);
  vaporInner.position.y = -1.6;
  vaporInner.scale.set(1.12, 1.08, 1.12);
  vaporInner.renderOrder = 31;
  vaporGroup.add(vaporOuter, vaporInner);

  // ==================== 4. Hover-Slam 甲板径向暖橙气浪盘（距甲板 < 90m 时映亮 X 靶心） ====================
  const blastDiscGeo = track(new THREE.PlaneGeometry(54, 54));
  blastDiscGeo.rotateX(-Math.PI / 2);
  const blastDiscMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uTime;
          uniform float uIntensity;
          varying vec2 vUv;
          void main() {
            if (uIntensity < 0.01) discard;
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0) discard;
            float angle = atan(p.y, p.x);
            float radialWave = 0.72 + 0.28 * sin(r * 16.0 - uTime * 22.0 + sin(angle * 7.0));
            float core = exp(-r * 3.8);
            float ring = smoothstep(0.98, 0.12, r) * radialWave;
            vec3 col = mix(vec3(1.0, 0.56, 0.20), vec3(1.0, 0.96, 0.86), core) * 1.45;
            float a = clamp((core * 0.75 + ring * 0.45) * uIntensity, 0.0, 0.88);
            gl_FragColor = vec4(col, a);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'additive',
    ),
  );
  const blastDiscMesh = new THREE.Mesh(blastDiscGeo, blastDiscMat);
  blastDiscMesh.renderOrder = 45;
  scene.add(blastDiscMesh);

  // ==================== 5. 柔边水冷白雾/甲板烟浪定长零 GC 粒子池（InstancedMesh 广告牌） ====================
  const CLOUD_MAX = 420;
  const cloudPosX = new Float64Array(CLOUD_MAX);
  const cloudPosY = new Float64Array(CLOUD_MAX);
  const cloudPosZ = new Float64Array(CLOUD_MAX);
  const cloudVelX = new Float32Array(CLOUD_MAX);
  const cloudVelY = new Float32Array(CLOUD_MAX);
  const cloudVelZ = new Float32Array(CLOUD_MAX);
  const cloudAge = new Float32Array(CLOUD_MAX);
  const cloudLife = new Float32Array(CLOUD_MAX);
  const cloudStartSize = new Float32Array(CLOUD_MAX);
  const cloudEndSize = new Float32Array(CLOUD_MAX);
  const cloudSpin = new Float32Array(CLOUD_MAX);
  const cloudAlphaMul = new Float32Array(CLOUD_MAX);
  let cloudCursor = 0;

  const cloudGeo = track(new THREE.PlaneGeometry(1, 1));
  const cloudMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        uniforms: {
          tCloud: { value: softCloudTex },
          uEnginePosLocal: { value: new THREE.Vector3(0, 0, 0) },
          uEngineGlow: { value: 0.0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec2 vUv;
          varying vec3 vInstanceColor;
          varying vec3 vLocalWorldPos;
          void main() {
            vUv = uv;
            // 遵循 C06：顶点端读取 instanceColor 并无条件传给片元 varying
            #ifdef USE_INSTANCING_COLOR
              vInstanceColor = instanceColor;
            #else
              vInstanceColor = vec3(1.0);
            #endif
            #ifdef USE_INSTANCING
              vec4 instCenter = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
              float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
              float sy = length(vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]));
              // 面向相机广告牌展开（保留旋转角度编码在 instanceMatrix[2][0]）
              float ang = instanceMatrix[2][0];
              float ca = cos(ang);
              float sa = sin(ang);
              vec2 rotP = vec2(position.x * ca - position.y * sa, position.x * sa + position.y * ca);
              vec4 mvCenter = modelViewMatrix * instCenter;
              mvCenter.xy += rotP * vec2(sx, sy);
              vLocalWorldPos = instCenter.xyz;
              gl_Position = projectionMatrix * mvCenter;
            #else
              vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
              vLocalWorldPos = position;
              gl_Position = projectionMatrix * mvPos;
            #endif
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform sampler2D tCloud;
          uniform vec3 uEnginePosLocal;
          uniform float uEngineGlow;
          varying vec2 vUv;
          varying vec3 vInstanceColor;
          varying vec3 vLocalWorldPos;
          void main() {
            vec4 tex = texture2D(tCloud, vUv);
            // vInstanceColor.x 存亮度，vInstanceColor.y 存透明度，vInstanceColor.z 存暖光敏感度
            float alpha = tex.a * vInstanceColor.y;
            if (alpha < 0.008) discard;

            vec3 baseCloud = tex.rgb * vec3(0.92, 0.94, 0.96) * vInstanceColor.x;
            // 动态暖橙引擎点光实时穿透照亮发射台白雾与甲板烟浪
            float d = length(vLocalWorldPos - uEnginePosLocal);
            float warm = uEngineGlow * vInstanceColor.z * pow(clamp(1.0 - d / 125.0, 0.0, 1.0), 1.85);
            vec3 lit = mix(baseCloud, vec3(1.0, 0.62, 0.26) * 1.42, clamp(warm, 0.0, 0.92));
            gl_FragColor = vec4(lit, clamp(alpha, 0.0, 0.86));
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'normal',
    ),
  );
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUD_MAX);
  // 遵循 C04：动态每帧更新的 InstancedMesh 必须禁用视锥剔除
  cloudInst.frustumCulled = false;
  cloudInst.renderOrder = 22;
  cloudInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CLOUD_MAX * 3), 3);
  scene.add(cloudInst);
  disposables.push(cloudInst);

  // ==================== 6. 冷氮气 RCS 脉冲粒子池（纯白非发光，仅吃太阳光） ====================
  const RCS_MAX = 140;
  const rcsPosX = new Float64Array(RCS_MAX);
  const rcsPosY = new Float64Array(RCS_MAX);
  const rcsPosZ = new Float64Array(RCS_MAX);
  const rcsVelX = new Float32Array(RCS_MAX);
  const rcsVelY = new Float32Array(RCS_MAX);
  const rcsVelZ = new Float32Array(RCS_MAX);
  const rcsAge = new Float32Array(RCS_MAX);
  const rcsLife = new Float32Array(RCS_MAX);
  let rcsCursor = 0;

  const rcsMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        uniforms: {
          tCloud: { value: softCloudTex },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec2 vUv;
          varying vec3 vInstanceColor;
          void main() {
            vUv = uv;
            #ifdef USE_INSTANCING_COLOR
              vInstanceColor = instanceColor;
            #else
              vInstanceColor = vec3(1.0);
            #endif
            #ifdef USE_INSTANCING
              vec4 instCenter = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
              float sz = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
              vec4 mvCenter = modelViewMatrix * instCenter;
              mvCenter.xy += position.xy * sz;
              gl_Position = projectionMatrix * mvCenter;
            #else
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            #endif
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform sampler2D tCloud;
          varying vec2 vUv;
          varying vec3 vInstanceColor;
          void main() {
            vec4 tex = texture2D(tCloud, vUv);
            float a = tex.a * vInstanceColor.y;
            if (a < 0.008) discard;
            // 冷氮气白雾：只呈干净柔和冷白，绝不发橙光或霓虹辉光
            gl_FragColor = vec4(vec3(0.92, 0.95, 0.98) * vInstanceColor.x, a);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'normal',
    ),
  );
  const rcsInst = new THREE.InstancedMesh(cloudGeo, rcsMat, RCS_MAX);
  rcsInst.frustumCulled = false;
  rcsInst.renderOrder = 80;
  rcsInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(RCS_MAX * 3), 3);
  scene.add(rcsInst);
  disposables.push(rcsInst);

  let rng = createRng(1377);
  const _mat = new THREE.Matrix4();
  const _col = new THREE.Color();
  const _qS1 = new THREE.Quaternion();
  const _vPos = new THREE.Vector3();
  const _vDir = new THREE.Vector3();
  const _engWorld = { x: 0, y: 0, z: 0 };

  function clearParticles() {
    cloudLife.fill(0);
    rcsLife.fill(0);
    cloudCursor = 0;
    rcsCursor = 0;
    _mat.makeScale(0, 0, 0);
    for (let i = 0; i < CLOUD_MAX; i++) cloudInst.setMatrixAt(i, _mat);
    for (let i = 0; i < RCS_MAX; i++) rcsInst.setMatrixAt(i, _mat);
    cloudInst.instanceMatrix.needsUpdate = true;
    rcsInst.instanceMatrix.needsUpdate = true;
  }

  function spawnCloud(wx, wy, wz, vx, vy, vz, life, startSz, endSz, alphaMul) {
    const i = cloudCursor;
    cloudCursor = (cloudCursor + 1) % CLOUD_MAX;
    cloudPosX[i] = wx;
    cloudPosY[i] = wy;
    cloudPosZ[i] = wz;
    cloudVelX[i] = vx;
    cloudVelY[i] = vy;
    cloudVelZ[i] = vz;
    cloudAge[i] = 0;
    cloudLife[i] = life;
    cloudStartSize[i] = startSz;
    cloudEndSize[i] = endSz;
    cloudSpin[i] = rng() * Math.PI * 2;
    cloudAlphaMul[i] = alphaMul;
  }

  function spawnRcs(wx, wy, wz, vx, vy, vz, life) {
    const i = rcsCursor;
    rcsCursor = (rcsCursor + 1) % RCS_MAX;
    rcsPosX[i] = wx;
    rcsPosY[i] = wy;
    rcsPosZ[i] = wz;
    rcsVelX[i] = vx;
    rcsVelY[i] = vy;
    rcsVelZ[i] = vz;
    rcsAge[i] = 0;
    rcsLife[i] = life;
  }

  let emitAccumCloud = 0;
  let emitAccumRcs = 0;

  function stepParticles(dt, snap) {
    // 1. 发射台水冷白雾与导流槽排烟（T-6s 启动，点火后双侧高速喷涌翻滚）
    if (snap.delugeMix > 0.01 && !snap.separated) {
      const rate = (34 + 62 * snap.s1Throttle) * snap.delugeMix;
      emitAccumCloud += dt * rate;
      while (emitAccumCloud >= 1) {
        emitAccumCloud -= 1;
        const side = rng() > 0.5 ? 1 : -1;
        const speed = 14 + rng() * (22 + 28 * snap.s1Throttle);
        spawnCloud(
          side * (4 + rng() * 9),
          2.2 + rng() * 3.8,
          (rng() - 0.5) * 9,
          side * speed,
          4.5 + rng() * (7 + 9 * snap.s1Throttle),
          (rng() - 0.5) * 14,
          2.6 + rng() * 2.4,
          7 + rng() * 5,
          26 + rng() * 16,
          0.42 + 0.24 * snap.s1Throttle,
        );
      }
    }

    // 2. ASDS 无人船 Hover-Slam 末端甲板白雾气浪（距船面 < 140m 且点火时）
    const aglAsds = snap.s1Pos.y - SITE_COORDS.asdsDeckY;
    if (snap.separated && !snap.landed && snap.s1Throttle > 0.05 && aglAsds < 140 && aglAsds > -2) {
      const prox = smoothstep(140, 12, aglAsds);
      emitAccumCloud += dt * (28 + 56 * prox);
      while (emitAccumCloud >= 1) {
        emitAccumCloud -= 1;
        const a = rng() * Math.PI * 2;
        const spd = 12 + rng() * 24;
        spawnCloud(
          snap.s1Pos.x + Math.cos(a) * (2 + rng() * 5),
          SITE_COORDS.asdsDeckY + 1.4 + rng() * 2.0,
          snap.s1Pos.z + Math.sin(a) * (2 + rng() * 5),
          Math.cos(a) * spd,
          2.8 + rng() * 5.2,
          Math.sin(a) * spd,
          1.4 + rng() * 1.4,
          4.5 + rng() * 3.5,
          17 + rng() * 10,
          0.46 * prox,
        );
      }
    }

    // 3. 一级氮气 RCS 短喷气脉冲（180° 翻转与调姿期间交替喷射）
    if (snap.rcsMask > 0) {
      emitAccumRcs += dt * 78;
      _qS1.set(snap.s1Quat[0], snap.s1Quat[1], snap.s1Quat[2], snap.s1Quat[3]);
      while (emitAccumRcs >= 1) {
        emitAccumRcs -= 1;
        for (let b = 0; b < 4; b++) {
          if ((snap.rcsMask & (1 << b)) === 0) continue;
          const anchor = vehicle.rcsAnchors[b];
          _vPos.copy(anchor.localPos).applyQuaternion(_qS1);
          _vDir.copy(anchor.localDir).applyQuaternion(_qS1);
          const spd = 16 + rng() * 14;
          spawnRcs(
            snap.s1Pos.x + _vPos.x,
            snap.s1Pos.y + _vPos.y,
            snap.s1Pos.z + _vPos.z,
            snap.s1Vel.x + _vDir.x * spd + (rng() - 0.5) * 2.4,
            snap.s1Vel.y + _vDir.y * spd + (rng() - 0.5) * 2.4,
            snap.s1Vel.z + _vDir.z * spd + (rng() - 0.5) * 2.4,
            0.32 + rng() * 0.22,
          );
        }
      }
    }

    // 积分更新全部存活粒子（基于 dt 指数阻力衰减，兼容 60Hz–240Hz）
    const dragCloud = Math.exp(-0.72 * dt);
    for (let i = 0; i < CLOUD_MAX; i++) {
      const life = cloudLife[i];
      if (life <= 0) continue;
      cloudAge[i] += dt;
      if (cloudAge[i] >= life) {
        cloudLife[i] = 0;
        continue;
      }
      cloudVelX[i] *= dragCloud;
      cloudVelZ[i] *= dragCloud;
      cloudVelY[i] = cloudVelY[i] * Math.exp(-0.45 * dt) + 1.8 * dt;
      cloudPosX[i] += cloudVelX[i] * dt;
      cloudPosY[i] += cloudVelY[i] * dt;
      cloudPosZ[i] += cloudVelZ[i] * dt;
      cloudSpin[i] += 0.25 * dt;
    }

    const rcsDrag = Math.exp(-(0.15 + 2.4 * snap.atmoDensityRatio) * dt);
    for (let i = 0; i < RCS_MAX; i++) {
      const life = rcsLife[i];
      if (life <= 0) continue;
      rcsAge[i] += dt;
      if (rcsAge[i] >= life) {
        rcsLife[i] = 0;
        continue;
      }
      rcsVelX[i] *= rcsDrag;
      rcsVelY[i] *= rcsDrag;
      rcsVelZ[i] *= rcsDrag;
      rcsPosX[i] += rcsVelX[i] * dt;
      rcsPosY[i] += rcsVelY[i] * dt;
      rcsPosZ[i] += rcsVelZ[i] * dt;
    }
  }

  /** 将最新粒子池与全部着色器同步到当前浮动渲染原点 */
  function syncVisuals(snap, origin64, timeSec, dt) {
    if (dt > 0) {
      stepParticles(dt, snap);
    }

    const altKm = snap.s1AltitudeKm;
    const throttle1 = clamp(snap.s1Throttle, 0, 1);
    const activeEngines = snap.s1ActiveEngines || 0;
    const engRatio = clamp(activeEngines / 9, 0.22, 1.0);

    // 1. 梅林主羽流与 9 分束炽白内芯
    merlinPlumeGroup.visible = throttle1 > 0.01 && activeEngines > 0;
    if (merlinPlumeGroup.visible) {
      const len = (24 + 26 * engRatio) * (0.55 + 0.45 * throttle1) * (1.0 + 0.45 * smoothstep(0, 32, altKm));
      const radScale = 0.48 + 0.65 * engRatio;
      mainPlumeMesh.scale.set(radScale, len, radScale);
      merlinPlumeMat.uniforms.uTime.value = timeSec;
      merlinPlumeMat.uniforms.uThrottle.value = throttle1;
      merlinPlumeMat.uniforms.uAltKm.value = altKm;
      merlinPlumeMat.uniforms.uEngineRatio.value = engRatio;

      nozzleCoreMat.uniforms.uTime.value = timeSec;
      nozzleCoreMat.uniforms.uThrottle.value = throttle1;
      const coreLen = (6.2 + 3.2 * throttle1) * (activeEngines === 1 ? 1.15 : 1.0);
      for (let i = 0; i < 9; i++) {
        // 9 台全开 | 3 台 Entry Burn (0, 1, 5) | 1 台 Hover-Slam (0)
        const on = activeEngines >= 9 || (activeEngines === 3 && (i === 0 || i === 1 || i === 5)) || (activeEngines === 1 && i === 0);
        if (on) {
          const [ox, oz] = vehicle.merlinOffsets[i];
          _mat.makeTranslation(ox, 0.05, oz);
          _mat.scale(_vPos.set(1.0, coreLen, 1.0));
        } else {
          _mat.makeScale(0, 0, 0);
        }
        nozzleCoreInst.setMatrixAt(i, _mat);
      }
      nozzleCoreInst.instanceMatrix.needsUpdate = true;
    }

    // 2. 二级 MVac 真空紫青羽流
    const throttle2 = clamp(snap.s2Throttle, 0, 1);
    mvacPlumeMesh.visible = throttle2 > 0.01;
    if (mvacPlumeMesh.visible) {
      mvacPlumeMat.uniforms.uTime.value = timeSec;
      mvacPlumeMat.uniforms.uThrottle.value = throttle2;
      const vacScale = 28 + 18 * throttle2;
      mvacPlumeMesh.scale.set(1.0 + 0.35 * throttle2, vacScale, 1.0 + 0.35 * throttle2);
    }

    // 3. Max-Q 凝结云锥
    const vMix = clamp(snap.vaporConeMix, 0, 1);
    vaporGroup.visible = vMix > 0.008;
    if (vaporGroup.visible) {
      vaporMat.uniforms.uTime.value = timeSec;
      vaporMat.uniforms.uMix.value = vMix;
    }

    // 4. ASDS 甲板暖橙气浪盘
    const aglAsds = snap.s1Pos.y - SITE_COORDS.asdsDeckY;
    const blastMix = snap.separated && !snap.landed && throttle1 > 0.05 ? smoothstep(95, 6, aglAsds) * throttle1 : 0;
    blastDiscMesh.visible = blastMix > 0.01;
    if (blastDiscMesh.visible) {
      blastDiscMesh.position.set(
        snap.s1Pos.x - origin64.x,
        SITE_COORDS.asdsDeckY + 0.12 - origin64.y,
        snap.s1Pos.z - origin64.z,
      );
      blastDiscMat.uniforms.uTime.value = timeSec;
      blastDiscMat.uniforms.uIntensity.value = blastMix;
    }

    // 5. 柔边水冷白雾与甲板烟浪广告牌更新
    vehicle.getEngineWorldPos(snap, _engWorld);
    cloudMat.uniforms.uEnginePosLocal.value.set(
      _engWorld.x - origin64.x,
      _engWorld.y - origin64.y,
      _engWorld.z - origin64.z,
    );
    cloudMat.uniforms.uEngineGlow.value = throttle1 > 0.01 ? 0.55 + 0.65 * throttle1 : 0.0;

    for (let i = 0; i < CLOUD_MAX; i++) {
      const life = cloudLife[i];
      if (life <= 0) {
        _mat.makeScale(0, 0, 0);
        cloudInst.setMatrixAt(i, _mat);
        continue;
      }
      const p = clamp(cloudAge[i] / life, 0, 1);
      const sz = cloudStartSize[i] + (cloudEndSize[i] - cloudStartSize[i]) * Math.pow(p, 0.72);
      const alpha = smoothstep(0, 0.14, p) * (1 - smoothstep(0.45, 1.0, p)) * cloudAlphaMul[i];
      const lx = cloudPosX[i] - origin64.x;
      const ly = cloudPosY[i] - origin64.y;
      const lz = cloudPosZ[i] - origin64.z;
      _mat.identity();
      _mat.elements[0] = sz;
      _mat.elements[5] = sz;
      _mat.elements[8] = cloudSpin[i];
      _mat.elements[12] = lx;
      _mat.elements[13] = ly;
      _mat.elements[14] = lz;
      cloudInst.setMatrixAt(i, _mat);
      _col.setRGB(0.95 - 0.12 * p, alpha, 1.0 - 0.35 * p);
      cloudInst.setColorAt(i, _col);
    }
    cloudInst.instanceMatrix.needsUpdate = true;
    cloudInst.instanceColor.needsUpdate = true;

    // 6. 冷氮气 RCS 脉冲更新
    for (let i = 0; i < RCS_MAX; i++) {
      const life = rcsLife[i];
      if (life <= 0) {
        _mat.makeScale(0, 0, 0);
        rcsInst.setMatrixAt(i, _mat);
        continue;
      }
      const p = clamp(rcsAge[i] / life, 0, 1);
      const sz = 1.0 + 3.8 * p;
      const alpha = smoothstep(0, 0.12, p) * (1 - p) * 0.68;
      _mat.identity();
      _mat.elements[0] = sz;
      _mat.elements[5] = sz;
      _mat.elements[12] = rcsPosX[i] - origin64.x;
      _mat.elements[13] = rcsPosY[i] - origin64.y;
      _mat.elements[14] = rcsPosZ[i] - origin64.z;
      rcsInst.setMatrixAt(i, _mat);
      _col.setRGB(1.0, alpha, 1.0);
      rcsInst.setColorAt(i, _col);
    }
    rcsInst.instanceMatrix.needsUpdate = true;
    rcsInst.instanceColor.needsUpdate = true;
  }

  /** 时间轴任意跳段时瞬时清零残影并在原地预铺 18 个微步的稳态水雾/RCS */
  function rebuildForSnapshot(snap, origin64, timeSec) {
    clearParticles();
    rng = createRng(Math.floor((snap.missionTime + 100) * 1000) ^ 0x51a3);
    emitAccumCloud = 0;
    emitAccumRcs = 0;
    for (let k = 0; k < 22; k++) {
      stepParticles(0.05, snap);
    }
    syncVisuals(snap, origin64, timeSec, 0);
  }

  function dispose() {
    for (const item of disposables) {
      if (item && typeof item.dispose === 'function') {
        item.dispose();
      }
    }
  }

  return {
    warmupNodes: [merlinPlumeGroup, mvacPlumeMesh, vaporGroup, blastDiscMesh, cloudInst, rcsInst],
    clearParticles,
    rebuildForSnapshot,
    syncVisuals,
    dispose,
  };
}
