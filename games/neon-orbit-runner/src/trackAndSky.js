/**
 * 《霓虹轨道冲刺 V2》L2 微弧碳纤磁浮三车道、双侧导流护轨、霓虹光拱与远景轨道巨构系统。
 * 轨面与护轨通过 onBeforeCompile 注入 TRACK_BEND_GLSL，与 CPU sampleTrackBend 逐字同源，
 * 远端 z=-112..-146m 平滑衰减 Alpha 溶入显示空间天幕（C07）。
 */

import * as THREE from 'three';
import {
  RAIL_HEIGHT,
  RAIL_WIDTH,
  TRACK_VISIBLE_BACK,
  TRACK_VISIBLE_FAR,
  TRACK_WIDTH,
  ZONES,
} from './constants.js';
import { TRACK_BEND_GLSL, computeTrackPhases, sampleTrackBend } from './trackMath.js';

/** 离屏 Canvas 生成 1024×1024 3K 斜纹碳纤颜色图、粗糙度图与发光车道槽贴图 */
function createCarbonDeckTextures(maxAnisotropy) {
  const size = 1024;

  // 1. 精致细腻 3K 斜纹碳纤底图（低微对比度深玄武基调，杜绝大块灰黑棋盘感）
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d');
  aCtx.fillStyle = '#090c14';
  aCtx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const diag = ((x / cell) + (y / cell)) & 3;
      if (diag === 0) aCtx.fillStyle = '#111624';
      else if (diag === 1) aCtx.fillStyle = '#0c101b';
      else if (diag === 2) aCtx.fillStyle = '#080b13';
      else aCtx.fillStyle = '#0e1320';
      aCtx.fillRect(x, y, cell, cell);
    }
  }

  // 三车道微哑光磁浮金属槽（克制提亮，防止镜面过曝）
  const laneCentersU = [(0.5 - 2.8 / TRACK_WIDTH), 0.5, (0.5 + 2.8 / TRACK_WIDTH)];
  for (const u of laneCentersU) {
    const cx = u * size;
    const grad = aCtx.createLinearGradient(cx - 50, 0, cx + 50, 0);
    grad.addColorStop(0, 'rgba(20, 32, 56, 0)');
    grad.addColorStop(0.5, 'rgba(26, 42, 72, 0.22)');
    grad.addColorStop(1, 'rgba(20, 32, 56, 0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(cx - 50, 0, 100, size);
  }

  // 横向板缝（每 256px 一道暗接缝配微弱冷金属边）
  for (let y = 0; y < size; y += 256) {
    aCtx.fillStyle = '#04060b';
    aCtx.fillRect(0, y, size, 4);
    aCtx.fillStyle = 'rgba(110, 165, 225, 0.12)';
    aCtx.fillRect(0, y + 4, size, 2);
  }

  // 2. 粗糙度图（整体哑缎碳纤 0.60~0.72，车道槽 0.46，保留柔和反光绝不冲白）
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  rCtx.fillStyle = 'rgb(166,166,166)';
  rCtx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const v = (((x / cell) + (y / cell)) & 1) ? 152 : 178;
      rCtx.fillStyle = `rgb(${v},${v},${v})`;
      rCtx.fillRect(x, y, cell, cell);
    }
  }
  for (const u of laneCentersU) {
    rCtx.fillStyle = 'rgb(122,122,122)';
    rCtx.fillRect(u * size - 24, 0, 48, size);
  }

  // 3. 发光车道分界槽与外缘警示箭纹（纯白灰度图，运行时乘以空域霓虹色）
  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = size;
  emissiveCanvas.height = size;
  const eCtx = emissiveCanvas.getContext('2d');
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const dividerUs = [0.5 - 1.4 / TRACK_WIDTH, 0.5 + 1.4 / TRACK_WIDTH];
  for (const u of dividerUs) {
    const px = u * size;
    const glow = eCtx.createLinearGradient(px - 14, 0, px + 14, 0);
    glow.addColorStop(0, 'rgba(255,255,255,0)');
    glow.addColorStop(0.5, 'rgba(255,255,255,0.62)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    eCtx.fillStyle = glow;
    eCtx.fillRect(px - 14, 0, 28, size);
    eCtx.fillStyle = '#ffffff';
    eCtx.fillRect(px - 3, 0, 6, size);
  }

  // 外缘高亮导流槽
  const edgeUs = [0.5 - 4.55 / TRACK_WIDTH, 0.5 + 4.55 / TRACK_WIDTH];
  for (const u of edgeUs) {
    const px = u * size;
    eCtx.fillStyle = '#ffffff';
    eCtx.fillRect(px - 5, 0, 10, size);
  }

  // 车道中心离散速度刻线（强化高速前冲感）
  eCtx.fillStyle = 'rgba(255,255,255,0.42)';
  for (const u of laneCentersU) {
    const cx = u * size;
    for (let y = 24; y < size; y += 128) {
      eCtx.fillRect(cx - 2, y, 4, 46);
    }
  }

  const wrapTex = (canvas, isColor) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 14);
    tex.anisotropy = Math.max(1, maxAnisotropy || 8);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedoTex: wrapTex(albedoCanvas, true),
    roughTex: wrapTex(roughCanvas, false),
    emissiveTex: wrapTex(emissiveCanvas, false),
  };
}

