// L1 软体物理与果冻着色层：离线高细分圆角立方体与物理透射果冻载体

import * as THREE from 'three';

export const JELLY_DIM = Object.freeze({
  w: 6.0,
  h: 2.4,
  d: 6.0,
  r: 0.36,
});

// 离线生成高细分圆角立方体几何，替代外部 RoundedBoxGeometry；底面精确落于 y = 0
export function createRoundedBoxGeometry(
  width = JELLY_DIM.w,
  height = JELLY_DIM.h,
  depth = JELLY_DIM.d,
  radius = JELLY_DIM.r,
  segX = 40,
  segY = 20,
  segZ = 40,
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

// 创建半透明果冻方块载体（7.1.2 将接入二阶弹簧求解与世界空间共享 GLSL 形变）
export function createJellySystem(scene) {
  const geometry = createRoundedBoxGeometry();

  const uniforms = {
    uTime: { value: 0 },
    uJellyHeight: { value: JELLY_DIM.h },
    uRimColor: { value: new THREE.Color('#9ff3ff') },
    uRimStrength: { value: 0.55 },
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#bff5ee'),
    attenuationColor: new THREE.Color('#29d3c9'),
    attenuationDistance: 2.45,
    transmission: 0.88,
    ior: 1.36,
    thickness: 2.2,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
    depthWrite: false,
  });

  // 为果冻外壳注入菲涅耳次表面透光边缘增强
  material.customProgramCacheKey = () => 'gp-jelly-shell-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimColor;
uniform float uRimStrength;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float gpRim = pow( 1.0 - clamp( abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );
gl_FragColor.rgb += uRimColor * gpRim * uRimStrength * 0.45;
#include <dithering_fragment>`,
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 20;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = 'jelly-slab';
  scene.add(mesh);

  function applyFlavor(f) {
    material.color.copy(f.jellyColor);
    material.attenuationColor.copy(f.attenuationColor);
    material.attenuationDistance = f.attenuationDistance;
    material.transmission = f.transmission;
    material.roughness = f.roughness;
    uniforms.uRimColor.copy(f.rimColor);
    uniforms.uRimStrength.value = f.rimStrength;
  }

  function update(dt) {
    uniforms.uTime.value += dt;
  }

  return {
    mesh,
    material,
    uniforms,
    applyFlavor,
    update,
    dispose() {
      scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}
