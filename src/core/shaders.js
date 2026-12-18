/**
 * HD-2D 渲染着色器集合（GLSL ES 3.00）。
 *  - lit     : 地面 / 建筑 / 道具（顶点色 rgb 染色，a 为自发光系数）
 *  - water   : 水面（流动噪声、深浅渐变、岸线泡沫、高光、点光反射）
 *  - cutout  : 角色 / 树木 / 粒子贴片（Alpha 裁切，参与深度写入）
 *  - quad    : 阴影 / 落叶 / 雾气（预乘 Alpha）与 辉光 / 火焰（加色）
 *  - 后处理  : bright → blur(separable) → composite（泛光 + 移轴模糊 + 调色 + 暗角 + 颗粒）
 */

const LIGHT_LIB = /* glsl */ `
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmb;
uniform vec3 uGroundAmb;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec4 uLights[12];
uniform vec3 uLightCol[12];
uniform int uLightCount;
uniform float uGraybox;

vec3 pointLightAt(vec3 world, vec3 n) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    if (i >= uLightCount) break;
    vec3 d = uLights[i].xyz - world;
    float dist = length(d);
    float att = clamp(1.0 - dist / max(uLights[i].w, 0.001), 0.0, 1.0);
    att *= att;
    float nl = max(dot(n, d / max(dist, 0.001)), 0.0) * 0.72 + 0.28;
    acc += uLightCol[i] * att * nl;
  }
  return acc;
}
`;

export const LIT_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aColor;
uniform mat4 uProj;
uniform mat4 uView;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out vec4 vColor;
out float vDist;
void main() {
  vWorld = aPos;
  vNormal = aNormal;
  vUV = aUV;
  vColor = aColor;
  vec4 vp = uView * vec4(aPos, 1.0);
  vDist = -vp.z;
  gl_Position = uProj * vp;
}
`;

export const LIT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUV;
in vec4 vColor;
in float vDist;
uniform sampler2D uTex;
uniform vec3 uTint;
out vec4 outColor;
${LIGHT_LIB}
void main() {
  vec4 t = texture(uTex, vUV);
  if (t.a < 0.42) discard;
  vec3 N = normalize(vNormal);
  if (uGraybox > 0.5) {
    vec3 an = abs(N);
    vec2 cell = floor(vWorld.xz * 0.5) + vec2(floor(vWorld.y * 1.111) * 17.0, 0.0);
    float ck = mod(cell.x + cell.y + floor(vWorld.y * 1.111), 2.0);
    vec3 base = mix(vec3(0.60, 0.62, 0.64), vec3(0.74, 0.76, 0.78), ck);
    if (an.y > 0.6) base = mix(vec3(0.52, 0.54, 0.56), vec3(0.66, 0.68, 0.70), ck);
    else if (an.z > 0.6) base = mix(vec3(0.46, 0.48, 0.52), vec3(0.58, 0.60, 0.64), ck);
    else if (an.x > 0.6) base = mix(vec3(0.42, 0.44, 0.48), vec3(0.54, 0.56, 0.60), ck);
    float ndl = max(dot(N, uSunDir), 0.0);
    vec3 col = base * (0.55 + 0.65 * ndl + pointLightAt(vWorld, N) * 0.5);
    float fog = 1.0 - exp(-vDist * uFogDensity * 0.6);
    outColor = vec4(mix(col, vec3(0.62, 0.66, 0.72), clamp(fog, 0.0, 0.5)), 1.0);
    return;
  }
  vec3 albedo = t.rgb * vColor.rgb;
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 amb = mix(uGroundAmb, uSkyAmb, N.y * 0.5 + 0.5);
  vec3 light = amb + uSunColor * ndl + pointLightAt(vWorld, N);
  // 天空方向的柔和高光（屋顶瓦面 / 石板微反光）
  vec3 V = normalize(uCamPos - vWorld);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.16;
  float em = clamp(vColor.a, 0.0, 1.0);
  vec3 col = albedo * light * (1.0 - em) + albedo * em * 1.42 + uSunColor * spec * (1.0 - em);
  // 屋檐 / 墙体脚下的接触阴影近似：越接近地面越暗（仅对非发光面）
  float ao = smoothstep(0.0, 0.55, N.y) * 0.0 + 1.0;
  col *= ao;
  col *= uTint;
  float fog = 1.0 - exp(-max(vDist - 6.0, 0.0) * uFogDensity);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.88));
  outColor = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------------------
// 水面
// ---------------------------------------------------------------------------
export const WATER_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in float aShore;
uniform mat4 uProj;
uniform mat4 uView;
out vec3 vWorld;
out vec2 vUV;
out float vShore;
out float vDist;
void main() {
  vWorld = aPos;
  vUV = aUV;
  vShore = aShore;
  vec4 vp = uView * vec4(aPos, 1.0);
  vDist = -vp.z;
  gl_Position = uProj * vp;
}
`;

