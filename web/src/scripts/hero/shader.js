/* One full-hero fragment shader: sky, rays, sun and, under the horizon, the
   water that mirrors them (and the particle title). Colours come in as uniforms
   read from global.css. Units are CSS pixels, y points down.
   Plain WebGL1 (no Three.js): water.js feeds it one full-screen quad. */

export const VERT = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;

uniform vec2  uRes;     // hero size
uniform float uT;       // time (s)
uniform float uHz;      // horizon y
uniform float uRot;     // ray rotation (deg)
uniform float uR;       // sun radius
uniform vec2  uC;       // sun centre
uniform float uBand;    // height of the title texture band above the horizon
uniform float uTexOn;   // 1 once the title texture exists
uniform sampler2D uTex; // particle title (alpha = text)
uniform vec3  uRip[6];  // cursor ripples: x, y, age (age < 0 = unused)
uniform vec3  uSky0, uSky1, uSky2;  // sky gradient (top, middle, bottom)
uniform vec3  uPale;                // sun + gaps between rays
uniform vec3  uW0, uW1, uW2;        // water body (near -> far)

const float SLOTS = 31.0;                        // number of rays in the design
const float REFLECT_DIM = 0.72;                  // below 1 darkens the mirrored scene in the water

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }

// Sky gradient from the active theme
vec3 skyGradient(float y) {
  float t = 0.18 + 0.57 * clamp(y / uRes.y, 0.0, 1.0);
  vec3 a = uSky0;
  vec3 b = uSky1;
  vec3 c = uSky2;
  return t < 0.5 ? mix(a, b, t / 0.5) : mix(b, c, (t - 0.5) / 0.5);
}

// Everything above the horizon. p = hero pixels.
vec3 scene(vec2 p) {
  vec3 col = skyGradient(p.y);

  // Pale ray slots: SLOTS wedges around the sun, each with its own width
  vec2  q    = p - uC;
  float slot = 360.0 / SLOTS;
  float ang  = mod(degrees(atan(q.x, -q.y)) - uRot, 360.0);
  float id   = floor(ang / slot);
  float f    = (ang - id * slot) / slot;
  float w    = 0.45 + 0.20 * hash(id);
  float ray  = 1.0 - smoothstep(w - 0.02, w + 0.02, f);

  // Pale sun disc
  float sun = smoothstep(uR + 1.0, uR - 1.0, length(q));
  return mix(col, uPale, max(ray, sun));
}

// Water body: dark blue, darkest toward the viewer.
vec3 waterBody(float d) {
  vec3 near = uW0;
  vec3 mid  = uW1;
  vec3 far  = uW2;
  return d < 0.5 ? mix(near, mid, d / 0.5) : mix(mid, far, (d - 0.5) / 0.5);
}

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uRes;

  // ---- Above the horizon: draw the scene directly ----
  if (p.y < uHz) { gl_FragColor = vec4(scene(p), 1.0); return; }

  // ---- Below the horizon: water ----
  float dc = p.y - uHz;                       // distance below the horizon
  float d  = clamp(dc / (uRes.y - uHz), 0.0, 1.0);
  float t  = uT;

  // 1. Waves (perspective: frequency rises toward the horizon)
  float z = 1.0 / (d + 0.12);
  vec2  q = vec2((p.x - uRes.x * 0.5) / uRes.x * z * 7.0, z * 3.2);
  vec2 d1 = vec2( 0.80,  0.60), d2 = vec2(-0.50,  0.86);
  vec2 d3 = vec2( 0.95, -0.30), d4 = vec2(-0.90, -0.44);
  float p1 = dot(q, d1) * 1.7 + t * 1.1;
  float p2 = dot(q, d2) * 2.6 - t * 1.4;
  float p3 = dot(q, d3) * 4.1 + t * 1.9;
  float p4 = dot(q, d4) * 6.3 - t * 2.4;
  vec2  slope  = d1 * cos(p1) * 0.85 + d2 * cos(p2) * 0.78
               + d3 * cos(p3) * 0.74 + d4 * cos(p4) * 0.63;
  float height = sin(p1) * 0.5 + sin(p2) * 0.3 + sin(p3) * 0.18 + sin(p4) * 0.1;

  // 2. Cursor ripples
  for (int i = 0; i < 6; i++) {
    vec3 rp = uRip[i];
    if (rp.z >= 0.0) {
      vec2  dv  = vec2(p.x - rp.x, (p.y - rp.y) * 2.4);
      float dd  = length(dv) + 0.001;
      float env = exp(-rp.z * 0.03) * exp(-dd * 0.005)
                * (1.0 - smoothstep(rp.z * 5.0 - 10.0, rp.z * 5.0 + 40.0, dd));
      float ph  = dd * 0.2 - rp.z * 0.25;
      slope  += dv / dd * cos(ph) * env * 5.0;
      height += sin(ph) * env * 0.5;
    }
  }

  // 3. Mirror lookup, bent by the slope
  vec2 sp = vec2(p.x + slope.x * (5.0 + d * 28.0),
                 uHz - dc - 2.0 + slope.y * (1.5 + d * 9.0));
  sp.y = min(sp.y, uHz - 1.0);
  vec3 refl = scene(sp);

  // Particle title, alpha-blended on the reflection
  vec2 tu = vec2(sp.x / uRes.x, (sp.y - (uHz - uBand)) / uBand);
  if (uTexOn > 0.5 && tu.x > 0.0 && tu.x < 1.0 && tu.y > 0.0 && tu.y < 1.0) {
    vec4 title = texture2D(uTex, tu);
    refl = mix(refl, title.rgb, clamp(title.a * 1.1, 0.0, 1.0) * 0.85);
  }

  // 4. Reflection vs water colour (more mirror-like at the horizon)
  vec3 col = mix(waterBody(d), refl * REFLECT_DIM, mix(0.75, 0.32, pow(d, 0.7)));
  col *= 1.0 - height * 0.05;

  // 5. Soft horizon line
  col += vec3(0.5, 0.9, 1.0) * exp(-dc / 3.0) * 0.10;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
