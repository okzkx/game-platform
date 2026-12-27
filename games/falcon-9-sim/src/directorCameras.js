/**
 * L3 五导演机位路由、浮动渲染原点对齐、安全区取景（主体永落 HUD 之上）与二级 Layer 2 3D 画中画相机
 * 职责边界：将 Float64 物理坐标对齐浮动渲染原点；所有机位将主体/尾焰/甲板 X 靶心稳置于 12%–72% 安全区；
 * 窄屏竖屏（412×844）自动按最小横向 FOV 42° 反推纵向 FOV，确保整箭与 ASDS 甲板零裁切零遮挡。
 */
import * as THREE from 'three';
import { CAMERA_PRESETS, SITE_COORDS, clamp, expDampFactor, lerp, smoothstep } from './f9Constants.js';

export function createDirectorCameras() {
  const mainCamera = new THREE.PerspectiveCamera(42, 16 / 9, 0.35, 2200000);
  const pipCamera = new THREE.PerspectiveCamera(42, 248 / 146, 0.4, 2200000);
  pipCamera.layers.set(2);

  let activeCamId = 1;
  let aspect = 16 / 9;
  let isNarrow = false;
  let cameraOverride = null;

  const origin64 = { x: 0, y: 0, z: 0 };

  // 5 号纯自写球坐标自由轨道相机
  const orbit = {
    azimuth: 0.62,
    elevation: 0.24,
    radius: 112.0,
    targetAzimuth: 0.62,
    targetElevation: 0.24,
    targetRadius: 112.0,
    idleSec: 0,
  };

  const desiredPos = new THREE.Vector3(80, 14, 62);
  const desiredLook = new THREE.Vector3(0, 26, 0);
  const smoothPos = new THREE.Vector3(80, 14, 62);
  const smoothLook = new THREE.Vector3(0, 26, 0);
  let needSnap = true;

  const _qS1 = new THREE.Quaternion();
  const _vLocal = new THREE.Vector3();
  const _vSide = new THREE.Vector3();
  const _vFwd = new THREE.Vector3();

  /** 竖屏模式下根据横向最小视野反推纵向 FOV，避免 412×844 画面左右/上下严重裁切 */
  function computeResponsiveFov(baseVerticalFov) {
    if (aspect >= 0.9) return baseVerticalFov;
    const minHorizRad = (42 * Math.PI) / 180;
    const neededVertRad = 2 * Math.atan(Math.tan(minHorizRad * 0.5) / Math.max(0.32, aspect));
    return clamp((neededVertRad * 180) / Math.PI, baseVerticalFov, 74);
  }

  function setActiveCamera(camId) {
    const id = clamp(Math.round(Number(camId) || 1), 1, 5);
    if (id !== activeCamId) {
      activeCamId = id;
      needSnap = true;
    }
    return activeCamId;
  }

  function setAspect(width, height) {
    aspect = Math.max(0.2, width / Math.max(1, height));
    isNarrow = width <= 720;
    mainCamera.aspect = aspect;
    mainCamera.updateProjectionMatrix();
  }

  function dragOrbit(dxPx, dyPx) {
    orbit.targetAzimuth -= dxPx * 0.0065;
    orbit.targetElevation = clamp(orbit.targetElevation + dyPx * 0.0055, -0.48, 1.22);
    orbit.idleSec = 0;
  }

  function zoomOrbit(deltaY) {
    const factor = deltaY > 0 ? 1.12 : 0.89;
    orbit.targetRadius = clamp(orbit.targetRadius * factor, 24.0, 520.0);
    orbit.idleSec = 0;
  }

  function setCameraOverride(override) {
    cameraOverride = override || null;
    needSnap = true;
  }

  function snapImmediate() {
    needSnap = true;
  }

  function update(snap, dt, timeSec, isPaused) {
    origin64.x = snap.s1Pos.x;
    origin64.y = snap.s1Pos.y;
    origin64.z = snap.s1Pos.z;

    _qS1.set(snap.s1Quat[0], snap.s1Quat[1], snap.s1Quat[2], snap.s1Quat[3]);

    if (cameraOverride) {
      if (cameraOverride.anchor === 'stage2') {
        origin64.x = snap.s2Pos.x;
        origin64.y = snap.s2Pos.y;
        origin64.z = snap.s2Pos.z;
      } else if (cameraOverride.anchor === 'asds') {
        origin64.x = SITE_COORDS.asdsX;
        origin64.y = SITE_COORDS.asdsDeckY;
        origin64.z = SITE_COORDS.asdsZ;
      }
      mainCamera.fov = computeResponsiveFov(cameraOverride.fov || 42);
      mainCamera.position.set(cameraOverride.pos[0], cameraOverride.pos[1], cameraOverride.pos[2]);
      mainCamera.up.set(0, 1, 0);
      mainCamera.lookAt(cameraOverride.look[0], cameraOverride.look[1], cameraOverride.look[2]);
      mainCamera.updateProjectionMatrix();
      updatePipCamera(snap, timeSec);
      return origin64;
    }

    const preset = CAMERA_PRESETS[activeCamId - 1] || CAMERA_PRESETS[0];
    let targetFov = preset.fov;
    const altM = Math.max(0, snap.s1Pos.y - SITE_COORDS.padDeckY);
    const aglAsds = Math.max(0, snap.s1Pos.y - SITE_COORDS.asdsDeckY);

    if (activeCamId === 1) {
      // 机位 1：LC-39A 无遮挡低仰角，完整收录 70m 鼻锥顶至导流槽与离架 30m 尾焰于 12%–74% 安全区
      if (altM < 1800 && !snap.separated) {
        const padRelX = -origin64.x;
        const padRelY = -origin64.y;
        const padRelZ = -origin64.z;
        desiredPos.set(padRelX + 112.0, padRelY + 24.0, padRelZ + 92.0);
        desiredLook.set(0.0, Math.max(padRelY + 34.0, 22.0), 0.0);
      } else {
        desiredPos.set(-86.0, -14.0, 114.0);
        desiredLook.set(0.0, 18.0, 0.0);
      }
      if (!isPaused && snap.s1Throttle > 0.1 && altM < 450) {
        const shake = (1.0 - altM / 450) * snap.s1Throttle * 0.28;
        desiredPos.x += Math.sin(timeSec * 67.0) * shake;
        desiredPos.y += Math.cos(timeSec * 83.0) * shake * 0.7;
      }
    } else if (activeCamId === 2) {
      // 机位 2：长焦地面媒体追踪（带距离与 Max-Q 震颤，完整保留全箭+马赫环尾焰）
      const distFactor = clamp(1.0 + altM * 0.000035, 1.0, 1.55);
      desiredPos.set(-132.0 * distFactor, -16.0, 198.0 * distFactor);
      desiredLook.set(0.0, 16.0, 0.0);
      if (!isPaused) {
        const rumble = snap.s1Throttle * 0.36 * (1 - smoothstep(0, 25000, altM)) + snap.vaporConeMix * 0.72;
        desiredLook.x += Math.sin(timeSec * 92.0) * rumble;
        desiredLook.y += Math.cos(timeSec * 114.0) * rumble;
      }
    } else if (activeCamId === 3) {
      // 机位 3：箭体工程相机（绑定一级侧壁俯瞰海岸与地球弧线）
      _vLocal.set(3.2, 43.0, 2.6).applyQuaternion(_qS1);
      desiredPos.copy(_vLocal);
      _vSide.set(0.32, -1.0, 0.16).normalize().applyQuaternion(_qS1);
      desiredLook.copy(desiredPos).addScaledVector(_vSide, 36.0);
      if (snap.separated && snap.missionTime < 44.0) {
        _vFwd.set(snap.s2Pos.x - origin64.x, snap.s2Pos.y - origin64.y, snap.s2Pos.z - origin64.z);
        desiredLook.lerp(_vFwd, 0.38);
      }
      targetFov = 58;
    } else if (activeCamId === 4) {
      // 机位 4：一级回收追踪（alt<700m 切 20° 高俯角甲板边缘机位，完整暴露发光 X 靶心与 4 条着陆腿于 HUD 之上）
      if (snap.separated && aglAsds < 700.0) {
        const asdsRelX = SITE_COORDS.asdsX - origin64.x;
        const asdsRelY = SITE_COORDS.asdsDeckY - origin64.y;
        const asdsRelZ = SITE_COORDS.asdsZ - origin64.z;
        const backScale = isNarrow ? 1.38 : 1.28;
        desiredPos.set(asdsRelX + 58.0 * backScale, asdsRelY + 42.0 * backScale, asdsRelZ + 82.0 * backScale);
        // 兼顾 47m 一级顶端格栅舵（含距甲板 26m 悬停下降阶段）与下方发光 X 靶心，完整落入安全区零顶裁
        const hoverLift = smoothstep(4.0, 48.0, aglAsds) * (isNarrow ? 8.0 : 12.0);
        const focusY = lerp(asdsRelY + (isNarrow ? 12.0 : 21.0) + hoverLift, 24.0, smoothstep(55.0, 520.0, aglAsds));
        desiredLook.set(asdsRelX * 0.72, focusY, asdsRelZ * 0.72);
        targetFov = 42;
      } else {
        // 翻转与 Entry Burn 期间顺光侧拍，清晰照亮 4 片展开钛合金格栅舵与冷氮气 RCS 纯白喷雾
        desiredPos.set(-30.0, 44.0, 46.0);
        desiredLook.set(0.0, 26.0, 0.0);
        targetFov = 44;
      }
    } else {
      if (!isPaused) {
        orbit.idleSec += dt;
        if (orbit.idleSec > 3.0) {
          orbit.targetAzimuth += dt * 0.07;
        }
      }
      const damp = needSnap ? 1.0 : expDampFactor(10.0, Math.max(dt, 0.016));
      orbit.azimuth = lerp(orbit.azimuth, orbit.targetAzimuth, damp);
      orbit.elevation = lerp(orbit.elevation, orbit.targetElevation, damp);
      orbit.radius = lerp(orbit.radius, orbit.targetRadius, damp);

      const cosE = Math.cos(orbit.elevation);
      const centerY = snap.separated ? 18.0 : 28.0;
      desiredLook.set(0.0, centerY, 0.0);
      desiredPos.set(
        Math.cos(orbit.azimuth) * cosE * orbit.radius,
        centerY + Math.sin(orbit.elevation) * orbit.radius,
        Math.sin(orbit.azimuth) * cosE * orbit.radius,
      );
      targetFov = 50;
    }

    const followAlpha = needSnap ? 1.0 : expDampFactor(activeCamId === 3 ? 16.0 : 7.5, Math.max(dt, 0.016));
    smoothPos.lerp(desiredPos, followAlpha);
    smoothLook.lerp(desiredLook, followAlpha);
    needSnap = false;

    const responsiveFov = computeResponsiveFov(targetFov);
    if (Math.abs(mainCamera.fov - responsiveFov) > 0.02) {
      mainCamera.fov = lerp(mainCamera.fov, responsiveFov, Math.min(1, followAlpha * 1.4));
      mainCamera.updateProjectionMatrix();
    }
    mainCamera.position.copy(smoothPos);
    mainCamera.up.set(0, 1, 0);
    mainCamera.lookAt(smoothLook);

    updatePipCamera(snap, timeSec);
    return origin64;
  }

  function updatePipCamera(snap, timeSec) {
    const s2RelX = snap.s2Pos.x - origin64.x;
    const s2RelY = snap.s2Pos.y - origin64.y;
    const s2RelZ = snap.s2Pos.z - origin64.z;
    const sway = Math.sin(timeSec * 0.25) * 2.4;
    // 略高于二级俯拍约 12°，让深蓝地球弧线与细蓝大气边缘自然铺在二级 MVac 与 60 片星链阵列的背景后方
    pipCamera.position.set(s2RelX - 18.0, s2RelY + 9.2, s2RelZ + 30.0 + sway);
    pipCamera.lookAt(s2RelX + 3.0, s2RelY + 1.8, s2RelZ);
  }

  function getPipConfig(snap, canvasWidth, canvasHeight, onBeforeRender, onAfterRender) {
    const show = snap.separated && activeCamId === 4 && !cameraOverride;
    if (!show) return { enabled: false, camera: pipCamera, rect: null };
    const w = canvasWidth <= 720 ? 168 : 248;
    const h = canvasWidth <= 720 ? 94 : 146;
    const marginR = canvasWidth <= 720 ? 10 : 16;
    const marginT = canvasWidth <= 720 ? 94 : 66;
    const x = Math.max(0, canvasWidth - w - marginR);
    const y = Math.max(0, canvasHeight - h - marginT);
    pipCamera.aspect = w / h;
    pipCamera.updateProjectionMatrix();
    return {
      enabled: true,
      camera: pipCamera,
      rect: { x, y, w, h },
      onBeforeRender,
      onAfterRender,
    };
  }

  return {
    mainCamera,
    pipCamera,
    origin64,
    getActiveCameraId: () => activeCamId,
    setActiveCamera,
    setAspect,
    dragOrbit,
    zoomOrbit,
    setCameraOverride,
    snapImmediate,
    update,
    getPipConfig,
  };
}