export const WATER_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec2 vUV;
in float vShore;
in float vDist;
uniform sampler2D uNoise;
uniform vec3 uTint;
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec2 uFlow;
uniform float uSpeed;
uniform float uGlint;
out vec4 outColor;
${LIGHT_LIB}
void main() {
  if (uGraybox > 0.5) {
    vec2 cell = floor(vWorld.xz * 1.0);
    float ck = mod(cell.x + cell.y, 2.0);
    vec3 base = mix(vec3(0.30, 0.48, 0.62), vec3(0.38, 0.58, 0.72), ck);
    outColor = vec4(base, 0.92);
    return;
  }
  vec3 N0 = normalize(vec3(0.0, 1.0, 0.0));
  vec2 flow = uFlow * uTime * uSpeed;
  vec2 uv1 = vUV * 0.22 + flow * 0.22;
  vec2 uv2 = vUV * 0.41 - flow * 0.17 + vec2(0.37, 0.11);
  vec3 n1 = texture(uNoise, uv1).rgb;
  vec3 n2 = texture(uNoise, uv2 + n1.rg * 0.06).rgb;
  vec3 n3 = texture(uNoise, vUV * 0.9 + flow * 0.5 + vec2(0.13, 0.57)).rgb;

  float d = clamp(vShore * 0.82 + (n1.b - 0.5) * 0.32 + (n2.b - 0.5) * 0.16, 0.0, 1.0);
  vec3 base = mix(uShallow, uDeep, smoothstep(0.18, 0.92, d));

  // 岸边泡沫：离岸越近越亮，被噪声打散
  float edge = smoothstep(0.30, 0.02, vShore);
  float foamMask = edge * smoothstep(0.28, 0.72, n2.r * 0.65 + n3.g * 0.55);
  float foamRim = smoothstep(0.12, 0.0, vShore) * (0.55 + 0.45 * n2.g);
  float streak = smoothstep(0.60, 0.86, n1.g * 0.7 + n2.b * 0.5) * (0.25 + 0.5 * vShore);
  float foamAmt = clamp(foamMask * 0.85 + foamRim * 0.7 + streak * 0.35, 0.0, 1.0);

  // 水面法线扰动 + 高光
  vec3 N = normalize(vec3((n1.r - 0.5) * 0.55 + (n2.r - 0.5) * 0.35, 1.0, (n1.g - 0.5) * 0.55 + (n2.g - 0.5) * 0.35));
  vec3 V = normalize(uCamPos - vWorld);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 90.0) * 1.5 * uGlint;
  float glints = pow(max(n3.b * 1.7 - 0.78, 0.0), 2.0) * 3.2 * uGlint;

  vec3 col = base;
  col = mix(col, uFoam, foamAmt);
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 light = mix(uGroundAmb, uSkyAmb, 0.8) + uSunColor * (0.35 + 0.45 * ndl);
  col *= light;
  col += pointLightAt(vWorld, N0) * base * 0.55;
  col += (uSunColor * 0.9 + vec3(0.35)) * (spec + glints * 0.35);
  col *= uTint;
  col += vec3(0.04, 0.07, 0.08) * smoothstep(0.0, 1.0, vUV.y); // 极弱的环境青
  float fog = 1.0 - exp(-max(vDist - 6.0, 0.0) * uFogDensity);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.9));
  float alpha = mix(0.80, 0.955, smoothstep(0.1, 0.8, d));
  alpha = mix(alpha, 0.98, foamAmt * 0.7);
  outColor = vec4(col, alpha);
}
`;

// ---------------------------------------------------------------------------
// 精灵（Alpha 裁切，参与深度写入）
// ---------------------------------------------------------------------------
export const CUTOUT_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in vec4 aColor;
uniform mat4 uProj;
uniform mat4 uView;
out vec2 vUV;
out vec4 vColor;
out float vWorldY;
out float vDist;
void main() {
  vUV = aUV;
  vColor = aColor;
  vWorldY = aPos.y;
  vec4 vp = uView * vec4(aPos, 1.0);
  vDist = -vp.z;
  gl_Position = uProj * vp;
}
`;

