// L1 软体物理与果冻着色层：二阶弹簧阻尼求解、双槽冲击波、世界空间共享 GLSL 形变与同步阴影

import * as THREE from 'three';

export const JELLY_DIM = Object.freeze({
  w: 6.0,
  h: 2.4,
  d: 6.0,
  r: 0.42,
});

const MAX_SUBSTEP = 1 / 120;
const PI = Math.PI;

// 生成高细分圆角立方体几何，底面精确落于世界桌面 y = 0 且折角高光顺滑无折痕
export function createRoundedBoxGeometry(
  width = JELLY_DIM.w,
  height = JELLY_DIM.h,
  depth = JELLY_DIM.d,
  radius = JELLY_DIM.r,
  segX = 48,
  segY = 24,
  segZ = 48,
) {
  const geo = new THREE.BoxGeometry(width, height, depth, segX, segY, segZ);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;

  const hx = width * 0.5 - radius;
  const hy = height * 0.5 - radius;
  const hz = depth * 0.5 - radius;

  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  const dir = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    c.set(
      THREE.MathUtils.clamp(v.x, -hx, hx),
      THREE.MathUtils.clamp(v.y, -hy, hy),
      THREE.MathUtils.clamp(v.z, -hz, hz),
    );
    dir.subVectors(v, c);
    const len = dir.length();
    if (len > 1e-6) {
      dir.divideScalar(len);
      pos.setXYZ(i, c.x + dir.x * radius, c.y + dir.y * radius + height * 0.5, c.z + dir.z * radius);
      norm.setXYZ(i, dir.x, dir.y, dir.z);
    } else {
      pos.setY(i, v.y + height * 0.5);
    }
  }

  pos.needsUpdate = true;
  norm.needsUpdate = true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// 共享世界空间软体形变 GLSL：底部 y=0 锁死不穿桌，顶部滞后剪切、腹部体积守恒微膨，上方岛冠随顶面平滑摆动
const JELLY_DEFORM_GLSL = `
uniform float uTime;
uniform float uJellyHeight;
uniform vec2 uTilt;
uniform vec2 uTiltVel;
uniform float uSquashY;
uniform vec2 uWaveAmp;
uniform float uWavePhase;
uniform vec3 uImpactPos[2];
uniform vec3 uImpactNormal[2];
uniform float uImpactAmp[2];
uniform float uImpactTime[2];

vec3 evalJellyDeformPos( vec3 wp ) {
  float hClamped = clamp( wp.y / uJellyHeight, 0.0, 1.0 );
  float w = smoothstep( 0.0, 1.0, hClamped );
  float aboveRatio = max( 0.0, ( wp.y - uJellyHeight ) / uJellyHeight );
  float wShear = w + aboveRatio * 0.85;

  float breath = sin( uTime * 1.75 ) * 0.0045 * w;
  float waveW = pow( w, 1.35 ) + aboveRatio * 0.45;
  float travelX = uWaveAmp.x * waveW * sin( uWavePhase - min( wp.y, uJellyHeight * 1.3 ) * 2.5 );
  float travelZ = uWaveAmp.y * waveW * sin( uWavePhase - min( wp.y, uJellyHeight * 1.3 ) * 2.5 + 0.65 );

  float dx = uTilt.x * wShear - uTiltVel.x * 0.036 * w * w + travelX + breath;
  float dz = uTilt.y * wShear - uTiltVel.y * 0.036 * w * w + travelZ;

  // 垂直压扁仅压缩果冻体高度区间，岛冠建筑随顶面整体升降避免被压扁变形
  float bodyY = min( wp.y, uJellyHeight );
  float dySquash = uSquashY * bodyY * ( 0.35 + 0.65 * w ) + uSquashY * aboveRatio * uJellyHeight * 0.14;
  float dyBend = -( wp.x * uTilt.x + wp.z * uTilt.y ) * 0.12 * w;
  float bellyProfile = sin( hClamped * 3.14159265 ) * 0.85;
  float radialBulge = -0.48 * uSquashY * bellyProfile;
  dx += wp.x * radialBulge;
  dz += wp.z * radialBulge;
  float dy = dySquash + dyBend;

  float baseGuard = smoothstep( 0.0, 0.32, wp.y );
  for ( int i = 0; i < 2; i ++ ) {
    float amp = uImpactAmp[ i ];
    if ( amp > 0.0005 ) {
      float t = uImpactTime[ i ];
      vec3 diff = wp - uImpactPos[ i ];
      float dist = length( diff );
      float wave = amp * exp( -dist * 0.88 ) * exp( -t * 4.2 ) * cos( dist * 5.6 - t * 22.0 );
      vec3 dir = dist > 0.001 ? normalize( diff ) : vec3( 0.0, 1.0, 0.0 );
      vec3 dentDir = normalize( -uImpactNormal[ i ] * 0.72 + dir * 0.28 );
      dx += dentDir.x * wave * baseGuard;
      dy += dentDir.y * wave * baseGuard;
      dz += dentDir.z * wave * baseGuard;
    }
  }

  vec3 outPos = vec3( wp.x + dx, wp.y + dy, wp.z + dz );
  if ( wp.y >= 0.0 ) outPos.y = max( 0.0, outPos.y );
  return outPos;
}
`;

