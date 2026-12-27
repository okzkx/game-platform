/**
 * L2 航天多阶段尾焰（4 层+清晰马赫环）、MVac 宽张角真空羽流、整流罩肩部软边 Max-Q 云锥、水冷软雾与冷氮气 RCS 特效池
 * 职责边界：严格执行 logdepthbuf 注入、Alpha 保护混合、C04（frustumCulled=false + dispose）与 C06（无条件 vInstanceColor）；
 * 修复 Max-Q 云锥硬三角穿帮（移至整流罩肩部 + 强菲涅耳与 FBM 破碎边缘）、增强暖橙照雾层次并补齐着陆后冷却白汽收尾。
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
  createRng,
  evalAsdsPose,
  smoothstep,
} from './f9Constants.js';
import { configureAlphaSafeBlending } from './stageRenderer.js';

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
        0.52 * vnoise(x * 0.036 + 11, y * 0.036 + 7) +
        0.31 * vnoise(x * 0.078 + 23, y * 0.078 + 19) +
        0.17 * vnoise(x * 0.15 + 41, y * 0.15 + 37);
      // 柔和破碎卷云边缘，避免统一圆形积云硬轮廓
      const alpha = clamp(Math.pow(radial, 1.85) * (0.35 + 1.05 * fbm), 0, 1);
      // 顶部偏亮白、下部带自然体积阴影灰度
      const gradShade = 0.78 + 0.22 * (1 - y / S);
      const lum = Math.round((196 + 44 * fbm) * gradShade);
      const idx = (y * S + x) * 4;
      data[idx] = lum;
      data[idx + 1] = Math.min(255, lum + 3);
      data[idx + 2] = Math.min(255, lum + 8);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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

  // ==================== 1. 梅林 1D 线性 HDR 写实 RP-1 煤油橙金尾焰（严格线性橙金色值 + 近喷口亮结/橙暗腰马赫环 + 着陆触板外撇火舌） ====================
  const merlinPlumeGroup = new THREE.Group();
  merlinPlumeGroup.name = 'Merlin_Plume_4Layer';
  vehicle.stage1Group.add(merlinPlumeGroup);

  const sharedPlumeGeo = track(createPlumeShellGeometry(1.08, 1.95, 36, 28));
  const merlinPlumeMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.FrontSide,
        uniforms: {
          uTime: { value: 0 },
          uThrottle: { value: 0 },
          uAltKm: { value: 0 },
          uEngineRatio: { value: 1.0 },
          uGroundHit: { value: 0.0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          uniform float uTime;
          uniform float uAltKm;
          uniform float uGroundHit;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            float s = clamp(-position.y, 0.0, 1.0);
            vec3 p = position;
            // 低空先微膨后尖收成自然火锥，着陆触板时底部紧贴甲板自然外撇形成炽金火脚
            float vacExpand = smoothstep(10.0, 58.0, uAltKm);
            float atmoShape = (1.0 + 0.36 * sin(s * 3.14159) * (1.0 - 0.35 * s)) * mix(1.0, 0.24, pow(s, 1.38));
            float machPinch = 1.0 - 0.09 * (1.0 - pow(0.5 + 0.5 * cos(6.28318 * s * 9.5), 2.0)) * (1.0 - smoothstep(0.0, 0.45, s)) * (1.0 - smoothstep(8.0, 18.0, uAltKm));
            float vacShape = 1.0 + pow(s, 0.72) * 4.8;
            float landingCol = mix(1.0, 1.15, s) + pow(smoothstep(0.76, 1.0, s), 1.4) * 2.8;
            float baseShape = mix(atmoShape * machPinch, landingCol, uGroundHit);
            float taper = mix(baseShape, vacShape, vacExpand);
            float turb = 1.0 + 0.055 * sin(s * 24.0 - uTime * 42.0) * s;
            p.x *= taper * turb;
            p.z *= taper * turb;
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
          uniform float uGroundHit;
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
            float fresnel = clamp(dot(normalize(vNormalV), V), 0.0, 1.0);
            float centerCore = pow(fresnel, 1.65);
            float edgeSoft = pow(fresnel, 1.22);

            float n1 = vnoise(vec2(vUv.x * 8.0, s * 10.0 - uTime * 16.0));
            float n2 = vnoise(vec2(vUv.x * 16.0 + 3.1, s * 20.0 - uTime * 28.0));
            float turb = 0.62 * n1 + 0.38 * n2;
            float flicker = 0.94 + 0.06 * sin(uTime * 138.0 + s * 14.0);

            // 1. 严格线性空间 RP-1 煤油橙金真色（sRGB #ff8a1f -> linear (1.0,0.23,0.012)；#ff4d00 -> linear (1.0,0.07,0.002)）
            float atmoStay = 1.0 - smoothstep(24.0, 58.0, uAltKm);
            vec3 deepOrange = vec3(1.0, 0.075, 0.003);
            vec3 keroseneOrange = vec3(1.0, 0.24, 0.014);
            vec3 goldenCore = vec3(1.0, 0.56, 0.09);
            vec3 diamondWhiteGold = vec3(1.0, 0.86, 0.52);

            // 近中段鲜亮煤油橙金 -> 远端高空自然渐变带丝丝暗橙烟焰
            vec3 outerCol = mix(keroseneOrange, deepOrange, smoothstep(0.18, 0.88, s));
            vec3 flameCol = mix(outerCol, goldenCore, centerCore * 0.72);

            // 2. 近喷口高反差马赫激波结（亮结 #fff4d6 与鲜明橙色暗腰 #ff8a1f 清晰交替，限近喷口 0.02..0.46）
            float machVis = (1.0 - smoothstep(7.5, 19.0, uAltKm)) * (1.0 - uGroundHit * 0.25);
            float phaseJitter = 0.02 * sin(uTime * 172.0);
            float freq = mix(9.5, 7.6, smoothstep(0.0, 12.0, uAltKm));
            float machWave = pow(0.5 + 0.5 * cos(6.28318 * (s * freq + phaseJitter)), 3.2);
            float nearNozzleZone = smoothstep(0.015, 0.055, s) * (1.0 - smoothstep(0.28, 0.48, s));
            float machMask = machWave * nearNozzleZone * centerCore * machVis;

            // 暗腰压至纯正鲜橙 (0.48x 能量)，亮结提至白金炽芯 (2.2x 能量)，经 ACES 后对比鲜明绝不泛乳白
            float waistMod = mix(1.0, 0.48 + 0.52 * machWave, nearNozzleZone * machVis);
            vec3 hotDiamond = diamondWhiteGold * (1.65 * machMask);
            vec3 throatExit = goldenCore * (0.75 * exp(-s * 14.0) * centerCore);
            // 着陆触板底部增亮成贴地炽橙火舌
            vec3 groundSplashBoost = keroseneOrange * (0.95 * uGroundHit * smoothstep(0.60, 0.98, s) * (0.7 + 0.5 * turb));
            vec3 atmoFlame = (flameCol * (1.35 + 0.38 * turb) * waistMod + hotDiamond + throatExit + groundSplashBoost) * (0.28 + 0.72 * atmoStay);

            // 3. 高空真空膨胀淡紫青蓝羽流
            float vacVis = smoothstep(14.0, 52.0, uAltKm);
            vec3 vacCol = mix(vec3(1.0, 0.62, 0.28), vec3(0.26, 0.56, 1.0), smoothstep(0.08, 0.46, s));
            vacCol = mix(vacCol, vec3(0.42, 0.22, 1.0), smoothstep(0.42, 0.92, s));
            vec3 vacFlame = vacCol * (0.85 * vacVis * edgeSoft);

            vec3 totalRgb = (atmoFlame + vacFlame) * uThrottle * flicker;
            // 非触板态尾尖平滑渐隐；着陆触板态沿轴保底不低于 0.72 直触甲板中心，杜绝半空淡出断开
            float bodyFade = smoothstep(0.0, 0.03, s) * mix(pow(max(0.0, 1.0 - s), 0.78), 1.0, uGroundHit);
            float tailFade = mix(1.0 - smoothstep(0.80, 1.0, s), 1.0, uGroundHit);
            float minLandAlpha = uGroundHit * smoothstep(0.0, 0.05, s) * (0.68 + 0.28 * edgeSoft);
            float alpha = clamp(max(bodyFade * edgeSoft * (0.88 + 0.12 * turb) + machMask * 0.20, minLandAlpha) * uThrottle, 0.0, 0.96) * tailFade;
            if (alpha < 0.008) discard;

            gl_FragColor = vec4(totalRgb, alpha);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'normal',
    ),
  );
  const mainPlumeMesh = new THREE.Mesh(sharedPlumeGeo, merlinPlumeMat);
  mainPlumeMesh.renderOrder = 55;
  merlinPlumeGroup.add(mainPlumeMesh);

  // 独立 9 喷口近场暖橙煤油内芯（严格线性色值，凸显 9 机喷口且不洗白马赫环）
  const nozzleCoreGeo = track(createPlumeShellGeometry(0.32, 0.44, 14, 4));
  const nozzleCoreMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.FrontSide,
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
            float fresnel = pow(clamp(dot(normalize(vNormalV), normalize(vViewPos)), 0.0, 1.0), 1.1);
            vec3 col = mix(vec3(1.0, 0.72, 0.24), vec3(1.0, 0.22, 0.012), s) * 1.15;
            float a = pow(max(0.0, 1.0 - s), 1.75) * fresnel * uThrottle * 0.68;
            gl_FragColor = vec4(col, a);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'normal',
    ),
  );
  const nozzleCoreInst = new THREE.InstancedMesh(nozzleCoreGeo, nozzleCoreMat, 9);
  nozzleCoreInst.frustumCulled = false;
  nozzleCoreInst.renderOrder = 70;
  merlinPlumeGroup.add(nozzleCoreInst);
  disposables.push(nozzleCoreInst);

  // ==================== 2. 二级 MVac 近真空大张角淡橙->青蓝->淡紫羽流（无马赫环，无灰烟，挂 Layer 0+2） ====================
  const mvacPlumeGeo = track(createPlumeShellGeometry(1.48, 16.5, 44, 18));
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
            float flare = 1.0 + pow(s, 0.6) * 1.65;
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
            float fresnel = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.75);
            // 喷口淡橙金核心 -> 透亮青蓝 -> 柔和淡紫外扩钟形，零马赫环、零灰烟脏感
            vec3 c0 = vec3(1.0, 0.86, 0.68) * 2.4;
            vec3 c1 = vec3(0.52, 0.78, 1.0) * 1.25;
            vec3 c2 = vec3(0.66, 0.52, 1.0) * 1.1;
            vec3 col = mix(c0, c1, smoothstep(0.0, 0.24, s));
            col = mix(col, c2, smoothstep(0.24, 0.85, s));
            float shimmer = 0.94 + 0.06 * sin(s * 8.0 - uTime * 14.0 + vUv.x * 6.283);
            float env = smoothstep(0.0, 0.06, s) * pow(max(0.0, 1.0 - s), 1.55) * fresnel;
            float alpha = clamp(env * 0.28 * uThrottle, 0.0, 0.3);
            if (alpha < 0.002) discard;
            gl_FragColor = vec4(col * shimmer, alpha);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'additive',
    ),
  );
  const mvacPlumeMesh = new THREE.Mesh(mvacPlumeGeo, mvacPlumeMat);
  mvacPlumeMesh.position.y = -ROCKET_DIMS.mvacNozzleLength;
  mvacPlumeMesh.scale.set(1, 36, 1);
  mvacPlumeMesh.renderOrder = 40;
  mvacPlumeMesh.layers.enable(2);
  vehicle.stage2Group.add(mvacPlumeMesh);

  // ==================== 3. Max-Q 整流罩肩部轴对称弧面软雾环（Lathe 曲面 + 强菲涅耳与 FBM 曳尾，彻底杜绝三角翼剪影） ====================
  const vaporGroup = new THREE.Group();
  vaporGroup.position.y = ROCKET_DIMS.s2Length + 1.1;
  vehicle.stage2Group.add(vaporGroup);

  function createVaporBellGeometry(maxRad, len) {
    const pts = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps; // 0 = 尾部拉长消散端，1 = 紧贴整流罩肩部前缘
      const y = -len * (1.0 - t);
      const flare = Math.sin(Math.pow(t, 0.78) * Math.PI);
      const r = ROCKET_DIMS.fairingRadius * 0.98 + (maxRad - ROCKET_DIMS.fairingRadius) * flare * (0.45 + 0.55 * (1.0 - t));
      pts.push(new THREE.Vector2(r, y));
    }
    return new THREE.LatheGeometry(pts, 56);
  }

  const vaporGeoOuter = track(createVaporBellGeometry(6.2, 13.5));
  const vaporGeoInner = track(createVaporBellGeometry(4.6, 9.2));
  const vaporMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uMix: { value: 0 },
          uSunDir: { value: new THREE.Vector3(-0.68, 0.51, 0.42).normalize() },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          uniform float uTime;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            vec3 p = position;
            float trail = 1.0 - uv.y;
            float wave = (sin(uv.x * 25.12 + uTime * 7.5) * 0.24 + cos(uv.x * 12.56 - uTime * 5.0) * 0.22) * trail;
            p.x += normal.x * wave;
            p.z += normal.z * wave;
            vNormalW = normalize(mat3(modelMatrix) * normal);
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
            return 0.52 * noise2(p) + 0.30 * noise2(p * 2.2 + 5.2) + 0.18 * noise2(p * 4.5 + 11.7);
          }

          void main() {
            if (uMix < 0.005) discard;
            // 极柔侧面边缘菲涅耳（幂次 2.6 完全隐去外侧轮廓硬线），肩部前缘较亮、后缘曳尾拉丝消散
            float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
            float rimSoft = pow(clamp(ndv, 0.0, 1.0), 2.6);
            float shoulderRing = smoothstep(0.99, 0.78, vUv.y) * smoothstep(0.10, 0.76, vUv.y);
            float n = fbm(vec2(vUv.x * 11.0, vUv.y * 4.5 - uTime * 3.8));
            float wisps = smoothstep(0.28, 0.76, n + shoulderRing * 0.18);

            float sunLit = clamp(dot(normalize(vNormalW), uSunDir) * 0.45 + 0.55, 0.0, 1.0);
            vec3 col = mix(vec3(0.76, 0.85, 0.94), vec3(0.98, 0.99, 1.0), sunLit);

            float alpha = rimSoft * shoulderRing * wisps * uMix * 0.48;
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
  vaporOuter.position.y = 1.6;
  vaporOuter.renderOrder = 30;
  const vaporInner = new THREE.Mesh(vaporGeoInner, vaporMat);
  vaporInner.position.y = 1.2;
  vaporInner.renderOrder = 31;
  vaporGroup.add(vaporOuter, vaporInner);

  // ==================== 4. Hover-Slam 甲板触点 3D 径向 6 束外撇橙金火舌层（贴板盘 + 微微上卷立体火裙，加色叠合无缝承接垂向尾焰） ====================
  const blastDiscGroup = new THREE.Group();
  blastDiscGroup.name = 'ASDS_Deck_Flame_Splash';
  scene.add(blastDiscGroup);

  const blastDiscGeo = track(new THREE.PlaneGeometry(34, 34));
  blastDiscGeo.rotateX(-Math.PI / 2);
  // 低矮 3D 外撇火舌裙（让 20° 俯角镜头也能看清触板后向四周翻卷上扬的立体橙金火舌）
  const splashPts = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = 1.6 + 12.2 * t;
    const y = 0.25 + 2.4 * Math.pow(t, 1.35) * (1.0 - 0.35 * t);
    splashPts.push(new THREE.Vector2(r, y));
  }
  const blastSkirtGeo = track(new THREE.LatheGeometry(splashPts, 48));

  const blastDiscMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec3 vLocalPos;
          void main() {
            vLocalPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            ${LOGDEPTH_VERT_MAIN}
          }
        `,
        fragmentShader: `
          ${LOGDEPTH_FRAG_PARS}
          uniform float uTime;
          uniform float uIntensity;
          varying vec3 vLocalPos;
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
          void main() {
            if (uIntensity < 0.01) discard;
            vec2 p = vLocalPos.xz / 15.0;
            float r = length(p);
            if (r > 1.0) discard;
            float angle = atan(p.y, p.x);
            float n1 = noise2(vec2(angle * 2.8, r * 5.2 - uTime * 12.0));
            float n2 = noise2(vec2(angle * 5.5 + 3.1, r * 9.0 - uTime * 18.0));
            // 6 条清晰拉长的径向贴地橙金火舌（严格遵守 GLSL smoothstep(low < high) 规范防 ANGLE 未定义行为）
            float jets6 = pow(0.5 + 0.5 * cos(angle * 6.0 + n1 * 1.4), 1.9);
            float jets5 = pow(0.5 + 0.5 * cos(angle * 5.0 - 0.9 + n2 * 1.2), 2.2);
            float radialStreak = clamp(jets6 * 0.78 + jets5 * 0.45, 0.0, 1.0);
            float jetReach = mix(0.32, 0.98, radialStreak);
            float tongueEnv = (1.0 - smoothstep(0.08, jetReach, r)) * (0.35 + 0.78 * radialStreak) * (0.76 + 0.24 * n2);

            // 中心触点炽白金冲击核 -> 6 束鲜明外撇琥珀橙金火舌 -> 放射状柔和暖光漫反射
            float impactCore = exp(-r * 4.8);
            vec3 coreWhiteGold = vec3(1.0, 0.88, 0.48) * 2.2;
            vec3 amberTongues = mix(vec3(1.0, 0.24, 0.012), vec3(1.0, 0.62, 0.12), 1.0 - smoothstep(0.12, 0.75, r)) * 1.85;
            vec3 softRefl = vec3(0.95, 0.36, 0.035) * (0.32 * exp(-r * r * 2.4) * (0.45 + 0.55 * radialStreak));
            vec3 col = coreWhiteGold * impactCore + amberTongues * tongueEnv + softRefl;
            float a = clamp((impactCore * 0.94 + tongueEnv * 0.82) * uIntensity, 0.0, 0.94);
            if (a < 0.01) discard;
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
  const blastSkirtMesh = new THREE.Mesh(blastSkirtGeo, blastDiscMat);
  blastSkirtMesh.renderOrder = 46;
  blastDiscGroup.add(blastDiscMesh, blastSkirtMesh);

  // ==================== 5. 水冷白雾、Max-Q 伴随雾丝、甲板气浪与着陆冷却白汽池 ====================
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
  const cloudWarmSens = new Float32Array(CLOUD_MAX);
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
            #ifdef USE_INSTANCING_COLOR
              vInstanceColor = instanceColor;
            #else
              vInstanceColor = vec3(1.0);
            #endif
            #ifdef USE_INSTANCING
              vec4 instCenter = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
              float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
              float sy = length(vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]));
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
            float alpha = tex.a * vInstanceColor.y;
            if (alpha < 0.008) discard;

            // 外侧冷白洁净水汽雾团 + 近焰芯 34m 内强烈暖橙火光照亮（杜绝整片泥黄浑浊感）
            vec3 coolSteam = mix(vec3(0.76, 0.82, 0.89), vec3(0.95, 0.97, 1.0), tex.r) * vInstanceColor.x;
            float d = length(vLocalWorldPos - uEnginePosLocal);
            float warm = uEngineGlow * vInstanceColor.z * pow(clamp(1.0 - d / 34.0, 0.0, 1.0), 2.1);
            vec3 lit = mix(coolSteam, vec3(1.0, 0.54, 0.16) * 1.42, clamp(warm, 0.0, 0.90));
            gl_FragColor = vec4(lit, clamp(alpha * 1.25, 0.0, 0.82));
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'normal',
    ),
  );
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUD_MAX);
  cloudInst.frustumCulled = false;
  cloudInst.renderOrder = 22;
  cloudInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CLOUD_MAX * 3), 3);
  scene.add(cloudInst);
  disposables.push(cloudInst);

  // ==================== 6. 冷氮气 RCS 箭体喷口定向锥形脉冲（4 组绑定喷口的修长侧喷白雾锥，杜绝游离圆斑） ====================
  const rcsConeGeo = track(new THREE.CylinderGeometry(0.08, 0.82, 8.8, 18, 6, true));
  rcsConeGeo.translate(0, 4.4, 0);
  const rcsConeMat = track(
    configureAlphaSafeBlending(
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: `
          ${LOGDEPTH_VERT_PARS}
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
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
          varying vec2 vUv;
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
          void main() {
            float s = clamp(vUv.y, 0.0, 1.0);
            float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
            float softEdge = pow(clamp(ndv, 0.0, 1.0), 1.45);
            float n = noise2(vec2(vUv.x * 8.0, s * 6.0 - uTime * 22.0));
            // 喷口紧密炽亮冷白 -> 沿轴极速拉伸扩散消散的定向氮气锥
            float axial = smoothstep(0.0, 0.08, s) * pow(max(0.0, 1.0 - s), 1.55);
            float a = axial * softEdge * (0.62 + 0.38 * n) * 0.76;
            if (a < 0.008) discard;
            vec3 col = mix(vec3(0.96, 0.98, 1.0), vec3(0.76, 0.86, 0.96), s);
            gl_FragColor = vec4(col, a);
            ${LOGDEPTH_FRAG_MAIN}
          }
        `,
      }),
      'normal',
    ),
  );
  const rcsJetGroup = new THREE.Group();
  rcsJetGroup.name = 'RCS_ColdGas_Cones';
  vehicle.stage1Group.add(rcsJetGroup);
  const rcsJetMeshes = [];
  const _upY = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < vehicle.rcsAnchors.length; i++) {
    const anchor = vehicle.rcsAnchors[i];
    const cone = new THREE.Mesh(rcsConeGeo, rcsConeMat);
    cone.position.copy(anchor.localPos);
    cone.quaternion.setFromUnitVectors(_upY, anchor.localDir);
    cone.renderOrder = 82;
    cone.visible = false;
    rcsJetGroup.add(cone);
    rcsJetMeshes.push(cone);
  }

  let rng = createRng(1377);
  const _mat = new THREE.Matrix4();
  const _col = new THREE.Color();
  const _vPos = new THREE.Vector3();
  const _engWorld = { x: 0, y: 0, z: 0 };
  const _asdsPose = { heave: 0, rotX: 0, rotZ: 0 };

  function clearParticles() {
    cloudLife.fill(0);
    cloudCursor = 0;
    _mat.makeScale(0, 0, 0);
    for (let i = 0; i < CLOUD_MAX; i++) cloudInst.setMatrixAt(i, _mat);
    cloudInst.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < rcsJetMeshes.length; i++) rcsJetMeshes[i].visible = false;
  }

  function spawnCloud(wx, wy, wz, vx, vy, vz, life, startSz, endSz, alphaMul, warmSens = 1.0) {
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
    cloudWarmSens[i] = warmSens;
  }

  let emitAccumCloud = 0;

  function stepParticles(dt, snap) {
    // 1. 发射台水冷蒸汽与导流槽火焰排烟（低贴地层浓暖、外扩衰减）
    if (snap.delugeMix > 0.01 && !snap.separated) {
      const rate = (32 + 58 * snap.s1Throttle) * snap.delugeMix;
      emitAccumCloud += dt * rate;
      while (emitAccumCloud >= 1) {
        emitAccumCloud -= 1;
        const side = rng() > 0.5 ? 1 : -1;
        const speed = 18 + rng() * (22 + 28 * snap.s1Throttle);
        spawnCloud(
          side * (5 + rng() * 10),
          1.8 + rng() * 2.8,
          (rng() - 0.5) * 10,
          side * speed,
          2.2 + rng() * (4.5 + 5.5 * snap.s1Throttle),
          (rng() - 0.5) * 16,
          2.4 + rng() * 2.2,
          6 + rng() * 5,
          22 + rng() * 14,
          0.34 + 0.2 * snap.s1Throttle,
          1.0,
        );
      }
    }

    // 2. ASDS Hover-Slam 末端甲板冲击蒸汽（距甲板 < 140m 且点火时向四周翻卷喷溅）
    const aglAsds = snap.s1Pos.y - SITE_COORDS.asdsDeckY;
    if (snap.separated && !snap.landed && snap.s1Throttle > 0.05 && aglAsds < 140 && aglAsds > -2) {
      const prox = smoothstep(140, 10, aglAsds);
      emitAccumCloud += dt * (36 + 68 * prox);
      while (emitAccumCloud >= 1) {
        emitAccumCloud -= 1;
        const a = rng() * Math.PI * 2;
        const spd = 16 + rng() * 28;
        spawnCloud(
          snap.s1Pos.x + Math.cos(a) * (2 + rng() * 6),
          SITE_COORDS.asdsDeckY + 1.0 + rng() * 1.6,
          snap.s1Pos.z + Math.sin(a) * (2 + rng() * 6),
          Math.cos(a) * spd,
          1.8 + rng() * 4.2,
          Math.sin(a) * spd,
          1.3 + rng() * 1.2,
          4.0 + rng() * 3.2,
          16 + rng() * 9,
          0.42 * prox,
          1.0,
        );
      }
    }

    // 4. 着陆熄火后 2.5s 柔和冷却白汽收尾（情绪回落留韵）
    if (snap.landed && snap.missionTime < 74.0) {
      emitAccumCloud += dt * 16;
      while (emitAccumCloud >= 1) {
        emitAccumCloud -= 1;
        const a = rng() * Math.PI * 2;
        spawnCloud(
          snap.s1Pos.x + Math.cos(a) * (1.5 + rng() * 3.2),
          SITE_COORDS.asdsDeckY + 1.2 + rng() * 1.4,
          snap.s1Pos.z + Math.sin(a) * (1.5 + rng() * 3.2),
          Math.cos(a) * (3 + rng() * 5),
          2.2 + rng() * 2.8,
          Math.sin(a) * (3 + rng() * 5),
          1.8 + rng() * 1.4,
          3.2 + rng() * 2.2,
          11 + rng() * 6,
          0.24,
          0.0,
        );
      }
    }

    const dragCloud = Math.exp(-0.78 * dt);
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
      cloudVelY[i] = cloudVelY[i] * Math.exp(-0.48 * dt) + 1.4 * dt;
      cloudPosX[i] += cloudVelX[i] * dt;
      cloudPosY[i] += cloudVelY[i] * dt;
      cloudPosZ[i] += cloudVelZ[i] * dt;
      cloudSpin[i] += 0.24 * dt;
    }
  }

  function syncVisuals(snap, origin64, timeSec, dt) {
    if (dt > 0) {
      stepParticles(dt, snap);
    }

    const altKm = snap.s1AltitudeKm;
    const throttle1 = clamp(snap.s1Throttle, 0, 1);
    const activeEngines = snap.s1ActiveEngines || 0;
    const engRatio = clamp(activeEngines / 9, 0.28, 1.0);

    // 1. 梅林连续煤油主尾焰（着陆末段实时按喷口至 ASDS 含波浪垂荡甲板实距拉伸，满不透明度直触甲板中心）
    evalAsdsPose(timeSec, _asdsPose);
    const liveDeckY = SITE_COORDS.asdsDeckY + _asdsPose.heave;
    const aglAsds = snap.s1Pos.y - liveDeckY;
    const isLandingImpact = snap.separated && !snap.landed && activeEngines === 1 && aglAsds < 48 && aglAsds > -1;
    merlinPlumeGroup.visible = throttle1 > 0.01 && activeEngines > 0;
    if (merlinPlumeGroup.visible) {
      const baseLen = activeEngines === 1 ? 24.0 : 28.0 + 26.0 * engRatio;
      let len = baseLen * (0.66 + 0.34 * throttle1) * (1.0 + 0.52 * smoothstep(0, 32, altKm));
      let radScale = activeEngines === 1 ? 0.68 : 0.68 + 0.58 * engRatio;
      let groundHit = 0.0;
      if (isLandingImpact) {
        // 精确等于喷口到动态甲板面的实时高度（+0.4m 埋入防悬空缝隙），26m 以下即满 1.0 触板模式
        len = clamp(aglAsds + 0.4, 2.0, 44.0);
        radScale = 0.76;
        groundHit = smoothstep(46.0, 26.0, aglAsds);
      }
      mainPlumeMesh.scale.set(radScale, len, radScale);
      merlinPlumeMat.uniforms.uTime.value = timeSec;
      merlinPlumeMat.uniforms.uThrottle.value = throttle1;
      merlinPlumeMat.uniforms.uAltKm.value = altKm;
      merlinPlumeMat.uniforms.uEngineRatio.value = engRatio;
      merlinPlumeMat.uniforms.uGroundHit.value = groundHit;

      nozzleCoreMat.uniforms.uTime.value = timeSec;
      nozzleCoreMat.uniforms.uThrottle.value = throttle1;
      const coreLen = (2.1 + 1.1 * throttle1) * (activeEngines === 1 ? 0.85 : 1.0);
      for (let i = 0; i < 9; i++) {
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

    // 2. 二级 MVac 真空大羽流
    const throttle2 = clamp(snap.s2Throttle, 0, 1);
    mvacPlumeMesh.visible = throttle2 > 0.01;
    if (mvacPlumeMesh.visible) {
      mvacPlumeMat.uniforms.uTime.value = timeSec;
      mvacPlumeMat.uniforms.uThrottle.value = throttle2;
      const vacScale = 30 + 18 * throttle2;
      mvacPlumeMesh.scale.set(1.0 + 0.35 * throttle2, vacScale, 1.0 + 0.35 * throttle2);
    }

    // 3. Max-Q 整流罩肩部软边凝结云锥
    const vMix = clamp(snap.vaporConeMix, 0, 1);
    vaporGroup.visible = vMix > 0.008 && !snap.separated;
    if (vaporGroup.visible) {
      vaporMat.uniforms.uTime.value = timeSec;
      vaporMat.uniforms.uMix.value = vMix;
    }

    // 4. ASDS 甲板触点 3D 径向 6 束外撇橙金火舌（与甲板波浪纵横摇完全共面，杜绝半侧穿入甲板被深度裁切）
    const blastMix = snap.separated && !snap.landed && throttle1 > 0.05 ? smoothstep(55, 10, aglAsds) * throttle1 : 0;
    blastDiscGroup.visible = blastMix > 0.01;
    if (blastDiscGroup.visible) {
      const blastScale = 0.85 + 0.42 * smoothstep(42, 6, aglAsds);
      blastDiscGroup.scale.set(blastScale, 1, blastScale);
      blastDiscGroup.position.set(
        snap.s1Pos.x - origin64.x,
        liveDeckY + 0.32 - origin64.y,
        snap.s1Pos.z - origin64.z,
      );
      blastDiscGroup.rotation.set(_asdsPose.rotX, 0, _asdsPose.rotZ, 'XYZ');
      blastDiscMat.uniforms.uTime.value = timeSec;
      blastDiscMat.uniforms.uIntensity.value = blastMix;
    }

    // 5. 柔边蒸汽/白雾粒子池
    vehicle.getEngineWorldPos(snap, _engWorld);
    cloudMat.uniforms.uEnginePosLocal.value.set(
      _engWorld.x - origin64.x,
      _engWorld.y - origin64.y,
      _engWorld.z - origin64.z,
    );
    cloudMat.uniforms.uEngineGlow.value = throttle1 > 0.01 ? 0.65 + 0.65 * throttle1 : 0.0;

    for (let i = 0; i < CLOUD_MAX; i++) {
      const life = cloudLife[i];
      if (life <= 0) {
        _mat.makeScale(0, 0, 0);
        cloudInst.setMatrixAt(i, _mat);
        continue;
      }
      const p = clamp(cloudAge[i] / life, 0, 1);
      const sz = cloudStartSize[i] + (cloudEndSize[i] - cloudStartSize[i]) * Math.pow(p, 0.72);
      const alpha = smoothstep(0, 0.15, p) * (1 - smoothstep(0.45, 1.0, p)) * cloudAlphaMul[i];
      _mat.identity();
      _mat.elements[0] = sz;
      _mat.elements[5] = sz;
      _mat.elements[8] = cloudSpin[i];
      _mat.elements[12] = cloudPosX[i] - origin64.x;
      _mat.elements[13] = cloudPosY[i] - origin64.y;
      _mat.elements[14] = cloudPosZ[i] - origin64.z;
      cloudInst.setMatrixAt(i, _mat);
      _col.setRGB(0.96 - 0.16 * p, alpha, cloudWarmSens[i] * (1.0 - 0.32 * p));
      cloudInst.setColorAt(i, _col);
    }
    cloudInst.instanceMatrix.needsUpdate = true;
    cloudInst.instanceColor.needsUpdate = true;

    // 6. 冷氮气 RCS 喷口定向脉冲雾锥（仅在分离后对应喷口脉冲激活时拉长喷射）
    rcsConeMat.uniforms.uTime.value = timeSec;
    const rcsActive = snap.separated && snap.rcsMask > 0;
    for (let i = 0; i < rcsJetMeshes.length; i++) {
      const cone = rcsJetMeshes[i];
      const on = rcsActive && (snap.rcsMask & (1 << i)) !== 0;
      cone.visible = on;
      if (on) {
        const pulse = 0.86 + 0.24 * Math.sin(timeSec * 36.0 + i * 1.9);
        cone.scale.set(0.92 + 0.14 * pulse, pulse, 0.92 + 0.14 * pulse);
      }
    }
  }

  /** 时间轴任意跳段时瞬时清零残影并在原地预铺 22 个微步的稳态水雾 */
  function rebuildForSnapshot(snap, origin64, timeSec) {
    clearParticles();
    rng = createRng(Math.floor((snap.missionTime + 100) * 1000) ^ 0x51a3);
    emitAccumCloud = 0;
    for (let k = 0; k < 22; k++) {
      stepParticles(0.045, snap);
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
    warmupNodes: [merlinPlumeGroup, mvacPlumeMesh, vaporGroup, blastDiscMesh, blastSkirtMesh, cloudInst, ...rcsJetMeshes],
    clearParticles,
    rebuildForSnapshot,
    syncVisuals,
    dispose,
  };
}
