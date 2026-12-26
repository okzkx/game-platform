/**
 * L0 原创 GLSL 有向距离场（SDF）原语库、极坐标算子与包围球解析求交（#version 300 es）
 * 职责边界：提供完整 9 项数学原语/操作符（sdSphere / sdCapsule / sdTorusXY / sdEllipsoid /
 * sdRoundedCone / sdBox / smin / opRot2D / opPolarRepeat）及 raySphere，零外部依赖。
 */

export const GLSL_PRIMITIVES = /* glsl */ `
const float PI = 3.14159265359;
const float TAU = 6.28318530718;

/** 标准列主序 2D 逆时针点旋转矩阵（对 SDF 采样点乘 opRot2D(-a) 即逆时针旋转实体 +a） */
mat2 opRot2D(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

/** 极坐标 C_n 对称折叠（原点零向量安全，避免 atan(0,0) 未定义 NaN） */
vec2 opPolarRepeat(vec2 p, float sectors) {
  float an = TAU / sectors;
  float a = ((dot(p, p) > 1e-12) ? atan(p.y, p.x) : 0.0) + an * 0.5;
  float id = floor(a / an);
  float c = id * an;
  float cs = cos(c);
  float sn = sin(c);
  return vec2(cs * p.x + sn * p.y, -sn * p.x + cs * p.y);
}

float sdSphere(vec3 p, float r) {
  return length(p) - r;
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  float denom = max(dot(ba, ba), 1e-6);
  float h = clamp(dot(pa, ba) / denom, 0.0, 1.0);
  return length(pa - ba * h) - r;
}

/** 轻量无分支缓变锥胶囊（适用于斜率 < 0.2 的肢体、颈翼与趾骨，保持 100% 流畅编译与 60 FPS） */
float sdTaperCap(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h) - mix(r1, r2, h);
}

/** 位于 XY 平面、轴线沿 Z 轴的圆环（适配单车前后轮外胎与抛光轮圈） */
float sdTorusXY(vec3 p, vec2 t) {
  vec2 q = vec2(length(p.xy) - t.x, p.z);
  return length(q) - t.y;
}

float sdEllipsoid(vec3 p, vec3 r) {
  vec3 invR = 1.0 / max(r, vec3(1e-4));
  float k0 = length(p * invR);
  float k1 = length(p * invR * invR);
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}

/** 精确锥台圆角胶囊（单一返回口，减少 HLSL FXC 多分支谓词展开开销） */
float sdRoundedCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a;
  float l2 = max(dot(ba, ba), 1e-6);
  float rr = r1 - r2;
  float a2 = max(l2 - rr * rr, 1e-5);
  float il2 = 1.0 / l2;

  vec3 pa = p - a;
  float y = dot(pa, ba);
  float z = y - l2;
  vec3 xVec = pa * l2 - ba * y;
  float x2 = dot(xVec, xVec);
  float y2 = y * y * l2;
  float z2 = z * z * l2;

  float k = sign(rr) * rr * rr * x2;
  float d = (sqrt(max(0.0, x2 * a2 * il2)) + y * rr) * il2 - r1;
  if (sign(z) * a2 * z2 > k) {
    d = sqrt(max(0.0, x2 + z2)) * il2 - r2;
  } else if (sign(y) * a2 * y2 < k) {
    d = sqrt(max(0.0, x2 + y2)) * il2 - r1;
  }
  return d;
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

/** 多项式二次平滑并集（仅用于鹈鹕有机体衔接，严控 k <= 0.08 防机械糊边） */
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / max(k, 1e-5);
  return min(a, b) - h * h * k * 0.25;
}

/** 硬并集带材质 ID（机械零件与车鸟接触面一律用此函数保锐利硬边与材质分离） */
vec2 opU(vec2 a, vec2 b) {
  return (a.x < b.x) ? a : b;
}

/** 射线与包围球解析求交：未命中返回 vec2(-1.0)，用于 0–1 步背景剪枝 */
vec2 raySphere(vec3 ro, vec3 rd, vec3 center, float radius) {
  vec3 oc = ro - center;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - radius * radius;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(max(0.0, h));
  return vec2(-b - h, -b + h);
}
`;
