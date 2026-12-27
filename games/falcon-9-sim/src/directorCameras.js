/**
 * L3 五导演机位路由、浮动渲染原点对齐、二级 Layer 2 3D 画中画相机与纯自写自由轨道相机
 * 职责边界：将 Float64 物理坐标平移至相机附近浮动渲染原点根除高空 Float32 抖动；
 * 严格落实 5 导演机位焦段、音浪与 Max-Q 气动震颤、窄屏底部避让上抬及 5 号自由轨道阻尼交互。
 */
import * as THREE from 'three';
import { CAMERA_PRESETS, ROCKET_DIMS, SITE_COORDS, clamp, expDampFactor, lerp, smoothstep } from './f9Constants.js';

export function createDirectorCameras() {
  const mainCamera = new THREE.PerspectiveCamera(42, 16 / 9, 0.35, 2200000);
  const pipCamera = new THREE.PerspectiveCamera(44, 248 / 146, 0.4, 2200000);
  pipCamera.layers.set(2);

  let activeCamId = 1;
  let aspect = 16 / 9;
  let isNarrow = false;
  let cameraOverride = null;

  // 浮动渲染原点（Float64 米制世界坐标）
  const origin64 = { x: 0, y: 0, z: 0 };

  // 5 号自由轨道相机球坐标与目标阻尼态（纯 Three.js 自写，零 three/addons）
  const orbit = {
    azimuth: 0.62,
    elevation: 0.22,
    radius: 112.0,
    targetAzimuth: 0.62,
    targetElevation: 0.22,
    targetRadius: 112.0,
    idleSec: 0,
  };

  // 平滑相机局部缓存（在当前浮动原点下的平滑位置与注视点）
  const desiredPos = new THREE.Vector3(88, 12, 82);
  const desiredLook = new THREE.Vector3(0, 38, 0);
  const smoothPos = new THREE.Vector3(88, 12, 82);
  const smoothLook = new THREE.Vector3(0, 38, 0);
  let needSnap = true;

  const _qS1 = new THREE.Quaternion();
  const _qS2 = new THREE.Quaternion();
  const _vLocal = new THREE.Vector3();
  const _vSide = new THREE.Vector3();
  const _vFwd = new THREE.Vector3();
  const _vUp = new THREE.Vector3();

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

  function setOrbitAngles(azimuth, elevation, radius) {
    orbit.azimuth = orbit.targetAzimuth = azimuth;
    orbit.elevation = orbit.targetElevation = clamp(elevation, -0.48, 1.22);
    if (typeof radius === 'number') {
      orbit.radius = orbit.targetRadius = clamp(radius, 24.0, 520.0);
    }
    orbit.idleSec = 0;
  }

  function setCameraOverride(override) {
    cameraOverride = override || null;
    needSnap = true;
  }

  function snapImmediate() {
    needSnap = true;
  }

  /** 根据当前任务快照、时间与机位模式计算浮动原点、主相机位姿与二级画中画位姿 */
  function update(snap, dt, timeSec, isPaused) {
    // 1. 选定浮动渲染原点：始终锚定一级主体中心（避免 120km 处 Float32 顶点抖动）
    origin64.x = snap.s1Pos.x;
    origin64.y = snap.s1Pos.y;
    origin64.z = snap.s1Pos.z;

    _qS1.set(snap.s1Quat[0], snap.s1Quat[1], snap.s1Quat[2], snap.s1Quat[3]);
    _qS2.set(snap.s2Quat[0], snap.s2Quat[1], snap.s2Quat[2], snap.s2Quat[3]);

    // 验收覆盖机位直接精准落位（仅 ?autotest=1 使用）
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
      mainCamera.fov = cameraOverride.fov || 42;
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

    // 窄屏底部遥测占高更大，适当抬高取景重心确保主体与甲板 X 靶心零遮挡
    const narrowLiftY = isNarrow ? 5.2 : 0.0;

    if (activeCamId === 1) {
      // 机位 1：LC-39A 发射台低仰角（FOV 42°），箭体略偏左构图、Strongback 在侧后方，留 >=65% 晴空
      if (altM < 1800 && !snap.separated) {
        const padRelX = -origin64.x;
        const padRelY = -origin64.y;
        const padRelZ = -origin64.z;
        desiredPos.set(padRelX + 86.0, padRelY + 11.5, padRelZ + 76.0);
        // 机位注视箭体中部偏上，窄屏再上抬视野留足底部呼吸带
        desiredLook.set(4.5, 36.0 - narrowLiftY, 0.0);
      } else {
        // 升空 1.8km 后转为宏伟斜后方跟拍视角
        desiredPos.set(-72.0, -18.0, 96.0);
        desiredLook.set(0.0, 22.0 - narrowLiftY, 0.0);
      }
      // 发射台点火近场音浪震颤
      if (!isPaused && snap.s1Throttle > 0.1 && altM < 450) {
        const shake = (1.0 - altM / 450) * snap.s1Throttle * 0.34;
        desiredPos.x += Math.sin(timeSec * 67.0) * shake;
        desiredPos.y += Math.cos(timeSec * 83.0) * shake * 0.75;
      }
    } else if (activeCamId === 2) {
      // 机位 2：长焦地面媒体追踪镜头（FOV 24° + Max-Q 气动与音浪距离震颤）
      const distFactor = clamp(1.0 + altM * 0.00004, 1.0, 1.65);
      desiredPos.set(-145.0 * distFactor, -22.0, 210.0 * distFactor);
      desiredLook.set(0.0, 26.0 - narrowLiftY, 0.0);
      if (!isPaused) {
        const rumble = (snap.s1Throttle * 0.42 * (1 - smoothstep(0, 25000, altM)) + snap.vaporConeMix * 0.85);
        desiredLook.x += Math.sin(timeSec * 92.0) * rumble;
        desiredLook.y += Math.cos(timeSec * 114.0) * rumble;
      }
    } else if (activeCamId === 3) {
      // 机位 3：箭体工程相机（绑定一级上部侧壁 FOV 58° 俯瞰远去海岸与蔚蓝地球弧线）
      _vLocal.set(2.9, 43.5, 2.3).applyQuaternion(_qS1);
      desiredPos.copy(_vLocal);
      // 沿箭体轴线向下俯瞰发动机舱、海岸线及高空分离时的二级与地球弧线
      _vUp.set(0, 1, 0).applyQuaternion(_qS1);
      _vSide.set(0.28, -1.0, 0.14).normalize().applyQuaternion(_qS1);
      desiredLook.copy(desiredPos).addScaledVector(_vSide, 36.0);
      // 分离且翻转进入高空后，微抬视角兼顾地球荧光蓝弧线与下方助推器
      if (snap.separated && snap.missionTime < 44.0) {
        _vFwd.set(snap.s2Pos.x - origin64.x, snap.s2Pos.y - origin64.y, snap.s2Pos.z - origin64.z);
        desiredLook.lerp(_vFwd, 0.35);
      }
      targetFov = 58;
    } else if (activeCamId === 4) {
      // 机位 4：一级回收专用追踪（高空跟拍翻转/格栅舵；距 ASDS < 700m 切甲板边缘仰拍 X 靶心与展腿）
      if (snap.separated && aglAsds < 700.0) {
        const asdsRelX = SITE_COORDS.asdsX - origin64.x;
        const asdsRelY = SITE_COORDS.asdsDeckY - origin64.y;
        const asdsRelZ = SITE_COORDS.asdsZ - origin64.z;
        desiredPos.set(asdsRelX + 42.0, asdsRelY + 11.5, asdsRelZ + 74.0);
        // 让甲板 X 靶心位于画面下三分线，助推器位于中央偏上；窄屏再微抬防底栏遮挡
        const focusY = lerp(asdsRelY + 26.0, 22.0, smoothstep(50.0, 520.0, aglAsds));
        desiredLook.set(asdsRelX * 0.65, focusY + (isNarrow ? 5.5 : 0.0), asdsRelZ * 0.65);
        targetFov = 40;
      } else {
        // 翻转与 Entry Burn 期间在助推器斜侧上方拍出格栅舵、RCS 脉冲与下方蔚蓝地球/海面
        desiredPos.set(42.0, 52.0, 68.0);
        desiredLook.set(0.0, 22.0 - narrowLiftY * 0.5, 0.0);
        targetFov = 42;
      }
    } else {
      // 机位 5：纯自写阻尼自由轨道环绕（空闲 3s 后 4°/s 缓转，暂停态仍响应拖拽缩放）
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
      const centerY = snap.separated ? 22.0 : 34.0;
      desiredLook.set(0.0, centerY - narrowLiftY * 0.6, 0.0);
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

    if (Math.abs(mainCamera.fov - targetFov) > 0.02) {
      mainCamera.fov = lerp(mainCamera.fov, targetFov, Math.min(1, followAlpha * 1.4));
      mainCamera.updateProjectionMatrix();
    }
    mainCamera.position.copy(smoothPos);
    mainCamera.up.set(0, 1, 0);
    mainCamera.lookAt(smoothLook);

    updatePipCamera(snap, timeSec);
    return origin64;
  }

  /** 更新二级 Layer 2 3D 画中画相机（在分离后直拍 MVac 红热喷管、紫青大羽流与地球弧线） */
  function updatePipCamera(snap, timeSec) {
    const s2RelX = snap.s2Pos.x - origin64.x;
    const s2RelY = snap.s2Pos.y - origin64.y;
    const s2RelZ = snap.s2Pos.z - origin64.z;
    const sway = Math.sin(timeSec * 0.25) * 4.0;
    pipCamera.position.set(s2RelX - 19.0, s2RelY - 12.0, s2RelZ + 28.0 + sway);
    pipCamera.lookAt(s2RelX + 4.0, s2RelY + 3.0, s2RelZ);
  }

  /** 计算二级画中画在 WebGL 坐标系（左下原点像素）下的 Scissor 矩形 */
  function getPipConfig(snap, canvasWidth, canvasHeight) {
    const show = snap.separated && activeCamId === 4 && !cameraOverride;
    if (!show) return { enabled: false, camera: pipCamera, rect: null };
    const w = canvasWidth <= 720 ? 146 : 248;
    const h = canvasWidth <= 720 ? 88 : 146;
    const marginR = canvasWidth <= 720 ? 10 : 16;
    const marginT = canvasWidth <= 720 ? 96 : 72;
    const x = Math.max(0, canvasWidth - w - marginR);
    const y = Math.max(0, canvasHeight - h - marginT);
    pipCamera.aspect = w / h;
    pipCamera.updateProjectionMatrix();
    return { enabled: true, camera: pipCamera, rect: { x, y, w, h } };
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
    setOrbitAngles,
    setCameraOverride,
    snapImmediate,
    update,
    getPipConfig,
  };
}