// 绑定共享果冻物理 uniform 到任意着色器
function bindJellyUniforms(shader, uniforms) {
  shader.uniforms.uTime = uniforms.uTime;
  shader.uniforms.uJellyHeight = uniforms.uJellyHeight;
  shader.uniforms.uTilt = uniforms.uTilt;
  shader.uniforms.uTiltVel = uniforms.uTiltVel;
  shader.uniforms.uSquashY = uniforms.uSquashY;
  shader.uniforms.uWaveAmp = uniforms.uWaveAmp;
  shader.uniforms.uWavePhase = uniforms.uWavePhase;
  shader.uniforms.uImpactPos = uniforms.uImpactPos;
  shader.uniforms.uImpactNormal = uniforms.uImpactNormal;
  shader.uniforms.uImpactAmp = uniforms.uImpactAmp;
  shader.uniforms.uImpactTime = uniforms.uImpactTime;
}

// 创建软体果冻物理系统：统一驱动果冻壳、内部生态、水面与动态软阴影
export function createJellySystem(scene) {
  const uniforms = {
    uTime: { value: 0 },
    uJellyHeight: { value: JELLY_DIM.h },
    uTilt: { value: new THREE.Vector2(0, 0) },
    uTiltVel: { value: new THREE.Vector2(0, 0) },
    uSquashY: { value: 0 },
    uWaveAmp: { value: new THREE.Vector2(0, 0) },
    uWavePhase: { value: 0 },
    uImpactPos: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uImpactNormal: { value: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)] },
    uImpactAmp: { value: [0, 0] },
    uImpactTime: { value: [0, 0] },
    uRimColor: { value: new THREE.Color('#9ff3ff') },
    uRimStrength: { value: 0.54 },
  };

  let tiltX = 0;
  let tiltZ = 0;
  let velX = 0;
  let velZ = 0;
  let squashY = 0;
  let velSquashY = 0;
  let targetTiltX = 0;
  let targetTiltZ = 0;
  let targetSquashY = 0;
  let dragging = false;
  let waveAmpX = 0;
  let waveAmpZ = 0;
  let wavePhase = 0;
  let nextImpactSlot = 0;

  const state = {
    tiltX: 0,
    tiltZ: 0,
    squashY: 0,
    velX: 0,
    velZ: 0,
    accelX: 0,
    accelZ: 0,
    energy: 0,
    time: 0,
  };

  // 向任意 Three.js 材质注入世界空间共享软体顶点与兼容非均匀缩放的法线形变
  function applyDeform(material, opts = {}) {
    const {
      cacheKey = 'gp-jelly-def-std',
      skipNormal = false,
      extraUniforms = null,
      vertCommon = '',
      vertBegin = '',
      fragCommon = '',
      fragBeforeColor = '',
      fragBeforeEmissive = '',
      fragBeforeDither = '',
    } = opts;

    const prevCompile = material.onBeforeCompile;
    material.customProgramCacheKey = () => cacheKey;
    material.onBeforeCompile = (shader, renderer) => {
      if (typeof prevCompile === 'function') {
        prevCompile(shader, renderer);
      }
      bindJellyUniforms(shader, uniforms);
      if (extraUniforms) {
        for (const [k, v] of Object.entries(extraUniforms)) {
          shader.uniforms[k] = v;
        }
      }

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
${JELLY_DEFORM_GLSL}
${vertCommon}`,
      );

      if (vertBegin) {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
${vertBegin}`,
        );
      }

      if (!skipNormal && shader.vertexShader.includes('#include <defaultnormal_vertex>')) {
        // 复用 defaultnormal_vertex 已含非均匀实例缩放修正与 FLIP_SIDED 的视图法线反算世界法线
        shader.vertexShader = shader.vertexShader.replace(
          '#include <defaultnormal_vertex>',
          `#include <defaultnormal_vertex>
vec3 gpWorldN = inverseTransformDirection( transformedNormal, viewMatrix );
vec3 gpUpRef = abs( gpWorldN.y ) < 0.92 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
vec3 gpT1 = normalize( cross( gpUpRef, gpWorldN ) );
vec3 gpT2 = cross( gpWorldN, gpT1 );
vec4 gpRefPos = vec4( position, 1.0 );
#ifdef USE_INSTANCING
  gpRefPos = instanceMatrix * gpRefPos;
#endif
vec3 gpW0 = ( modelMatrix * gpRefPos ).xyz;
float gpEps = 0.035;
vec3 gpP0 = evalJellyDeformPos( gpW0 );
vec3 gpP1 = evalJellyDeformPos( gpW0 + gpT1 * gpEps );
vec3 gpP2 = evalJellyDeformPos( gpW0 + gpT2 * gpEps );
vec3 gpDefWorldN = normalize( cross( gpP1 - gpP0, gpP2 - gpP0 ) );
transformedNormal = normalize( mat3( viewMatrix ) * gpDefWorldN );`,
        );
      }

      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec4 gpLocalPos = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  gpLocalPos = batchingMatrix * gpLocalPos;