export const CUTOUT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
in vec4 vColor;
in float vWorldY;
in float vDist;
uniform sampler2D uTex;
uniform vec3 uTint;
uniform vec3 uSpriteLight; // 环境 + 太阳综合后的整体受光
uniform float uTime;
out vec4 outColor;
${LIGHT_LIB}
void main() {
  vec4 t = texture(uTex, vUV);
  if (t.a < 0.5) discard;
  if (uGraybox > 0.5) {
    vec3 g = vec3(0.82, 0.62, 0.58) * (0.72 + 0.28 * clamp(vColor.r, 0.0, 1.3));
    float fog = 1.0 - exp(-max(vDist - 6.0, 0.0) * uFogDensity * 0.6);
    outColor = vec4(mix(g, vec3(0.62, 0.66, 0.72), clamp(fog, 0.0, 0.4)), 1.0);
    return;
  }
  vec3 col = t.rgb * vColor.rgb * uSpriteLight;
  // 自发光通道（vColor.a）：火焰 / 法阵等不吃环境光
  float em = clamp(vColor.a, 0.0, 1.0);
  col = mix(col, t.rgb * vColor.rgb * 1.45, em);
  col *= uTint;
  float fog = 1.0 - exp(-max(vDist - 6.0, 0.0) * uFogDensity);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.9));
  outColor = vec4(col, 1.0);
}
`;

// ---------------------------------------------------------------------------
// 四边形批次（阴影 / 雾 / 落叶 → 预乘混合；辉光 / 火焰 → 加色）
// ---------------------------------------------------------------------------
export const QUAD_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in vec4 aColor;
uniform mat4 uProj;
uniform mat4 uView;
out vec2 vUV;
out vec4 vColor;
out float vDist;
void main() {
  vUV = aUV;
  vColor = aColor;
  vec4 vp = uView * vec4(aPos, 1.0);
  vDist = -vp.z;
  gl_Position = uProj * vp;
}
`;

export const QUAD_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUV;
in vec4 vColor;
in float vDist;
uniform sampler2D uTex;
uniform float uAdditive;
uniform float uFogDensity;
uniform float uGraybox;
out vec4 outColor;
void main() {
  vec4 t = texture(uTex, vUV);
  if (uAdditive > 0.5) {
    if (uGraybox > 0.5) discard;
    float a = t.a * vColor.a;
    outColor = vec4(t.rgb * vColor.rgb * a, 1.0);
  } else {
    if (uGraybox > 0.5 && vColor.r + vColor.g + vColor.b > 1.5) discard; // 灰盒只保留阴影
    float a = t.a * vColor.a;
    outColor = vec4(t.rgb * vColor.rgb * a, a);
  }
}
`;

// ---------------------------------------------------------------------------
// 后处理
// ---------------------------------------------------------------------------
export const FS_VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const BRIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
out vec4 o;
void main() {
  vec3 c = vec3(0.0);
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  c *= 0.25;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
  o = vec4(c * contrib, 1.0);
}
`;

export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uDir;
out vec4 o;
void main() {
  vec3 s = texture(uSrc, vUv).rgb * 0.2270270270;
  s += (texture(uSrc, vUv + uDir * 1.3846153846).rgb + texture(uSrc, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
  s += (texture(uSrc, vUv + uDir * 3.2307692308).rgb + texture(uSrc, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
  o = vec4(s, 1.0);
}
`;

export const COPY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
out vec4 o;
void main() { o = vec4(texture(uSrc, vUv).rgb, 1.0); }
`;

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uTilt;
uniform vec2 uRes;
uniform float uTime;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;
uniform float uGrain;
uniform float uTiltAmount;
uniform float uTiltFocus;
uniform float uTiltBand;
uniform vec3 uLift;
uniform vec3 uGain;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uFade;       // 黑场淡入淡出 0..1（1 为全黑）
uniform float uFlash;      // 白闪 0..1
uniform vec3 uFlashColor;
uniform float uGraybox;
out vec4 o;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  float aspect = uRes.x / max(uRes.y, 1.0);
  vec2 q = vUv - 0.5;
  vec2 qa = vec2(q.x * aspect, q.y);

  // 移轴模糊（远景与近景渐虚，焦点带保持锐利）
  float dy = abs(vUv.y - uTiltFocus);
  float tm = smoothstep(uTiltBand, uTiltBand + 0.22, dy) * uTiltAmount;
  vec3 tiltCol = texture(uTilt, vUv).rgb;
  vec3 col = mix(scene, tiltCol, tm);

  // 泛光（加色，越靠边缘略微衰减）
  vec3 bloom = texture(uBloom, vUv).rgb;
  col += bloom * uBloomStrength;

  // 曝光 + 柔肩
  col *= uExposure;
  col = col / (1.0 + max(col - 0.72, 0.0) * 0.62);

  // 对比 / 饱和
  col = (col - 0.5) * uContrast + 0.5;
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, uSaturation);

  // 分离色调：暗部偏冷，高光偏暖
  float sh = 1.0 - smoothstep(0.02, 0.48, l);
  float hi = smoothstep(0.52, 1.0, l);
  col += uShadowTint * sh + uHighlightTint * hi;

  // 提升 / 增益
  col = col * uGain + uLift;

  // 暗角
  float vig = smoothstep(0.86, 0.30, length(qa * vec2(0.92, 1.0)));
  col *= mix(uVignette, 1.0, vig);

  // 细微胶片颗粒
  float g = hash(vUv * uRes + fract(uTime) * 137.0) - 0.5;
  col += g * uGrain;

  // 白闪（受击 / 雷光 / 转场）
  col = mix(col, uFlashColor, clamp(uFlash, 0.0, 1.0));

  // 淡入淡出
  col *= (1.0 - clamp(uFade, 0.0, 1.0));

  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
