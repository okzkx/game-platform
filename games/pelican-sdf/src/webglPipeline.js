/**
 * L2 原生 WebGL2 全屏单一大三角形渲染底座、编译诊断器与自适应 DPR 控制器（零外部库）
 * 职责边界：严格使用原生 WebGL2 `#version 300 es`、`gl_VertexID` 单三角形（drawCalls = 1）、
 * preserveDrawingBuffer: true 与 0.75–1.50 自适应分辨率缩放，完整支持 pagehide 全量显存销毁。
 */
import { clamp } from './kinematicsConfig.js';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;
void main() {
  // 单一覆盖全屏的大三角形，零顶点缓冲零三角网格
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

function formatShaderLog(stageName, src, log) {
  const lines = src.split('\n');
  const numbered = lines
    .map((line, idx) => `${String(idx + 1).padStart(3, ' ')} | ${line}`)
    .join('\n');
  return `[PelicanSdf ${stageName} 编译失败]\n${log}\n\n--- 着色器源码 ---\n${numbered.slice(0, 2400)}`;
}

function compileShader(gl, type, src, stageName) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error(`无法创建 ${stageName} 着色器对象`);
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(formatShaderLog(stageName, src, log));
  }
  return shader;
}

export function createWebglPipeline(canvas, fragmentSource) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    stencil: false,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  if (!gl) {
    throw new Error('当前浏览器环境不支持 WebGL2，无法运行原生 GLSL 光线步进管线。');
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC, 'Vertex Shader');
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource, 'Fragment Shader');

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('无法创建 WebGL2 Program');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.deleteProgram(program);
    throw new Error(`[PelicanSdf Program 链接失败]\n${log}`);
  }

  // 空 VAO 满足 WebGL2 Core Profile 绘制单三角形要求
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.useProgram(program);

  const uniforms = {
    uResolution: gl.getUniformLocation(program, 'uResolution'),
    uCamPos: gl.getUniformLocation(program, 'uCamPos'),
    uCamRight: gl.getUniformLocation(program, 'uCamRight'),
    uCamUp: gl.getUniformLocation(program, 'uCamUp'),
    uCamFwd: gl.getUniformLocation(program, 'uCamFwd'),
    uTanHalfFov: gl.getUniformLocation(program, 'uTanHalfFov'),
    uPrincipalShiftX: gl.getUniformLocation(program, 'uPrincipalShiftX'),
    uWheelPhase: gl.getUniformLocation(program, 'uWheelPhase'),
    uDebugMode: gl.getUniformLocation(program, 'uDebugMode'),
    uDarkTheme: gl.getUniformLocation(program, 'uDarkTheme'),
  };

  let cssWidth = Math.max(1, canvas.clientWidth || window.innerWidth);
  let cssHeight = Math.max(1, canvas.clientHeight || window.innerHeight);
  let renderScale = clamp(Math.min(window.devicePixelRatio || 1, 1.25), 0.75, 1.5);
  let smoothedFrameMs = 16.0;
  let lastScaleAdjustAt = 0;
  let lockScale = false;
  let sizeDirty = true;
  let disposed = false;

  function applyCanvasSize() {
    if (disposed) return;
    const maxAllowed = Math.min(window.devicePixelRatio || 1, 2.0);
    const effScale = clamp(renderScale, 0.75, Math.min(1.5, Math.max(1.0, maxAllowed)));
    const w = Math.max(2, Math.round(cssWidth * effScale));
    const h = Math.max(2, Math.round(cssHeight * effScale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    sizeDirty = false;
  }

  function resize(w, h) {
    cssWidth = Math.max(1, Math.round(w));
    cssHeight = Math.max(1, Math.round(h));
    sizeDirty = true;
  }

  /** 自适应 DPR 稳帧（仅标记 sizeDirty，统一在下次绘制前改画布尺寸，杜绝绘后清屏黑闪） */
  function reportFrameTiming(frameMs, nowMs) {
    if (lockScale || disposed) return;
    smoothedFrameMs = smoothedFrameMs * 0.88 + clamp(frameMs, 2, 100) * 0.12;
    if (nowMs - lastScaleAdjustAt < 400) return;
    const maxScale = Math.min(1.5, Math.max(1.0, Math.min(window.devicePixelRatio || 1, 2.0)));
    if (smoothedFrameMs > 18.5 && renderScale > 0.751) {
      renderScale = Math.max(0.75, +(renderScale - 0.1).toFixed(2));
      lastScaleAdjustAt = nowMs;
      sizeDirty = true;
    } else if (smoothedFrameMs < 13.5 && renderScale < maxScale - 0.02) {
      renderScale = Math.min(maxScale, +(renderScale + 0.05).toFixed(2));
      lastScaleAdjustAt = nowMs;
      sizeDirty = true;
    }
  }

  function setFixedScaleForCapture(scale) {
    lockScale = scale !== null;
    if (typeof scale === 'number') {
      renderScale = clamp(scale, 0.75, 1.5);
      sizeDirty = true;
    }
  }

  function render(state) {
    if (disposed) return;
    if (sizeDirty) applyCanvasSize();
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.uniform2f(uniforms.uResolution, canvas.width, canvas.height);
    gl.uniform3f(uniforms.uCamPos, state.camPos[0], state.camPos[1], state.camPos[2]);
    gl.uniform3f(uniforms.uCamRight, state.camRight[0], state.camRight[1], state.camRight[2]);
    gl.uniform3f(uniforms.uCamUp, state.camUp[0], state.camUp[1], state.camUp[2]);
    gl.uniform3f(uniforms.uCamFwd, state.camFwd[0], state.camFwd[1], state.camFwd[2]);
    gl.uniform1f(uniforms.uTanHalfFov, state.tanHalfFov);
    gl.uniform1f(uniforms.uPrincipalShiftX, state.principalShiftX);
    gl.uniform1f(uniforms.uWheelPhase, state.wheelPhase);
    gl.uniform1i(uniforms.uDebugMode, state.debugMode);
    gl.uniform1f(uniforms.uDarkTheme, state.darkTheme);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    gl.bindVertexArray(null);
    gl.useProgram(null);
    if (vao) gl.deleteVertexArray(vao);
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
  }

  applyCanvasSize();

  return {
    gl,
    resize,
    reportFrameTiming,
    setFixedScaleForCapture,
    render,
    getMetrics: () => ({
      width: canvas.width,
      height: canvas.height,
      cssWidth,
      cssHeight,
      renderScale,
    }),
    dispose,
  };
}