#endif
#ifdef USE_INSTANCING
  gpLocalPos = instanceMatrix * gpLocalPos;
#endif
vec4 gpWorldBase = modelMatrix * gpLocalPos;
vec3 gpDeformedWorld = evalJellyDeformPos( gpWorldBase.xyz );
vec4 mvPosition = viewMatrix * vec4( gpDeformedWorld, 1.0 );
gl_Position = projectionMatrix * mvPosition;`,
      );

      if (shader.vertexShader.includes('#include <worldpos_vertex>')) {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
  vec4 worldPosition = vec4( gpDeformedWorld, 1.0 );
#endif`,
        );
      }

      if (fragCommon) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          `#include <common>
${fragCommon}`,
        );
      }

      if (fragBeforeColor) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
${fragBeforeColor}`,
        );
      }

      if (fragBeforeEmissive) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
${fragBeforeEmissive}`,
        );
      }

      if (fragBeforeDither) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          `${fragBeforeDither}
#include <dithering_fragment>`,
        );
      }
    };
    material.needsUpdate = true;
    return material;
  }

  // 共享阴影深度材质，让投影随果冻弹性晃动同步变形
  const sharedDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  applyDeform(sharedDepthMaterial, {
    cacheKey: 'gp-jelly-depth-v1',
    skipNormal: true,
  });

  // 果冻外壳材质与高细分圆角几何（清透低粗糙度 + 克制清漆高光，兼顾糖果风味色彩与清晰三层地质）
  const geometry = createRoundedBoxGeometry();
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#7cece6'),
    attenuationColor: new THREE.Color('#24d4dd'),
    attenuationDistance: 5.2,
    transmission: 0.78,
    ior: 1.33,
    thickness: 0.85,
    roughness: 0.045,
    metalness: 0.0,
    clearcoat: 0.48,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.56,
    depthWrite: false,
  });

  applyDeform(material, {
    cacheKey: 'gp-jelly-shell-deform-v2',
    extraUniforms: {
      uRimColor: uniforms.uRimColor,
      uRimStrength: uniforms.uRimStrength,
    },
    fragCommon: `
uniform vec3 uRimColor;
uniform float uRimStrength;`,
    fragBeforeDither: `
float gpRim = pow( 1.0 - clamp( abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );
gl_FragColor.rgb += uRimColor * gpRim * uRimStrength * 0.42;`,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 20;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = 'jelly-slab';
  scene.add(mesh);

  // CPU 端镜像形变函数：与 GLSL 公式一致，供射线碰撞代理对齐实时位置
  function evalDeformWorld(outVec, wx, wy, wz) {
    const h = JELLY_DIM.h;
    const hClamped = THREE.MathUtils.clamp(wy / h, 0, 1);
    const w = hClamped * hClamped * (3 - 2 * hClamped);
    const aboveRatio = Math.max(0, (wy - h) / h);
    const wShear = w + aboveRatio * 0.85;

    const breath = Math.sin(uniforms.uTime.value * 1.75) * 0.0045 * w;
    const waveW = Math.pow(w, 1.35) + aboveRatio * 0.45;
    const phaseArg = wavePhase - Math.min(wy, h * 1.3) * 2.5;
    const travelX = waveAmpX * waveW * Math.sin(phaseArg);
    const travelZ = waveAmpZ * waveW * Math.sin(phaseArg + 0.65);

    let dx = tiltX * wShear - velX * 0.036 * w * w + travelX + breath;
    let dz = tiltZ * wShear - velZ * 0.036 * w * w + travelZ;

    const bodyY = Math.min(wy, h);
    const dySquash = squashY * bodyY * (0.35 + 0.65 * w) + squashY * aboveRatio * h * 0.14;
    const dyBend = -(wx * tiltX + wz * tiltZ) * 0.12 * w;
    const bellyProfile = Math.sin(hClamped * PI) * 0.85;
    const radialBulge = -0.48 * squashY * bellyProfile;
    dx += wx * radialBulge;
    dz += wz * radialBulge;
    let dy = dySquash + dyBend;

    const bClamped = THREE.MathUtils.clamp(wy / 0.32, 0, 1);
    const baseGuard = bClamped * bClamped * (3 - 2 * bClamped);
    for (let i = 0; i < 2; i++) {
      const amp = uniforms.uImpactAmp.value[i];
      if (amp > 0.0005) {
        const t = uniforms.uImpactTime.value[i];
        const ip = uniforms.uImpactPos.value[i];
        const inorm = uniforms.uImpactNormal.value[i];
        const rx = wx - ip.x;
        const ry = wy - ip.y;
        const rz = wz - ip.z;
        const dist = Math.hypot(rx, ry, rz);
        const wave = amp * Math.exp(-dist * 0.88) * Math.exp(-t * 4.2) * Math.cos(dist * 5.6 - t * 22.0);
        const dirX = dist > 0.001 ? rx / dist : 0;
        const dirY = dist > 0.001 ? ry / dist : 1;
        const dirZ = dist > 0.001 ? rz / dist : 0;
        let dtx = -inorm.x * 0.72 + dirX * 0.28;
        let dty = -inorm.y * 0.72 + dirY * 0.28;
        let dtz = -inorm.z * 0.72 + dirZ * 0.28;
        const dlen = Math.hypot(dtx, dty, dtz) || 1;
        dtx /= dlen;
        dty /= dlen;
        dtz /= dlen;
        dx += dtx * wave * baseGuard;
        dy += dty * wave * baseGuard;
        dz += dtz * wave * baseGuard;
      }
    }

    let oy = wy + dy;
    if (wy >= 0) oy = Math.max(0, oy);
    outVec.set(wx + dx, oy, wz + dz);
    return outVec;
  }

  function setDragTarget(tx, tz, sy) {
    dragging = true;
    targetTiltX = THREE.MathUtils.clamp(tx, -0.82, 0.82);
    targetTiltZ = THREE.MathUtils.clamp(tz, -0.82, 0.82);
    targetSquashY = THREE.MathUtils.clamp(sy, -0.26, 0.16);
  }

  function releaseDrag() {
    if (!dragging) return 0;
    const releaseEnergy = Math.hypot(tiltX, tiltZ) + Math.abs(squashY) * 1.8;
    waveAmpX = THREE.MathUtils.clamp(waveAmpX + tiltX * 0.24, -0.35, 0.35);
    waveAmpZ = THREE.MathUtils.clamp(waveAmpZ + tiltZ * 0.24, -0.35, 0.35);
    dragging = false;
    targetTiltX = 0;
    targetTiltZ = 0;
    targetSquashY = 0;
    return releaseEnergy;
  }

  function addImpulse(vx, vz, vsy = 0) {
    velX = THREE.MathUtils.clamp(velX + vx, -9.5, 9.5);
    velZ = THREE.MathUtils.clamp(velZ + vz, -9.5, 9.5);
    velSquashY = THREE.MathUtils.clamp(velSquashY + vsy, -4.5, 4.5);
    waveAmpX = THREE.MathUtils.clamp(waveAmpX + vx * 0.03, -0.32, 0.32);
    waveAmpZ = THREE.MathUtils.clamp(waveAmpZ + vz * 0.03, -0.32, 0.32);
  }

  function triggerImpact(wx, wy, wz, amp = 0.2, nx = 0, ny = 1, nz = 0) {
    const slot = nextImpactSlot;
    nextImpactSlot = (nextImpactSlot + 1) % 2;
    uniforms.uImpactPos.value[slot].set(wx, wy, wz);
    uniforms.uImpactNormal.value[slot].set(nx, ny, nz).normalize();
    uniforms.uImpactAmp.value[slot] = THREE.MathUtils.clamp(amp, 0.02, 0.38);
    uniforms.uImpactTime.value[slot] = 0;
    addImpulse(-nx * amp * 2.2, -nz * amp * 2.2, -Math.abs(ny) * amp * 1.4);
  }

  function triggerShake(strength = 1.0) {
    const ang = Math.random() * PI * 2;
    const s = 4.6 * strength;
    addImpulse(Math.cos(ang) * s, Math.sin(ang) * s, -1.35 * strength);
    waveAmpX = Math.cos(ang) * 0.22 * strength;
    waveAmpZ = Math.sin(ang) * 0.22 * strength;
  }

  function reset() {
    tiltX = 0;
    tiltZ = 0;
    velX = 0;
    velZ = 0;
    squashY = 0;
    velSquashY = 0;
    targetTiltX = 0;
    targetTiltZ = 0;
    targetSquashY = 0;
    dragging = false;
    waveAmpX = 0;
    waveAmpZ = 0;
    uniforms.uImpactAmp.value[0] = 0;
    uniforms.uImpactAmp.value[1] = 0;
    triggerShake(0.45);
  }

  function applyFlavor(f) {
    material.color.copy(f.jellyColor);
    material.attenuationColor.copy(f.attenuationColor);
    material.attenuationDistance = f.attenuationDistance;
    material.transmission = f.transmission;
    material.roughness = f.roughness;
    material.clearcoat = f.isDark ? 0.28 : (f.id === 'matcha' ? 0.34 : 0.48);
    material.clearcoatRoughness = f.isDark ? 0.34 : (f.id === 'matcha' ? 0.28 : 0.22);
    material.envMapIntensity = f.isDark ? 0.32 : (f.id === 'matcha' ? 0.42 : 0.56);
    uniforms.uRimColor.value.copy(f.rimColor);
    uniforms.uRimStrength.value = f.rimStrength;
  }

  function update(dt, firmness = 0.5, damping = 0.38) {
    const clampedDt = Math.min(Math.max(dt, 0), 0.033);
    uniforms.uTime.value += clampedDt;

    const kTilt = THREE.MathUtils.lerp(95, 290, firmness);
    const cTilt = THREE.MathUtils.lerp(2.4, 9.8, damping);
    const kSquash = kTilt * 1.35;
    const cSquash = cTilt * 1.15;

    const steps = Math.max(1, Math.ceil(clampedDt / MAX_SUBSTEP));
    const h = clampedDt / steps;
    let lastAccX = 0;
    let lastAccZ = 0;

    for (let s = 0; s < steps; s++) {
      const pullK = dragging ? kTilt * 1.45 : kTilt;
      const pullC = dragging ? Math.max(cTilt * 1.9, 13.5) : cTilt;
      const accX = -pullK * (tiltX - targetTiltX) - pullC * velX;
      const accZ = -pullK * (tiltZ - targetTiltZ) - pullC * velZ;
      const accY = -(dragging ? kSquash * 1.5 : kSquash) * (squashY - targetSquashY)
        - (dragging ? Math.max(cSquash * 1.9, 14.5) : cSquash) * velSquashY;

      velX += accX * h;
      velZ += accZ * h;
      velSquashY += accY * h;

      tiltX = THREE.MathUtils.clamp(tiltX + velX * h, -1.05, 1.05);
      tiltZ = THREE.MathUtils.clamp(tiltZ + velZ * h, -1.05, 1.05);
      squashY = THREE.MathUtils.clamp(squashY + velSquashY * h, -0.3, 0.24);
      lastAccX = accX;
      lastAccZ = accZ;
    }

    const waveDecay = Math.exp(-0.68 * cTilt * clampedDt);
    waveAmpX *= waveDecay;
    waveAmpZ *= waveDecay;
    wavePhase += clampedDt * Math.sqrt(kTilt) * 1.15;

    for (let i = 0; i < 2; i++) {
      if (uniforms.uImpactAmp.value[i] > 0.0005) {
        uniforms.uImpactTime.value[i] += clampedDt;
        if (uniforms.uImpactTime.value[i] > 1.8) {
          uniforms.uImpactAmp.value[i] = 0;
        }
      }
    }

    uniforms.uTilt.value.set(tiltX, tiltZ);
    uniforms.uTiltVel.value.set(velX, velZ);
    uniforms.uSquashY.value = squashY;
    uniforms.uWaveAmp.value.set(waveAmpX, waveAmpZ);
    uniforms.uWavePhase.value = wavePhase;

    state.tiltX = tiltX;
    state.tiltZ = tiltZ;
    state.squashY = squashY;
    state.velX = velX;
    state.velZ = velZ;
    state.accelX = lastAccX;
    state.accelZ = lastAccZ;
    state.energy = Math.hypot(velX, velZ) * 0.22 + Math.abs(velSquashY) * 0.35 + Math.hypot(tiltX, tiltZ) * 0.5;
    state.time = uniforms.uTime.value;
  }

  return {
    mesh,
    material,
    uniforms,
    sharedDepthMaterial,
    state,
    applyDeform,
    evalDeformWorld,
    setDragTarget,
    releaseDrag,
    addImpulse,
    triggerImpact,
    triggerShake,
    applyFlavor,
    reset,
    update,
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
      sharedDepthMaterial.dispose();
    },
  };
}