/** 为轨道本体/护轨 PBR 材质注入同源微弧偏折、法线内倾旋转、中远距碳纤抗摩尔纹平滑与远端淡出（C07） */
function patchMaterialWithTrackBend(mat, sharedTrackPhasesUniform, cacheKey, dampMoire = false) {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTrackPhases = sharedTrackPhasesUniform;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vBendZ;
${TRACK_BEND_GLSL}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
float _norBank = 0.0;
vec3 _bentPosPreview = applyTrackBend(position, _norBank);
float _cbN = cos(_norBank);
float _sbN = sin(_norBank);
objectNormal = vec3(
  objectNormal.x * _cbN + objectNormal.y * _sbN,
  -objectNormal.x * _sbN + objectNormal.y * _cbN,
  objectNormal.z
);`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = _bentPosPreview;
vBendZ = position.z;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vBendZ;`,
      );

    if (dampMoire) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
float _moireFade = smoothstep(22.0, 96.0, -vBendZ);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.008, 0.011, 0.020), _moireFade * 0.88);`,
      );
    }

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
float _farFade = 1.0 - smoothstep(112.0, 146.0, -vBendZ);
gl_FragColor.rgb *= _farFade;
gl_FragColor.a = _farFade;`,
    );
  };
  return mat;
}

/** 创建随 z 深度自然淡出地平线的 InstancedMesh 标准材质（防远景截断硬边） */
function patchHorizonFadeStandard(mat, cacheKey, fadeStart = 110.0, fadeEnd = 146.0) {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vWorldDepthZ;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 _wpFade = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  _wpFade = instanceMatrix * _wpFade;
#endif
_wpFade = modelMatrix * _wpFade;
vWorldDepthZ = _wpFade.z;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vWorldDepthZ;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
float _hFade = 1.0 - smoothstep(${fadeStart.toFixed(1)}, ${fadeEnd.toFixed(1)}, -vWorldDepthZ);
gl_FragColor.rgb *= _hFade;
gl_FragColor.a = _hFade;`,
      );
  };
  return mat;
}

export function createTrackSystem(scene, maxAnisotropy = 8) {
  const trackPhasesUniform = { value: new THREE.Vector4(0, 0, 0, 0) };
  const trackLength = TRACK_VISIBLE_BACK - TRACK_VISIBLE_FAR; // 164m
  const zCenter = (TRACK_VISIBLE_BACK + TRACK_VISIBLE_FAR) * 0.5; // -66m

  const { albedoTex, roughTex, emissiveTex } = createCarbonDeckTextures(maxAnisotropy);

  // 1. 主碳纤磁浮三车道板面（164m × 180 纵向细分，确保微弧弯曲极致顺滑）
  const deckGeo = new THREE.PlaneGeometry(TRACK_WIDTH, trackLength, 16, 180);
  deckGeo.rotateX(-Math.PI / 2);
  deckGeo.translate(0, 0, zCenter);

  const deckMat = patchMaterialWithTrackBend(
    new THREE.MeshStandardMaterial({
      map: albedoTex,
      roughnessMap: roughTex,
      emissiveMap: emissiveTex,
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: 1.38,
      metalness: 0.30,
      roughness: 0.88,
      envMapIntensity: 0.42,
    }),
    trackPhasesUniform,
    'nor-deck-bend-v2',
    true,
  );
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.frustumCulled = false;
  scene.add(deckMesh);

  // 2. 轨道两侧钢结构护轨与内侧超导发光导流条
  const railGeo = new THREE.BoxGeometry(RAIL_WIDTH, RAIL_HEIGHT, trackLength, 1, 1, 140);
  railGeo.translate(0, RAIL_HEIGHT * 0.5, zCenter);
  const railMat = patchMaterialWithTrackBend(
    new THREE.MeshStandardMaterial({
      color: '#171d2c',
      metalness: 0.78,
      roughness: 0.28,
      envMapIntensity: 0.9,
    }),
    trackPhasesUniform,
    'nor-rail-bend-v2',
  );

  const leftRailGeo = railGeo.clone();
  leftRailGeo.translate(-(TRACK_WIDTH * 0.5 + RAIL_WIDTH * 0.45), 0, 0);
  const rightRailGeo = railGeo.clone();
  rightRailGeo.translate(TRACK_WIDTH * 0.5 + RAIL_WIDTH * 0.45, 0, 0);
  railGeo.dispose();

  const leftRail = new THREE.Mesh(leftRailGeo, railMat);
  const rightRail = new THREE.Mesh(rightRailGeo, railMat);
  leftRail.frustumCulled = false;
  rightRail.frustumCulled = false;
  scene.add(leftRail, rightRail);

  // 双侧内壁霓虹超导光条
  const stripGeoBase = new THREE.BoxGeometry(0.11, 0.14, trackLength, 1, 1, 140);
  stripGeoBase.translate(0, RAIL_HEIGHT * 0.76, zCenter);
  const stripMat = patchMaterialWithTrackBend(
    new THREE.MeshStandardMaterial({
      color: '#08101c',
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: 2.35,
      roughness: 0.2,
      metalness: 0.1,
    }),
    trackPhasesUniform,
    'nor-strip-bend-v2',
  );
  const leftStripGeo = stripGeoBase.clone();
  leftStripGeo.translate(-(TRACK_WIDTH * 0.5 - 0.02), 0, 0);
  const rightStripGeo = stripGeoBase.clone();
  rightStripGeo.translate(TRACK_WIDTH * 0.5 - 0.02, 0, 0);
  stripGeoBase.dispose();

  const leftStrip = new THREE.Mesh(leftStripGeo, stripMat);
  const rightStrip = new THREE.Mesh(rightStripGeo, stripMat);
  leftStrip.frustumCulled = false;
  rightStrip.frustumCulled = false;
  scene.add(leftStrip, rightStrip);

  // 轨底支撑龙骨（飞跃断轨和微弧仰角下增强高架工业厚重感）
  const keelGeo = new THREE.BoxGeometry(TRACK_WIDTH * 0.62, 0.72, trackLength, 2, 1, 90);
  keelGeo.translate(0, -0.38, zCenter);
  const keelMat = patchMaterialWithTrackBend(
    new THREE.MeshStandardMaterial({
      color: '#090c15',
      metalness: 0.65,
      roughness: 0.48,
      envMapIntensity: 0.4,
    }),
    trackPhasesUniform,
    'nor-keel-bend-v2',
  );
  const keelMesh = new THREE.Mesh(keelGeo, keelMat);
  keelMesh.frustumCulled = false;
  scene.add(keelMesh);

  // 3. 周期性霓虹光拱走廊（InstancedMesh：外框立柱 + 内侧高光霓虹肋，间隔 12m，保留上中 ≥65% 深空留白）
  const ARCH_COUNT = 14;
  const ARCH_SPACING = 12.0;

  // 拱门外框左右双斜柱（开口式龙门，顶部不封死横梁，确保中央落日与星海 100% 通透）
  const pylonGeo = new THREE.BoxGeometry(0.46, 5.4, 0.62);
  const pylonMat = patchHorizonFadeStandard(
    new THREE.MeshStandardMaterial({
      color: '#151b2c',
      metalness: 0.82,
      roughness: 0.28,
      envMapIntensity: 0.95,
    }),
    'nor-pylon-fade-v2',
  );
  const pylonInst = new THREE.InstancedMesh(pylonGeo, pylonMat, ARCH_COUNT * 2);
  pylonInst.frustumCulled = false; // C04：动态 InstancedMesh 禁视锥剔除
  scene.add(pylonInst);

  const pylonGlowGeo = new THREE.BoxGeometry(0.14, 4.9, 0.22);
  const pylonGlowMat = patchHorizonFadeStandard(
    new THREE.MeshStandardMaterial({
      color: '#0a1220',
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
    'nor-pylon-glow-fade-v2',
  );
  const pylonGlowInst = new THREE.InstancedMesh(pylonGlowGeo, pylonGlowMat, ARCH_COUNT * 2);
  pylonGlowInst.frustumCulled = false;
  scene.add(pylonGlowInst);

  // 4. 轨道外缘悬浮星际巨构塔架剪影（左右各 18 座，仅锚定在 x = ±16..±36m，绝不挡中央航线与落日）
  const MEGA_COUNT = 36;
  const MEGA_SPAN = 160;
  const megaGeo = new THREE.BoxGeometry(1, 1, 1);
  const megaMat = patchHorizonFadeStandard(
    new THREE.MeshStandardMaterial({
      color: '#0b0a22',
      metalness: 0.35,
      roughness: 0.72,
      envMapIntensity: 0.35,
    }),
    'nor-mega-fade-v2',
    102.0,
    144.0,
  );
  const megaInst = new THREE.InstancedMesh(megaGeo, megaMat, MEGA_COUNT);
  megaInst.frustumCulled = false;
  scene.add(megaInst);

  // 巨构塔身纵向发光窗带
  const megaWinGeo = new THREE.BoxGeometry(0.24, 0.78, 0.28);
  const megaWinMat = patchHorizonFadeStandard(
    new THREE.MeshStandardMaterial({
      color: '#100c20',
      emissive: new THREE.Color('#ff7b39'),
      emissiveIntensity: 1.8,
      roughness: 0.25,
    }),
    'nor-megawin-fade-v2',
    100.0,
    142.0,
  );
  const megaWinInst = new THREE.InstancedMesh(megaWinGeo, megaWinMat, MEGA_COUNT);
  megaWinInst.frustumCulled = false;
  scene.add(megaWinInst);

  // 确定性生成每座轨道巨构的偏移与体量
  const megaSpecs = [];
  for (let i = 0; i < MEGA_COUNT; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const h = 14 + ((i * 19) % 24);
    const w = 2.6 + ((i * 7) % 4) * 0.85;
    const d = 2.8 + ((i * 11) % 5) * 0.7;
    const xOff = side * (16.5 + ((i * 13) % 19));
    const yBase = -11 - ((i * 5) % 8);
    const zSlot = (i / MEGA_COUNT) * MEGA_SPAN;
    megaSpecs.push({ side, w, h, d, xOff, yBase, zSlot });
  }

  // 预解析三空域静态色板与热循环复用对象（零 GC）
  const zoneColorCache = ZONES.map((z) => ({
    neonPrimary: new THREE.Color(z.neonPrimary),
    neonSecondary: new THREE.Color(z.neonSecondary),
    megaBody: new THREE.Color(z.megaBody),
    megaWindow: new THREE.Color(z.megaWindow),
  }));
  const _phases = { px1: 0, px2: 0, py1: 0, py2: 0 };
  const _bend = {};
  const _dummy = new THREE.Object3D();
  const _odCol = new THREE.Color('#7df9ff');
  const _odSec = new THREE.Color('#fbbf24');

  function update(scrollDist, zoneBlend, overdriveMix, time) {
    computeTrackPhases(scrollDist, _phases);
    trackPhasesUniform.value.set(_phases.px1, _phases.px2, _phases.py1, _phases.py2);

    const uvPerMeter = 14 / trackLength;
    const vOffset = (scrollDist * uvPerMeter) % 1;
    albedoTex.offset.y = -vOffset;
    roughTex.offset.y = -vOffset;
    emissiveTex.offset.y = -vOffset;

    const za = zoneColorCache[zoneBlend.fromIdx];
    const zb = zoneColorCache[zoneBlend.toIdx];
    const t = zoneBlend.t;

    deckMat.emissive.lerpColors(za.neonPrimary, zb.neonPrimary, t).lerp(_odCol, overdriveMix * 0.65);
    deckMat.emissiveIntensity = 1.32 + overdriveMix * 0.72 + Math.sin(time * 4.0) * 0.06;

    stripMat.emissive.lerpColors(za.neonSecondary, zb.neonSecondary, t).lerp(_odSec, overdriveMix * 0.72);
    stripMat.emissiveIntensity = 1.95 + overdriveMix * 0.95;

    pylonGlowMat.emissive.copy(deckMat.emissive);
    pylonGlowMat.emissiveIntensity = 1.85 + overdriveMix * 1.0;

    megaMat.color.lerpColors(za.megaBody, zb.megaBody, t);
    megaWinMat.emissive.lerpColors(za.megaWindow, zb.megaWindow, t).lerp(_odCol, overdriveMix * 0.5);

    // 更新 14 对开口磁浮龙门立柱（与微弧轨面同源内倾）
    const archPhase = scrollDist % ARCH_SPACING;
    for (let i = 0; i < ARCH_COUNT; i++) {
      const z = 12.0 - i * ARCH_SPACING + archPhase;
      sampleTrackBend(z, scrollDist, _bend);
      const cb = Math.cos(_bend.bankAngle);
      const sb = Math.sin(_bend.bankAngle);

      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const side = sideIdx === 0 ? -1 : 1;
        const idx = i * 2 + sideIdx;
        const xL = side * (TRACK_WIDTH * 0.5 + 1.05);
        const yL = 2.55;

        // 外钢结构柱（向内微倾 11° 形成标志性赛博光廊剪影）
        _dummy.position.set(
          _bend.dx + xL * cb + yL * sb,
          _bend.dy - xL * sb + yL * cb,
          z,
        );
        _dummy.rotation.set(_bend.pitchAngle * 0.5, 0, -_bend.bankAngle + side * 0.19);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        pylonInst.setMatrixAt(idx, _dummy.matrix);

        // 内侧发光霓虹肋
        const xGlow = side * (TRACK_WIDTH * 0.5 + 0.76);
        _dummy.position.set(
          _bend.dx + xGlow * cb + yL * sb,
          _bend.dy - xGlow * sb + yL * cb,
          z,
        );
        _dummy.updateMatrix();
        pylonGlowInst.setMatrixAt(idx, _dummy.matrix);
      }
    }
    pylonInst.instanceMatrix.needsUpdate = true;
    pylonGlowInst.instanceMatrix.needsUpdate = true;

    // 更新两侧远景轨道巨构（随慢速视差掠过，增强立体空间尺度）
    const parallaxScroll = scrollDist * 0.72;
    for (let i = 0; i < MEGA_COUNT; i++) {
      const sp = megaSpecs[i];
      let z = 14 - ((sp.zSlot - parallaxScroll) % MEGA_SPAN + MEGA_SPAN) % MEGA_SPAN;
      if (z > 14) z -= MEGA_SPAN;
      sampleTrackBend(z, scrollDist, _bend);

      _dummy.position.set(_bend.dx + sp.xOff, _bend.dy + sp.yBase + sp.h * 0.5, z);
      _dummy.rotation.set(0, 0, -_bend.bankAngle * 0.35);
      _dummy.scale.set(sp.w, sp.h, sp.d);
      _dummy.updateMatrix();
      megaInst.setMatrixAt(i, _dummy.matrix);

      // 内侧面竖向发光窗条
      _dummy.position.set(
        _bend.dx + sp.xOff - sp.side * (sp.w * 0.52),
        _bend.dy + sp.yBase + sp.h * 0.54,
        z,
      );
      _dummy.scale.set(1, sp.h * 0.86, 1);
      _dummy.updateMatrix();
      megaWinInst.setMatrixAt(i, _dummy.matrix);
    }
    megaInst.instanceMatrix.needsUpdate = true;
    megaWinInst.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    deckGeo.dispose();
    deckMat.dispose();
    albedoTex.dispose();
    roughTex.dispose();
    emissiveTex.dispose();
    leftRailGeo.dispose();
    rightRailGeo.dispose();
    railMat.dispose();
    leftStripGeo.dispose();
    rightStripGeo.dispose();
    stripMat.dispose();
    keelGeo.dispose();
    keelMat.dispose();
    pylonInst.dispose();
    pylonGeo.dispose();
    pylonMat.dispose();
    pylonGlowInst.dispose();
    pylonGlowGeo.dispose();
    pylonGlowMat.dispose();
    megaInst.dispose();
    megaGeo.dispose();
    megaMat.dispose();
    megaWinInst.dispose();
    megaWinGeo.dispose();
    megaWinMat.dispose();
  }

  return {
    update,
    warmupTargets: [deckMesh, leftRail, leftStrip, pylonInst, pylonGlowInst, megaInst, megaWinInst],
    dispose,
  };
}
