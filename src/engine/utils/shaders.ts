export const GLSL_NOISE_CHUNK = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2D(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    value += amplitude * noise2D(p);
    p = rot * p * 2.02 + vec2(17.13, 31.7);
    amplitude *= 0.5;
  }
  return value;
}
`

export const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.35 },
    uGrain: { value: 0.018 },
    uFade: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uFade;
    varying vec2 vUv;

    float postHash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 color = texel.rgb;

      vec2 centered = vUv - 0.5;
      float dist = dot(centered, centered);
      float vignette = 1.0 - smoothstep(0.18, 0.88, dist) * uVignette;
      color *= vignette;

      float grain = (postHash(vUv * 1024.0 + fract(uTime * 17.3) * 100.0) - 0.5) * uGrain;
      float luma = clamp(dot(color, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
      color = max(color + grain * (0.04 + 0.96 * luma), 0.0);

      vec3 fadeBase = vec3(0.0018, 0.0021, 0.0030);
      color = mix(fadeBase, color, clamp(uFade, 0.0, 1.0));

      gl_FragColor = vec4(color, texel.a);
    }
  `,
}
