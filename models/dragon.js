// models/dragon.js — "Emberwyrm", procedural dark-red dragon (Creature Rigger agent)
// 1 unit = 1 m. Body ~14 m nose-to-tail, wingspan ~22 m. +Z = facing, y=0 = ground under the feet.
// Rig: procedural joint chain (tail tip -> chest root -> neck -> head) swept into one smooth tube on the CPU each
// frame; ventral plates are a separate ribbed strip with an inner-heat shader; wings are bone chains whose
// membranes are recomputed from bone positions every frame; legs use analytic 2-bone IK so feet stay planted.
// update(t, action) is a pure function of (t, action).
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export async function build(THREE) {
  const V3 = THREE.Vector3, Q = THREE.Quaternion;
  const TAU = Math.PI * 2, PI = Math.PI;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const gauss = (x) => Math.exp(-x * x);
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hash3(x, y, z) { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
  function vnoise3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let xf = x - xi, yf = y - yi, zf = z - zi; xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf); zf = zf * zf * (3 - 2 * zf);
    const c = (a, b, d) => hash3(xi + a, yi + b, zi + d);
    const x00 = lerp(c(0, 0, 0), c(1, 0, 0), xf), x10 = lerp(c(0, 1, 0), c(1, 1, 0), xf), x01 = lerp(c(0, 0, 1), c(1, 0, 1), xf), x11 = lerp(c(0, 1, 1), c(1, 1, 1), xf);
    return lerp(lerp(x00, x10, yf), lerp(x01, x11, yf), zf);
  }
  const fbm3 = (x, y, z) => vnoise3(x, y, z) * 0.55 + vnoise3(x * 2.1, y * 2.1, z * 2.1) * 0.3 + vnoise3(x * 4.3, y * 4.3, z * 4.3) * 0.15;
  // 1D cubic through control points [[x,y],...]
  function curve1(pts) {
    const n = pts.length, m = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; return (b[1] - a[1]) / Math.max(1e-6, b[0] - a[0]);
    });
    return (x) => {
      if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
      let i = 0; while (x > pts[i + 1][0]) i++;
      const x0 = pts[i][0], x1 = pts[i + 1][0], h = x1 - x0, t = (x - x0) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
    };
  }
  const AX = new V3(1, 0, 0), AY = new V3(0, 1, 0), AZ = new V3(0, 0, 1);
  const qx = (a) => new Q().setFromAxisAngle(AX, a), qy = (a) => new Q().setFromAxisAngle(AY, a), qz = (a) => new Q().setFromAxisAngle(AZ, a);

  // =====================================================================================
  // TEXTURES (all procedural, DataTextures)
  // =====================================================================================
  function dataTex(data, w, h, srgb) {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  }
  function normalFromHeight(hgt, W, H, k) {
    const out = new Uint8Array(W * H * 4);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const L = hgt[j * W + (i - 1 + W) % W], R = hgt[j * W + (i + 1) % W], D = hgt[((j - 1 + H) % H) * W + i], U = hgt[((j + 1) % H) * W + i];
      let nx = -(R - L) * 0.5 * k, ny = -(U - D) * 0.5 * k, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const o = (j * W + i) * 4; out[o] = (nx * 0.5 + 0.5) * 255; out[o + 1] = (ny * 0.5 + 0.5) * 255; out[o + 2] = (nz * 0.5 + 0.5) * 255; out[o + 3] = 255;
    }
    return out;
  }
  // Imbricated reptile scales. Texture row j grows toward the HEAD (v up = headward). Each scale is attached at its
  // headward base and its free, keeled edge points tailward; the visible scale at a pixel is the covering one with the
  // largest b (distance from its base) => headward scales overlap tailward ones, seamless in both directions.
  function makeScaleTex(W, H, C, R, seed) {
    const rnd = mulberry32(seed), cw = W / C, ch = H / R, len = ch * 2.15, hw = cw * 0.6;
    const sc = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++)
      sc.push({ cx: (c + (r & 1) * 0.5) * cw + (rnd() - 0.5) * cw * 0.14, cy: r * ch + (rnd() - 0.5) * ch * 0.18, tint: 0.78 + rnd() * 0.32, hue: rnd(), keel: 0.4 + rnd() * 0.8 });
    const hgt = new Float32Array(W * H), col = new Uint8Array(W * H * 4), rough = new Uint8Array(W * H * 4);
    const wrapD = (d, P) => { d %= P; if (d > P / 2) d -= P; if (d < -P / 2) d += P; return d; };
    for (let j = 0; j < H; j++) {
      const r0 = Math.floor(j / ch);
      for (let i = 0; i < W; i++) {
        let best = null, bb = -1, ba = 0;
        for (let dr = -1; dr <= 3; dr++) {
          const r = ((r0 + dr) % R + R) % R, c0 = Math.floor(i / cw);
          for (let dc = -1; dc <= 1; dc++) {
            const c = ((c0 + dc) % C + C) % C, s = sc[r * C + c];
            const dy = wrapD(s.cy - j, H); if (dy < -1e-3) continue; const b = dy / len; if (b > 1) continue;
            const a = wrapD(i - s.cx, W) / hw; const half = b < 0.42 ? 1 : Math.pow(Math.max(0, 1 - Math.pow((b - 0.42) / 0.58, 2)), 0.6);
            if (Math.abs(a) > half) continue;
            if (b > bb) { bb = b; best = s; ba = a; }
          }
        }
        const o = j * W + i;
        let h = 0, ao = 0.4, tint = 1, rim = 0, hue = 0.5, kee = 0;
        if (best) {
          const b = bb, a = ba, half = b < 0.42 ? 1 : Math.pow(Math.max(0, 1 - Math.pow((b - 0.42) / 0.58, 2)), 0.6);
          const ed = Math.min((half - Math.abs(a)) * hw, (1 - b) * len);
          const bev = smooth(0, 4.5, ed);
          kee = best.keel * gauss(a / 0.2) * smooth(0.3, 0.9, b);
          h = (0.12 + 0.88 * Math.pow(b, 0.75)) * (0.72 + 0.28 * (1 - a * a)) + 0.22 * kee;
          h *= 0.3 + 0.7 * bev;
          ao = 0.42 + 0.58 * smooth(0.25, 0.75, b) * (0.55 + 0.45 * bev);
          rim = gauss((ed - 3.5) / 2.5) * smooth(0.5, 0.9, b);
          tint = best.tint; hue = best.hue;
        }
        const n = vnoise3(i * 0.35, j * 0.35, 1.7) - 0.5;
        h += n * 0.05;
        hgt[o] = h;
        const v = clamp((0.72 * tint * ao + rim * 0.28 + kee * 0.06) + n * 0.08, 0, 1);
        col[o * 4] = clamp(v * (0.98 + hue * 0.1) * 255, 0, 255); col[o * 4 + 1] = clamp(v * (0.86 + (1 - hue) * 0.08) * 255, 0, 255); col[o * 4 + 2] = clamp(v * 0.8 * 255, 0, 255); col[o * 4 + 3] = 255;
        const rv = clamp(0.4 + 0.38 * (1 - ao) - kee * 0.08 + n * 0.12, 0.25, 0.95) * 255;
        rough[o * 4] = rv; rough[o * 4 + 1] = rv; rough[o * 4 + 2] = rv; rough[o * 4 + 3] = 255;
      }
    }
    return { map: dataTex(col, W, H, true), normal: dataTex(normalFromHeight(hgt, W, H, 7.0), W, H, false), rough: dataTex(rough, W, H, false) };
  }
  // Wing membrane: veins running across the panels, mottling, fine wrinkles.
  function makeMembraneTex(W, H, seed) {
    const rnd = mulberry32(seed), hgt = new Float32Array(W * H), col = new Uint8Array(W * H * 4);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const n = fbm3(i * 0.02, j * 0.02, 3.3), w = Math.sin(i * 0.9 + fbm3(i * 0.05, j * 0.05, 9) * 6) * 0.5 + 0.5;
      hgt[j * W + i] = n * 0.4 + w * 0.08;
    }
    const vein = new Float32Array(W * H);
    const stamp = (x, y, r, s) => {
      for (let dy = -Math.ceil(r) - 1; dy <= Math.ceil(r) + 1; dy++) for (let dx = -Math.ceil(r) - 1; dx <= Math.ceil(r) + 1; dx++) {
        const d = Math.hypot(dx, dy); if (d > r + 1) continue; const ii = ((Math.round(x) + dx) % W + W) % W, jj = ((Math.round(y) + dy) % H + H) % H;
        vein[jj * W + ii] = Math.max(vein[jj * W + ii], s * (1 - smooth(r - 0.6, r + 1, d)));
      }
    };
    const walk = (x, y, ang, r, steps, depth) => {
      for (let k = 0; k < steps; k++) {
        stamp(x, y, r, 1); ang += (rnd() - 0.5) * 0.35; x += Math.cos(ang) * 1.5; y += Math.sin(ang) * 1.5; r = Math.max(0.6, r * 0.995);
        if (depth < 2 && rnd() < 0.012) walk(x, y, ang + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5), r * 0.7, steps * 0.5, depth + 1);
      }
    };
    for (let k = 0; k < 26; k++) walk(rnd() * W, 0, PI / 2 + (rnd() - 0.5) * 0.4, 2.2 + rnd() * 1.6, H / 1.5 * 1.1, 0);
    for (let o = 0; o < W * H; o++) {
      const v = vein[o]; hgt[o] += v * 0.9;
      const base = 0.62 + (hgt[o] - v * 0.9) * 0.6;
      const c = base * (1 - v * 0.45);
      col[o * 4] = clamp(c * 255, 0, 255); col[o * 4 + 1] = clamp(c * 0.82 * 255, 0, 255); col[o * 4 + 2] = clamp(c * 0.78 * 255, 0, 255); col[o * 4 + 3] = 255;
    }
    return { map: dataTex(col, W, H, true), normal: dataTex(normalFromHeight(hgt, W, H, 3.0), W, H, false) };
  }
  // Grain (horn / claw / plate striations)
  function makeGrainTex(W, H) {
    const hgt = new Float32Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++)
      hgt[j * W + i] = vnoise3(i * 0.6, j * 0.04, 0.5) * 0.6 + vnoise3(i * 0.15, j * 0.15, 2.5) * 0.4;
    return dataTex(normalFromHeight(hgt, W, H, 4.0), W, H, false);
  }
  function makeEyeTex(S) {
    const d = new Uint8Array(S * S * 4);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = (i + 0.5) / S * 2 - 1, y = (j + 0.5) / S * 2 - 1, r = Math.hypot(x, y), a = Math.atan2(y, x);
      const streak = 0.85 + 0.15 * Math.sin(a * 23 + Math.sin(a * 7) * 2) * Math.sin(a * 11);
      let R = 1.0, G = lerp(0.85, 0.25, smooth(0.0, 0.85, r)), B = lerp(0.35, 0.0, smooth(0, 0.5, r));
      R *= streak; G *= streak; B *= streak;
      const ring = smooth(0.78, 0.98, r); R = lerp(R, 0.35, ring); G = lerp(G, 0.03, ring); B = lerp(B, 0.0, ring);
      const pup = smooth(0.11, 0.07, Math.abs(x) / Math.sqrt(Math.max(0.001, 1 - Math.min(1, (y / 0.82) ** 2)))) * (Math.abs(y) < 0.84 ? 1 : 0);
      R *= 1 - pup; G *= 1 - pup; B *= 1 - pup;
      const o = (j * S + i) * 4; d[o] = R * 255; d[o + 1] = G * 255; d[o + 2] = B * 255; d[o + 3] = 255;
    }
    const t = dataTex(d, S, S, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }

  function makeGradTex() { // v=0 back of mouth (hot) -> v=1 lips (cool); palate ridges
    const W = 8, H = 128, d = new Uint8Array(W * H * 4);
    for (let j = 0; j < H; j++) { const v = j / (H - 1), k = Math.pow(1 - v, 1.5) * (0.9 + 0.1 * Math.cos(v * 70)) + 0.05; for (let i = 0; i < W; i++) { const o = (j * W + i) * 4; d[o] = 255 * clamp(k * 1.0, 0, 1); d[o + 1] = 255 * clamp(k * k * 0.75, 0, 1); d[o + 2] = 255 * clamp(k * k * k * 0.3, 0, 1); d[o + 3] = 255; } }
    const t = dataTex(d, W, H, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }
  function makeRadialTex() {
    const S = 64, d = new Uint8Array(S * S * 4);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = (i + 0.5) / S * 2 - 1, y = (j + 0.5) / S * 2 - 1, r = Math.min(1, Math.hypot(x, y * 1.3)); const k = Math.pow(1 - r, 1.3); const o = (j * S + i) * 4; d[o] = 255 * clamp(0.15 + 0.85 * Math.sqrt(k), 0, 1); d[o + 1] = 255 * clamp(k * 0.85, 0, 1); d[o + 2] = 255 * clamp(k * k * 0.55, 0, 1); d[o + 3] = 255; }
    const t = dataTex(d, S, S, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }
  const gradTex = makeGradTex(), radialTex = makeRadialTex();
  const skinTex = makeScaleTex(1024, 512, 24, 12, 7);
  const memTex = makeMembraneTex(512, 512, 11);
  const grainN = makeGrainTex(256, 256);
  const eyeTex = makeEyeTex(256);

  // =====================================================================================
  // MATERIALS
  // =====================================================================================
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, map: skinTex.map, normalMap: skinTex.normal, normalScale: new THREE.Vector2(1.1, 1.1), roughnessMap: skinTex.rough, roughness: 1.0, metalness: 0.0 });
  const heatU = { uThroat: { value: 0.2 }, uBelly: { value: 0.15 } };
  const bellyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.48, metalness: 0.0, normalMap: grainN, normalScale: new THREE.Vector2(1.3, 1.3), emissive: new THREE.Color(1.0, 0.36, 0.06), emissiveIntensity: 1.0 });
  bellyMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, heatU);
    sh.vertexShader = 'attribute vec3 aHeat;\nvarying float vHeat;\nuniform float uThroat;\nuniform float uBelly;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHeat = aHeat.x * (aHeat.y * uThroat + aHeat.z * uBelly);');
    sh.fragmentShader = 'varying float vHeat;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vHeat;');
  };
  const memMat = new THREE.MeshStandardMaterial({ color: 0x6a2418, map: memTex.map, normalMap: memTex.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.62, metalness: 0, side: THREE.DoubleSide, emissive: new THREE.Color(0x3a0a04), emissiveIntensity: 0.35 });
  memMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTrans = { value: new THREE.Color(1.0, 0.42, 0.18) };
    sh.fragmentShader = 'uniform vec3 uTrans;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  {
    vec3 tN = normal; vec3 tV = geometryViewDir; vec3 tAcc = vec3(0.0);
    #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) { vec3 L = directionalLights[i].direction; float bk = max(0.0, -dot(tN, L)); float fw = pow(max(0.0, -dot(tV, L)), 3.0); tAcc += directionalLights[i].color * (0.35 + fw * 1.4) * bk; }
    #endif
    #if NUM_POINT_LIGHTS > 0
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) { vec3 lv = pointLights[i].position - geometryPosition; float dd = length(lv); vec3 L = lv / dd; float att = getDistanceAttenuation(dd, pointLights[i].distance, pointLights[i].decay); float bk = max(0.0, -dot(tN, L)); float fw = pow(max(0.0, -dot(tV, L)), 3.0); tAcc += pointLights[i].color * att * (0.35 + fw * 1.4) * bk; }
    #endif
    reflectedLight.directDiffuse += tAcc * uTrans * diffuseColor.rgb * 1.6;
  }`);
  };
  const hornMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, metalness: 0, normalMap: grainN, normalScale: new THREE.Vector2(0.9, 0.9) });
  const clawMat = new THREE.MeshStandardMaterial({ color: 0x17110e, roughness: 0.3, metalness: 0, normalMap: grainN, normalScale: new THREE.Vector2(0.4, 0.4) });
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xa8946c, roughness: 0.38, metalness: 0, normalMap: grainN, normalScale: new THREE.Vector2(0.3, 0.3), emissive: new THREE.Color(1, 0.4, 0.1), emissiveIntensity: 0 });
  const fleshMat = new THREE.MeshStandardMaterial({ color: 0x3a0605, roughness: 0.28, metalness: 0, side: THREE.DoubleSide, emissive: new THREE.Color(1.0, 0.42, 0.12), emissiveMap: gradTex, emissiveIntensity: 0.2 });
  const throatMat = new THREE.MeshStandardMaterial({ color: 0x100101, roughness: 0.5, side: THREE.DoubleSide, emissive: new THREE.Color(1.0, 0.8, 0.6), emissiveMap: radialTex, emissiveIntensity: 1 });
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x220800, map: eyeTex, emissiveMap: eyeTex, emissive: new THREE.Color(1, 0.75, 0.45), emissiveIntensity: 2.2, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });

  // =====================================================================================
  // GEOMETRY HELPERS
  // =====================================================================================
  // normals for a grid laid out as nI rows x nJ cols, winding (a,c,b) => n = cross(dI, dJ)
  const _a = new V3(), _b = new V3(), _n = new V3();
  function gridNormals(pos, nor, nI, nJ, wrapJ) {
    const P = (i, j, out) => out.fromArray(pos, (i * nJ + j) * 3);
    const pA = new V3(), pB = new V3();
    for (let i = 0; i < nI; i++) for (let j = 0; j < nJ; j++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(nI - 1, i + 1);
      let j0 = j - 1, j1 = j + 1;
      if (wrapJ) { if (j0 < 0) j0 = nJ - 2; if (j1 > nJ - 1) j1 = 1; } else { j0 = Math.max(0, j0); j1 = Math.min(nJ - 1, j1); }
      P(i1, j, pA); P(i0, j, pB); _a.subVectors(pA, pB);
      P(i, j1, pA); P(i, j0, pB); _b.subVectors(pA, pB);
      _n.crossVectors(_a, _b); const l = _n.length();
      if (l < 1e-12) _n.set(0, 1, 0); else _n.multiplyScalar(1 / l);
      _n.toArray(nor, (i * nJ + j) * 3);
    }
  }
  function gridIndex(nI, nJ) {
    const idx = [];
    for (let i = 0; i < nI - 1; i++) for (let j = 0; j < nJ - 1; j++) {
      const a = i * nJ + j, b = a + 1, c = a + nJ, d = c + 1; idx.push(a, c, b, b, c, d);
    }
    return idx;
  }
  function gridGeo(nI, nJ, withColor) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nI * nJ * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nI * nJ * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nI * nJ * 2), 2));
    if (withColor) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nI * nJ * 3), 3));
    g.setIndex(gridIndex(nI, nJ)); return g;
  }

  // Chain sampler: Catmull-Rom through control points, frame (T,U,R) with U from interpolated "up" refs.
  class Chain {
    constructor() { this.P = []; this.U = []; this.L = [0]; this.n = 0; }
    set(P, U) {
      this.P = P; this.U = U; this.n = P.length; this.L = [0];
      for (let i = 1; i < this.n; i++) this.L.push(this.L[i - 1] + P[i].distanceTo(P[i - 1]));
      this.total = this.L[this.n - 1]; this._i = 0; return this;
    }
    eval(s, F) {
      const L = this.L, n = this.n; s = clamp(s, 0, this.total);
      let i = this._i; if (s < L[i]) i = 0; while (i < n - 2 && s > L[i + 1]) i++; this._i = i;
      const f = (s - L[i]) / Math.max(1e-9, L[i + 1] - L[i]);
      const P1 = this.P[i], P2 = this.P[i + 1];
      const P0 = i > 0 ? this.P[i - 1] : _t0.copy(P1).multiplyScalar(2).sub(P2);
      const P3 = i + 2 < n ? this.P[i + 2] : _t1.copy(P2).multiplyScalar(2).sub(P1);
      const f2 = f * f, f3 = f2 * f;
      for (const k of ['x', 'y', 'z']) {
        const a = P0[k], b = P1[k], c = P2[k], d = P3[k];
        F.p[k] = 0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f2 + (-a + 3 * b - 3 * c + d) * f3);
        F.T[k] = 0.5 * ((-a + c) + 2 * (2 * a - 5 * b + 4 * c - d) * f + 3 * (-a + 3 * b - 3 * c + d) * f2);
      }
      F.T.normalize();
      F.U.copy(this.U[i]).lerp(this.U[i + 1], f);
      F.U.addScaledVector(F.T, -F.U.dot(F.T)).normalize();
      F.R.crossVectors(F.U, F.T);
      return F;
    }
  }
  const _t0 = new V3(), _t1 = new V3();
  const mkF = () => ({ p: new V3(), T: new V3(), U: new V3(), R: new V3() });

  // Sweep: tube of nR rings x (nK+1) verts along a Chain. shape(s, sn, theta, out) -> out.x (along R), out.y (along U)
  class Sweep {
    constructor(nR, nK, shape, mat, { vFn = (sn) => sn, uScale = 1, colorFn = null, dynamic = true } = {}) {
      this.nR = nR; this.nK = nK; this.shape = shape; this.geo = gridGeo(nR, nK + 1, !!colorFn);
      const uv = this.geo.attributes.uv.array;
      for (let i = 0; i < nR; i++) for (let k = 0; k <= nK; k++) { const o = (i * (nK + 1) + k) * 2; uv[o] = k / nK * uScale; uv[o + 1] = vFn(i / (nR - 1)); }
      if (colorFn) {
        const c = this.geo.attributes.color.array, tmp = [0, 0, 0];
        for (let i = 0; i < nR; i++) for (let k = 0; k <= nK; k++) { colorFn(i / (nR - 1), k / nK * TAU, tmp); c.set(tmp, (i * (nK + 1) + k) * 3); }
      }
      this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false;
      if (dynamic) { this.geo.attributes.position.setUsage(THREE.DynamicDrawUsage); this.geo.attributes.normal.setUsage(THREE.DynamicDrawUsage); }
      this.F = mkF(); this.o = { x: 0, y: 0 };
    }
    update(chain, s0 = 0, s1 = chain.total) {
      const pos = this.geo.attributes.position.array, nR = this.nR, nK = this.nK, F = this.F, o = this.o;
      chain._i = 0;
      for (let i = 0; i < nR; i++) {
        const sn = i / (nR - 1), s = s0 + (s1 - s0) * sn; chain.eval(s, F);
        for (let k = 0; k <= nK; k++) {
          const th = (k % nK) / nK * TAU; this.shape(s, sn, th, o);
          const q = (i * (nK + 1) + k) * 3;
          pos[q] = F.p.x + F.R.x * o.x + F.U.x * o.y; pos[q + 1] = F.p.y + F.R.y * o.x + F.U.y * o.y; pos[q + 2] = F.p.z + F.R.z * o.x + F.U.z * o.y;
        }
      }
      gridNormals(pos, this.geo.attributes.normal.array, nR, nK + 1, true);
      this.geo.attributes.position.needsUpdate = true; this.geo.attributes.normal.needsUpdate = true;
      this.geo.computeBoundingSphere();
    }
  }
  // static tube along explicit points (used for horns, teeth, toes, claws, spikes)
  function tubeGeo(points, ups, nR, nK, shape, opts = {}) {
    const ch = new Chain().set(points, ups);
    const sw = new Sweep(nR, nK, shape, null, { dynamic: false, ...opts });
    sw.update(ch); return sw.geo;
  }
  // curved horn-like path: starts at origin heading +Z, bends toward +Y by `bend` (rad total), toward +X by `side`.
  function hornPath(len, bend, side, n = 10) {
    const P = [], U = []; let p = new V3(), q = new Q();
    for (let i = 0; i <= n; i++) {
      P.push(p.clone()); U.push(new V3(0, 1, 0).applyQuaternion(q));
      const s = i / n;
      q = q.clone().multiply(qx(-bend / n * (0.4 + 1.2 * s))).multiply(qy(side / n));
      p = p.clone().add(new V3(0, 0, len / n).applyQuaternion(q));
    }
    return { P, U };
  }
  function hornGeo(len, r0, bend, side, { flat = 1, ridges = 1, nR = 22, nK = 12, tipCol = [0.075, 0.062, 0.05], baseCol = [0.03, 0.018, 0.014] } = {}) {
    const { P, U } = hornPath(len, bend, side);
    return tubeGeo(P, U, nR, nK, (s, sn, th, o) => {
      const r = r0 * Math.pow(1 - sn, 0.85) * (1 + ridges * 0.06 * Math.sin(sn * len * 38) * (1 - sn)) + 0.002;
      o.x = Math.sin(th) * r * flat; o.y = Math.cos(th) * r;
    }, { colorFn: (sn, th, c) => { const k = Math.pow(sn, 1.6); c[0] = lerp(baseCol[0], tipCol[0], k); c[1] = lerp(baseCol[1], tipCol[1], k); c[2] = lerp(baseCol[2], tipCol[2], k); }, vFn: (sn) => sn * len * 2 });
  }
  // place a geometry built along +Z (up ref +Y) at position B with direction D and up reference Uref
  function placeGeo(g, B, D, Uref = new V3(0, 1, 0), scale = 1) {
    const z = D.clone().normalize(); let x = new V3().crossVectors(Uref, z); if (x.lengthSq() < 1e-6) x = new V3(1, 0, 0); x.normalize();
    const y = new V3().crossVectors(z, x);
    const m = new THREE.Matrix4().makeBasis(x, y, z).scale(new V3(scale, scale, scale)).setPosition(B);
    return g.clone().applyMatrix4(m);
  }

  // =====================================================================================
  // SKELETON CONSTANTS
  // =====================================================================================
  const NECK_SEGS = [0.45, 0.45, ...Array(10).fill(0.3)];          // root(chest) -> head joint: 3.9 m
  const BACK_SEGS = [...Array(6).fill(0.4), ...Array.from({ length: 24 }, (_, k) => 0.34 - k * 0.0075)]; // root -> pelvis(6) -> tail tip
  const NN = NECK_SEGS.length, NB = BACK_SEGS.length, PELVIS = 6;
  const BACK_LEN = sum(BACK_SEGS), NECK_LEN = sum(NECK_SEGS), HEAD_EXT = 0.02;
  // body profile by station x (m from chest root, + toward head): half width w, half height h, centre offset cy
  const PW = curve1([[-8.5, 0.012], [-7.6, 0.08], [-6.0, 0.18], [-4.5, 0.32], [-3.3, 0.5], [-2.5, 0.66], [-1.9, 0.68], [-0.9, 0.82], [0.0, 0.86], [0.55, 0.78], [1.1, 0.6], [2.0, 0.46], [3.0, 0.38], [3.9, 0.32], [4.0, 0.3]]);
  const PH = curve1([[-8.5, 0.012], [-7.6, 0.09], [-6.0, 0.2], [-4.5, 0.34], [-3.3, 0.52], [-2.5, 0.66], [-1.9, 0.72], [-0.9, 0.88], [0.0, 0.96], [0.55, 0.88], [1.1, 0.68], [2.0, 0.52], [3.0, 0.44], [3.9, 0.38], [4.0, 0.36]]);
  const PCY = curve1([[-3.0, 0], [-2.0, -0.04], [-0.9, -0.12], [0.0, -0.14], [0.8, -0.08], [1.5, -0.02], [2.5, -0.02], [3.9, -0.04]]);
  // muscle / bone relief on the cross-section
  function relief(x, th) {
    const st = Math.sin(th), ct = Math.cos(th), side = Math.abs(st);
    let m = 1;
    m += 0.17 * gauss((x - 0.2) / 0.5) * gauss((side - 0.7) / 0.25) * (ct > 0 ? 1 : 0.3);  // shoulder blades / wing roots
    m += 0.16 * gauss((x + 2.35) / 0.45) * gauss((side - 0.9) / 0.3);                         // hips
    m += 0.12 * gauss((x - 0.2) / 0.35) * gauss((ct + 0.7) / 0.3) * side;                      // pectorals / forelimb roots
    m += 0.018 * Math.sin(x * TAU / 0.3) * smooth(-2.0, -1.7, x) * smooth(0.4, 0.1, x) * gauss((ct + 0.1) / 0.45); // ribs
    m += 0.05 * gauss((x - 2.0) / 1.2) * gauss((side - 0.8) / 0.2);                           // neck muscles
    m -= 0.06 * gauss(st / 0.12) * (ct > 0 ? 1 : 0) * smooth(-6, -1, x) * smooth(3.8, 2.5, x);  // dorsal spine groove
    return m;
  }
  const SE = 2.3;
  const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);

  // =====================================================================================
  // BODY (spine tube) + BELLY PLATES + DORSAL SPIKES
  // =====================================================================================
  const root = new THREE.Group(); root.name = 'dragon';
  const bodyChain = new Chain();
  const BODY_TOTAL = BACK_LEN + NECK_LEN + HEAD_EXT;
  const xOfS = (s) => s - BACK_LEN;
  const state = { breathe: 0 };
  // texture v: keep scales roughly square by integrating ds / circumference
  const vTable = (() => { const N = 600, out = new Float32Array(N + 1); let v = 0; out[0] = 0; for (let i = 1; i <= N; i++) { const x = xOfS(BODY_TOTAL * i / N), c = TAU * Math.sqrt((PW(x) ** 2 + PH(x) ** 2) / 2) + 0.05; v += (BODY_TOTAL / N) * 24 / (0.82 * c) / 12; out[i] = v; } return (sn) => out[Math.round(sn * N)]; })();
  const bodyShape = (s, sn, th, o) => {
    const x = xOfS(s); const br = 1 + state.breathe * 0.05 * gauss((x + 0.4) / 1.0);
    const w = PW(x) * br, h = PH(x) * br, m = relief(x, th);
    const st = Math.sin(th), ct = Math.cos(th);
    o.x = w * spow(st, 2 / SE) * m * (ct < 0 ? 1 + 0.06 * (-ct) : 1);
    o.y = (ct > 0 ? h * spow(ct, 2 / SE) : h * spow(ct, 2 / 2.6)) * m + PCY(x);
  };
  const bodyColor = (sn, th, c) => {
    const x = xOfS(sn * BODY_TOTAL), ct = Math.cos(th);
    const dors = smooth(-0.2, 0.9, ct), belly = smooth(-0.2, -0.85, ct);
    const tailDark = smooth(-4, -8, x) * 0.4;
    const r = lerp(0.2, 0.075, dors) * (1 - tailDark) + belly * 0.08, g = lerp(0.045, 0.022, dors) + belly * 0.03, b = lerp(0.03, 0.017, dors);
    c[0] = r; c[1] = g; c[2] = b;
  };
  const NBR = 300, NBK = 64;
  const body = new Sweep(NBR, NBK, bodyShape, skinMat, { vFn: (sn) => vTable(sn), uScale: 1, colorFn: bodyColor });
  root.add(body.mesh);

  // ventral plates: strip under the belly from tail (x=-6.6) to throat (x=3.95)
  const BX0 = -6.6, BX1 = 3.95, BS0 = BX0 + BACK_LEN, BS1 = BX1 + BACK_LEN, NPR = 520, NPK = 18;
  const halfAng = curve1([[-6.6, 0.55], [-3.5, 0.75], [-2.2, 0.85], [-0.8, 0.95], [0.3, 0.9], [1.2, 0.85], [3.0, 0.78], [3.95, 0.7]]);
  const plateLen = (x) => 0.12 + 0.3 * PW(x);
  const phaseTab = (() => { const out = new Float32Array(NPR); let ph = 0; for (let i = 0; i < NPR; i++) { const x = lerp(BX0, BX1, i / (NPR - 1)); if (i) ph += (BX1 - BX0) / (NPR - 1) / plateLen(x); out[i] = ph; } const shift = Math.ceil(out[NPR - 1]) - out[NPR - 1]; return out.map(v => v + shift); })();
  const plateOff = (f) => 0.012 + 0.05 * smooth(0, 0.07, f) * (1 - 0.7 * f);
  const bellyShape = (s, sn, th, o) => {
    const i = Math.round(sn * (NPR - 1)), x = xOfS(s), f = phaseTab[i] % 1;
    const a = halfAng(x), kk = th / TAU, ang = PI - a + 2 * a * kk;
    const br = 1 + state.breathe * 0.05 * gauss((x + 0.4) / 1.0);
    const w = PW(x) * br, h = PH(x) * br, m = relief(x, ang), st = Math.sin(ang), ct = Math.cos(ang);
    let bx = w * spow(st, 2 / SE) * m * (1 + 0.06 * (-ct)), by = h * spow(ct, 2 / 2.6) * m + PCY(x);
    let nx = bx / (w * w), ny = (by - PCY(x)) / (h * h); const nl = Math.hypot(nx, ny); nx /= nl; ny /= nl;
    const edge = Math.sin(PI * kk), off = plateOff(f) * (0.55 + 0.45 * Math.pow(edge, 0.4)) * (0.6 + PW(x) * 0.6) + 0.006 * Math.cos((kk - 0.5) * PI * 6) * edge;
    o.x = bx + nx * off; o.y = by + ny * off;
  };
  const belly = new Sweep(NPR, NPK, bellyShape, bellyMat, {
    vFn: (sn) => phaseTab[Math.round(sn * (NPR - 1))] * 0.5, uScale: 2.5,
    colorFn: (sn, th, c) => {
      const i = Math.round(sn * (NPR - 1)), f = phaseTab[i] % 1, kk = th / TAU, x = lerp(BX0, BX1, sn);
      const shade = 0.45 + 0.55 * smooth(0, 0.12, f) * (1 - 0.35 * f); const edge = smooth(0, 0.18, Math.min(kk, 1 - kk));
      const tailK = smooth(-2.5, -6, x);
      c[0] = (0.13 * shade * (0.6 + 0.4 * edge)) * (1 - 0.45 * tailK); c[1] = 0.03 * shade * (0.6 + 0.4 * edge) * (1 - 0.45 * tailK); c[2] = 0.012 * shade;
    }
  });
  { // heat attribute: (seam, throatMask, bellyMask)
    const n = NPR * (NPK + 1), a = new Float32Array(n * 3);
    for (let i = 0; i < NPR; i++) for (let k = 0; k <= NPK; k++) {
      const f = phaseTab[i] % 1, x = lerp(BX0, BX1, i / (NPR - 1)), kk = k / NPK;
      const seam = Math.exp(-((f / 0.06) ** 2)) + 0.75 * Math.exp(-(((1 - f) / 0.05) ** 2)) + 0.1;
      const edgeFade = smooth(0, 0.2, Math.min(kk, 1 - kk));
      const o = (i * (NPK + 1) + k) * 3; a[o] = seam * (0.3 + 0.7 * edgeFade);
      a[o + 1] = smooth(0.6, 2.0, x) * (0.6 + 0.4 * smooth(3.95, 3.3, x));
      a[o + 2] = smooth(-4.0, -1.5, x) * smooth(1.6, 0.3, x);
    }
    belly.geo.setAttribute('aHeat', new THREE.BufferAttribute(a, 3));
  }
  root.add(belly.mesh);

  // dorsal spikes (instanced), from behind the head to the tail tip
  const spikeGeo = (() => {
    const P = [], U = []; for (let i = 0; i <= 8; i++) { const s = i / 8; P.push(new V3(0, s, -0.32 * s * s)); U.push(new V3(0, 0, 1)); }
    return tubeGeo(P, U, 12, 10, (s, sn, th, o) => { const r = Math.pow(1 - sn, 0.9); o.x = Math.sin(th) * r * 0.07; o.y = Math.cos(th) * r * 0.24 + 0.04 * (1 - sn); },
      { colorFn: (sn, th, c) => { const k = sn ** 1.4; c[0] = lerp(0.05, 0.08, k); c[1] = lerp(0.02, 0.06, k); c[2] = lerp(0.016, 0.05, k); } });
  })();
  const spikeStations = []; { let x = 3.6; while (x > -8.25) { const w = PW(x); const sz = (0.16 + 0.55 * w) * (1 + 0.35 * gauss((x - 0.2) / 0.9)) * (x > 3.0 ? 0.7 : 1) * (1 + 0.5 * smooth(-7.3, -8.2, x)); spikeStations.push({ x, sz }); x -= 0.12 + 0.32 * w; } }
  const spikes = new THREE.InstancedMesh(spikeGeo, hornMat, spikeStations.length); spikes.frustumCulled = false; root.add(spikes);

  // =====================================================================================
  // HEAD
  // =====================================================================================
  const head = new THREE.Group(); head.name = 'head'; root.add(head);
  const hwU = curve1([[-0.36, 0.04], [-0.3, 0.2], [-0.15, 0.32], [0.05, 0.39], [0.25, 0.36], [0.5, 0.275], [0.8, 0.215], [1.1, 0.185], [1.3, 0.172], [1.42, 0.12], [1.48, 0.03]]);
  const hhU = curve1([[-0.36, 0.04], [-0.3, 0.27], [-0.15, 0.42], [0.1, 0.48], [0.3, 0.49], [0.5, 0.38], [0.8, 0.29], [1.1, 0.245], [1.3, 0.225], [1.42, 0.16], [1.48, 0.04]]);
  const LIP_IN = 0.045;
  const domeLoft = (() => {
    const nI = 70, nJ = 52, g = gridGeo(nI, nJ, true), pos = g.attributes.position.array, uv = g.attributes.uv.array, col = g.attributes.color.array;
    for (let i = 0; i < nI; i++) {
      const z = lerp(-0.36, 1.48, i / (nI - 1)), hw = hwU(z), hh = hhU(z);
      for (let j = 0; j < nJ; j++) {
        let x, y;
        if (j === 0) { x = -(hw - LIP_IN); y = 0.005; } else if (j === nJ - 1) { x = hw - LIP_IN; y = 0.005; }
        else {
          const ph = (j - 1) / (nJ - 3) * PI, c = Math.cos(ph), s = Math.sin(ph);
          x = -hw * spow(c, 2 / 2.6); y = hh * Math.pow(s, 2 / 2.4);
          const ax = Math.abs(x) / hw, ry = y / hh;
          y += 0.075 * gauss((ax - 0.6) / 0.2) * gauss((z - 0.3) / 0.13) * smooth(0.3, 0.7, ry);       // brow ridges
          y += 0.035 * gauss((ax - 0.55) / 0.25) * gauss((z + 0.05) / 0.2) * smooth(0.4, 0.8, ry);     // skull bosses
          y -= 0.035 * gauss(x / 0.09) * gauss((z - 0.35) / 0.28);                                      // frontal groove
          y += 0.02 * gauss(x / 0.05) * smooth(0.45, 0.6, z) * smooth(1.25, 1.05, z);                  // nasal ridge
          y += 0.03 * gauss((ax - 0.45) / 0.18) * gauss((z - 1.3) / 0.07) * smooth(0.5, 0.9, ry);       // nostril bumps
          const sx = Math.sign(x) || 1;
          x += sx * 0.06 * gauss((ry - 0.6) / 0.18) * gauss((z - 0.3) / 0.12) * smooth(0.5, 0.8, ax);   // brow overhang
          x += sx * 0.045 * gauss((ry - 0.15) / 0.12) * gauss((z - 0.08) / 0.18);                      // cheekbone
          x -= sx * 0.05 * gauss((ry - 0.4) / 0.13) * gauss((z - 0.29) / 0.07);                         // eye socket
          x += sx * 0.012 * gauss((ry - 0.06) / 0.05) * smooth(-0.1, 0.1, z);                           // lip bead
          const nz = (fbm3(x * 9, y * 9, z * 9) - 0.5) * 0.02; x += sx * nz * ax; y += nz * ry;
        }
        const o = (i * nJ + j) * 3; pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
        uv[(i * nJ + j) * 2] = (j / (nJ - 1) - 0.5) * 1.6 * (hw + hh) / 0.85; uv[(i * nJ + j) * 2 + 1] = z * 2.1;
        const ry = clamp(y / Math.max(0.05, hh), 0, 1), nos = gauss((Math.abs(x) - 0.075) / 0.03) * gauss((z - 1.37) / 0.035) * smooth(0.4, 0.7, ry);
        const dark = smooth(0.2, 0.9, ry), lipRed = smooth(0.25, 0.0, ry);
        col[o] = lerp(0.2, 0.07, dark) * (1 - nos * 0.9) + lipRed * 0.06; col[o + 1] = lerp(0.045, 0.022, dark) * (1 - nos * 0.9); col[o + 2] = lerp(0.03, 0.017, dark) * (1 - nos * 0.9);
      }
    }
    gridNormals(pos, g.attributes.normal.array, nI, nJ, false); return g;
  })();
  head.add(new THREE.Mesh(domeLoft, skinMat));
  // palate
  const palate = (() => {
    const nI = 50, nJ = 12, g = gridGeo(nI, nJ, false), pos = g.attributes.position.array;
    for (let i = 0; i < nI; i++) { const z = lerp(-0.2, 1.46, i / (nI - 1)), hw = Math.max(0.005, hwU(z) - LIP_IN); for (let j = 0; j < nJ; j++) { const u = j / (nJ - 1), x = lerp(hw, -hw, u); const o = (i * nJ + j) * 3; pos[o] = x; pos[o + 1] = 0.005 + 0.07 * Math.sin(PI * u) * smooth(1.45, 1.1, z) + 0.015 * Math.sin(u * PI * 9) * Math.sin(PI * u); pos[o + 2] = z; g.attributes.uv.array[(i * nJ + j) * 2] = u; g.attributes.uv.array[(i * nJ + j) * 2 + 1] = (z + 0.2) / 1.66; } }
    gridNormals(pos, g.attributes.normal.array, nI, nJ, false); return g;
  })();
  head.add(new THREE.Mesh(palate, fleshMat));
  // lower jaw (pivot at the hinge)
  const HINGE = new V3(0, 0.0, -0.17);
  const jaw = new THREE.Group(); jaw.position.copy(HINGE); head.add(jaw);
  const hwL = curve1([[-0.3, 0.04], [-0.24, 0.27], [-0.1, 0.33], [0.1, 0.315], [0.4, 0.255], [0.8, 0.19], [1.1, 0.16], [1.3, 0.135], [1.39, 0.08], [1.43, 0.02]]);
  const dL = curve1([[-0.3, 0.04], [-0.24, 0.25], [-0.1, 0.3], [0.2, 0.25], [0.6, 0.2], [1.0, 0.17], [1.3, 0.155], [1.39, 0.11], [1.43, 0.03]]);
  const jawOuter = (() => {
    const nI = 60, nJ = 40, g = gridGeo(nI, nJ, true), pos = g.attributes.position.array, uv = g.attributes.uv.array, col = g.attributes.color.array;
    for (let i = 0; i < nI; i++) {
      const z = lerp(-0.3, 1.43, i / (nI - 1)), hw = hwL(z), d = dL(z);
      for (let j = 0; j < nJ; j++) {
        let x, y;
        if (j === 0) { x = hw - 0.04; y = 0; } else if (j === nJ - 1) { x = -(hw - 0.04); y = 0; }
        else {
          const ph = (j - 1) / (nJ - 3) * PI, c = Math.cos(ph), s = Math.sin(ph);
          x = hw * spow(c, 2 / 2.4); y = -d * Math.pow(s, 2 / 2.2);
          const ax = Math.abs(x) / hw, sx = Math.sign(x) || 1;
          x += sx * 0.03 * gauss((y / d + 0.55) / 0.2) * gauss((z - 0.0) / 0.25);   // jaw muscle
          y -= 0.025 * gauss(x / 0.1) * gauss((z - 1.25) / 0.15);                  // chin
          const nz = (fbm3(x * 9 + 5, y * 9, z * 9) - 0.5) * 0.018; x += sx * nz * ax; y += nz;
        }
        const o = (i * nJ + j) * 3; pos[o] = x; pos[o + 1] = y; pos[o + 2] = z - HINGE.z;
        uv[(i * nJ + j) * 2] = (j / (nJ - 1) - 0.5) * 1.3 * (hw + d) / 0.6; uv[(i * nJ + j) * 2 + 1] = z * 2.1;
        const under = smooth(-0.3, -0.9, y / Math.max(0.05, d));
        col[o] = lerp(0.19, 0.3, under); col[o + 1] = lerp(0.045, 0.09, under); col[o + 2] = lerp(0.03, 0.035, under);
      }
    }
    gridNormals(pos, g.attributes.normal.array, nI, nJ, false); return g;
  })();
  jaw.add(new THREE.Mesh(jawOuter, skinMat));
  const jawInner = (() => {
    const nI = 50, nJ = 14, g = gridGeo(nI, nJ, false), pos = g.attributes.position.array;
    for (let i = 0; i < nI; i++) { const z = lerp(-0.25, 1.42, i / (nI - 1)), hw = Math.max(0.004, hwL(z) - 0.04), d = dL(z); for (let j = 0; j < nJ; j++) { const u = j / (nJ - 1), x = lerp(-hw, hw, u); const o = (i * nJ + j) * 3; pos[o] = x; pos[o + 1] = -d * 0.55 * Math.pow(Math.sin(PI * u), 0.7); pos[o + 2] = z - HINGE.z; g.attributes.uv.array[(i * nJ + j) * 2] = u; g.attributes.uv.array[(i * nJ + j) * 2 + 1] = (z + 0.25) / 1.67 * 0.9; } }
    gridNormals(pos, g.attributes.normal.array, nI, nJ, false); return g;
  })();
  jaw.add(new THREE.Mesh(jawInner, fleshMat));
  // teeth
  const toothBase = (len, r) => {
    const P = [], U = []; for (let i = 0; i <= 5; i++) { const s = i / 5; P.push(new V3(0, -len * s, -len * 0.22 * s * s)); U.push(new V3(0, 0, 1)); }
    return tubeGeo(P, U, 7, 8, (s, sn, th, o) => { const rr = r * Math.pow(1 - sn, 0.75) + 0.0015; o.x = Math.sin(th) * rr; o.y = Math.cos(th) * rr * 1.25; });
  };
  {
    const up = [], lo = [], rnd = mulberry32(5);
    for (let z = -0.02; z < 1.4; z += 0.088) for (const sx of [-1, 1]) {
      const jit = (rnd() - 0.5) * 0.02;
      const fang = 0.13 * gauss((z - 1.2) / 0.06) + 0.06 * gauss((z - 0.92) / 0.06);
      const L = (0.035 + 0.035 * rnd() + fang + 0.02 * smooth(0, 0.6, z) * smooth(1.4, 1.0, z)) * (rnd() < 0.12 ? 0.55 : 1);
      const g = toothBase(L, 0.016 + L * 0.16);
      const m = new THREE.Matrix4().makeRotationY(sx * 0.15 + (rnd() - 0.5) * 0.5).premultiply(new THREE.Matrix4().makeRotationZ((rnd() - 0.5) * 0.25)).setPosition(sx * (hwU(z + jit) - 0.022), 0.012, z + jit);
      up.push(g.applyMatrix4(m));
      const zl = z + 0.044 + (rnd() - 0.5) * 0.02; if (zl > 1.38) continue;
      const fangL = 0.11 * gauss((zl - 1.05) / 0.06) + 0.05 * gauss((zl - 0.7) / 0.06);
      const L2 = (0.03 + 0.03 * rnd() + fangL) * (rnd() < 0.12 ? 0.55 : 1);
      const g2 = toothBase(L2, 0.014 + L2 * 0.16);
      const m2 = new THREE.Matrix4().makeRotationZ(PI).premultiply(new THREE.Matrix4().makeRotationY(-sx * 0.1)).setPosition(sx * (hwL(zl) - 0.02), -0.008, zl - HINGE.z);
      lo.push(g2.applyMatrix4(m2));
    }
    head.add(new THREE.Mesh(mergeGeometries(up), toothMat));
    jaw.add(new THREE.Mesh(mergeGeometries(lo), toothMat));
  }
  // tongue (dynamic curl)
  const tongueChain = new Chain();
  const tongueMat = fleshMat.clone(); tongueMat.roughness = 0.55; tongueMat.color.set(0x4a0c0a); tongueMat.side = THREE.FrontSide;
  const tongue = new Sweep(24, 14, (s, sn, th, o) => { const w = lerp(0.15, 0.03, Math.pow(sn, 1.2)) * (1 - 0.25 * gauss((th - PI) / 0.4) * 0), t = lerp(0.06, 0.014, sn); o.x = Math.sin(th) * w; o.y = Math.cos(th) * t; }, tongueMat, { vFn: (sn) => 0.1 + sn * 0.6 });
  jaw.add(tongue.mesh);
  const tongueP = Array.from({ length: 6 }, () => new V3()), tongueU = Array.from({ length: 6 }, () => new V3(0, 1, 0));
  function updateTongue(curl) {
    for (let i = 0; i < 6; i++) { const s = i / 5, z = lerp(-0.12, 1.05, s); tongueP[i].set(0, -dL(z) * 0.52 + 0.035 + curl * 0.12 * s * s, z - HINGE.z); }
    tongue.update(tongueChain.set(tongueP, tongueU));
  }
  // throat glow disc at the back of the mouth + mouth practical light
  const throat = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), throatMat); throat.position.set(0, -0.03, 0.03); head.add(throat);
  const mouthLight = new THREE.PointLight(0xff6a22, 0, 3.0, 2); mouthLight.position.set(0, -0.16, 0.3); head.add(mouthLight);
  // cheek membranes (stretch between upper and lower lip at the back of the mouth)
  const cheekL = { geo: gridGeo(8, 6, false) }, cheekR = { geo: gridGeo(8, 6, false) };
  for (const c of [cheekL, cheekR]) { c.mesh = new THREE.Mesh(c.geo, fleshMat); c.mesh.frustumCulled = false; head.add(c.mesh); }
  function updateCheeks(jawAng) {
    const q = qx(jawAng);
    for (const [c, sx] of [[cheekL, 1], [cheekR, -1]]) {
      const pos = c.geo.attributes.position.array;
      for (let i = 0; i < 8; i++) {
        const z = lerp(-0.12, 0.32, i / 7);
        const A = new V3(sx * (hwU(z) - LIP_IN * 0.6), 0.01, z);
        const B = new V3(sx * (hwL(z) - 0.03), 0.0, z - HINGE.z).applyQuaternion(q).add(HINGE);
        const open = smooth(0.32, -0.12, z);
        for (let j = 0; j < 6; j++) { const v = j / 5; const P = A.clone().lerp(B, v); P.x -= sx * 0.06 * Math.sin(PI * v) * open; P.toArray(pos, (i * 6 + j) * 3); c.geo.attributes.uv.array[(i * 6 + j) * 2 + 1] = 0.05 + 0.25 * i / 7; }
      }
      gridNormals(pos, c.geo.attributes.normal.array, 8, 6, false);
      c.geo.attributes.position.needsUpdate = true; c.geo.attributes.normal.needsUpdate = true;
    }
  }
  // eyes
  {
    const eg = new THREE.SphereGeometry(0.075, 32, 24); const p = eg.attributes.position, uv = eg.attributes.uv;
    for (let i = 0; i < p.count; i++) { uv.setXY(i, p.getX(i) / 0.075 * 0.62 + 0.5, p.getY(i) / 0.075 * 0.62 + 0.5); }
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(eg, eyeMat); e.position.set(sx * 0.285, 0.25, 0.3); e.rotation.y = sx * 0.62; e.rotation.x = -0.05; e.scale.set(1, 0.82, 0.8); head.add(e); }
  }
  // horns: crown of 11 back-swept horns + brow, cheek, nasal spikes; jaw spikes ride on the jaw
  {
    const hs = [];
    const add = (B, D, len, r, bend, side, o = {}) => hs.push(placeGeo(hornGeo(len, r, bend, side, o), B, D));
    add(new V3(0, 0.47, -0.08), new V3(0, 0.45, -0.89), 0.9, 0.07, 0.45, 0, { flat: 0.6 });
    for (const sx of [-1, 1]) {
      add(new V3(sx * 0.17, 0.45, -0.02), new V3(sx * 0.42, 0.3, -0.86), 1.45, 0.09, 0.55, sx * 0.12);
      add(new V3(sx * 0.29, 0.38, -0.1), new V3(sx * 0.66, 0.16, -0.74), 1.1, 0.072, 0.45, sx * 0.12);
      add(new V3(sx * 0.35, 0.25, -0.18), new V3(sx * 0.8, 0.0, -0.6), 0.82, 0.06, 0.4, sx * 0.05);
      add(new V3(sx * 0.35, 0.1, -0.24), new V3(sx * 0.78, -0.2, -0.6), 0.62, 0.05, 0.3, 0);
      add(new V3(sx * 0.37, -0.01, -0.06), new V3(sx * 0.62, -0.3, -0.72), 0.45, 0.045, 0.25, 0);
      add(new V3(sx * 0.27, 0.46, 0.32), new V3(sx * 0.25, 0.6, -0.76), 0.22, 0.032, 0.3, 0);
      add(new V3(sx * 0.31, 0.42, 0.17), new V3(sx * 0.35, 0.55, -0.76), 0.3, 0.036, 0.3, 0);
      add(new V3(sx * 0.08, 0.24, 1.12), new V3(sx * 0.12, 0.85, -0.5), 0.1, 0.022, 0.2, 0);
      add(new V3(sx * 0.12, 0.33, 0.62), new V3(sx * 0.15, 0.8, -0.58), 0.12, 0.024, 0.2, 0);
    }
    for (const z of [0.52, 0.42, 0.25, 0.1]) add(new V3(0, hhU(z) - 0.03, z), new V3(0, 0.7, -0.7), 0.12 + (0.52 - z) * 0.35, 0.03 + (0.52 - z) * 0.05, 0.3, 0, { flat: 0.5 });
    head.add(new THREE.Mesh(mergeGeometries(hs), hornMat));
    const js = [];
    for (const sx of [-1, 1]) for (const [z, len] of [[0.55, 0.1], [0.35, 0.15], [0.15, 0.2], [-0.05, 0.26]]) {
      const B = new V3(sx * hwL(z) * 0.85, -dL(z) * 0.75, z - HINGE.z);
      js.push(placeGeo(hornGeo(len, 0.025 + len * 0.1, -0.3, 0), B, new V3(sx * 0.6, -0.45, -0.65)));
    }
    jaw.add(new THREE.Mesh(mergeGeometries(js), hornMat));
  }
  const mouth = new THREE.Object3D(); mouth.name = 'mouth'; mouth.position.set(0, -0.08, 0.5); head.add(mouth);
  mouth.userData.fire = 0;

  // =====================================================================================
  // WINGS
  // =====================================================================================
  const WING = { S: new V3(0.5, 0.6, 0.1), Lh: 2.0, Lf: 3.0, fingers: [4.6, 5.8, 5.0, 3.9], fAng: [-0.45, -0.05, 0.42, 1.2], fBunch: [-0.06, 0, 0.05, 0.1] };
  function makeWing(side) {
    const w = { side };
    w.armChain = new Chain(); w.arm = new Sweep(40, 16, (s, sn, th, o) => {
      // s along arm: 0..0.3 inside body, shoulder at 0.3, elbow 2.3, wrist 5.3
      const r = s < 0.3 ? 0.3 : s < 2.3 ? lerp(0.3, 0.13, Math.pow((s - 0.3) / 2.0, 0.6)) + 0.035 * gauss((s - 2.3) / 0.18) : lerp(0.13, 0.085, (s - 2.3) / 3.0) + 0.045 * gauss((s - 5.3) / 0.15) + 0.025 * gauss((s - 2.3) / 0.18);
      o.x = Math.sin(th) * r; o.y = Math.cos(th) * r * 0.85;
    }, skinMat, { vFn: (sn) => sn * 18, uScale: 0.5, colorFn: (sn, th, c) => { const top = smooth(-0.3, 0.8, Math.cos(th)); c[0] = lerp(0.18, 0.07, top); c[1] = lerp(0.04, 0.02, top); c[2] = lerp(0.03, 0.016, top); } });
    root.add(w.arm.mesh);
    w.fingers = WING.fingers.map((L) => {
      const ch = new Chain(); const sw = new Sweep(22, 8, (s, sn, th, o) => { const r = lerp(0.075, 0.018, Math.pow(sn, 0.8)) + 0.02 * gauss((sn - 0.55) / 0.04); o.x = Math.sin(th) * r; o.y = Math.cos(th) * r * 0.8; }, skinMat,
        { vFn: (sn) => sn * L * 6, uScale: 0.25, colorFn: (sn, th, c) => { c[0] = 0.11; c[1] = 0.03; c[2] = 0.02; } });
      root.add(sw.mesh); return { ch, sw, L };
    });
    // membranes
    w.panels = [];
    const mk = (nA, nB, uS, vS) => { const g = gridGeo(nA, nB, false); const uv = g.attributes.uv.array; for (let a = 0; a < nA; a++) for (let b = 0; b < nB; b++) { uv[(a * nB + b) * 2] = a / (nA - 1) * uS; uv[(a * nB + b) * 2 + 1] = b / (nB - 1) * vS; } const m = new THREE.Mesh(g, memMat); m.frustumCulled = false; root.add(m); const p = { g, nA, nB }; w.panels.push(p); return p; };
    w.pPro = mk(16, 6, 2, 0.6); w.pPlag = mk(34, 18, 4, 2.2); w.pChiro = [mk(26, 10, 3, 1.0), mk(26, 10, 3, 1.0), mk(26, 12, 3, 1.3)];
    // thumb claw + finger-tip claws
    w.thumb = new THREE.Mesh(hornGeo(0.32, 0.05, -0.9, 0, { tipCol: [0.04, 0.03, 0.03], baseCol: [0.02, 0.015, 0.012], ridges: 0 }), hornMat); root.add(w.thumb);
    w.elbowSpike = new THREE.Mesh(hornGeo(0.45, 0.06, 0.4, 0), hornMat); root.add(w.elbowSpike);
    const wr = new THREE.Object3D(); wr.name = side > 0 ? 'wingL' : 'wingR'; root.add(wr); w.part = wr;
    return w;
  }
  const wingL = makeWing(1), wingR = makeWing(-1);

  // polyline helper: points[] -> fn(a in 0..1) by arc length
  function polyFn(pts) {
    const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const T = L[L.length - 1];
    return (a, out) => { const s = clamp(a, 0, 1) * T; let i = 0; while (i < pts.length - 2 && s > L[i + 1]) i++; const f = (s - L[i]) / Math.max(1e-9, L[i + 1] - L[i]); return out.copy(pts[i]).lerp(pts[i + 1], clamp(f, 0, 1)); };
  }
  const _pa = new V3(), _pb = new V3();
  function fillPatch(p, A, B, nrm, billow, scallop, taper = 1) {
    const pos = p.g.attributes.position.array;
    for (let a = 0; a < p.nA; a++) for (let b = 0; b < p.nB; b++) {
      const u = a / (p.nA - 1), v = b / (p.nB - 1);
      const u2 = u * (1 - scallop * Math.sin(PI * v) * smooth(0.55, 1.0, u));
      A(u2, _pa); B(u2, _pb); const span = _pa.distanceTo(_pb);
      const P = _pa.lerp(_pb, v); P.addScaledVector(nrm, billow * span * 0.16 * Math.sin(PI * v) * Math.pow(Math.sin(PI * Math.min(1, u2 * taper)), 0.7));
      P.toArray(pos, (a * p.nB + b) * 3);
    }
    gridNormals(pos, p.g.attributes.normal.array, p.nA, p.nB, false);
    p.g.attributes.position.needsUpdate = true; p.g.attributes.normal.needsUpdate = true; p.g.computeBoundingSphere();
  }

  // =====================================================================================
  // LEGS + FEET
  // =====================================================================================
  function footGeo(scale) {
    const parts = [], claws = [];
    const palm = new THREE.SphereGeometry(0.15, 20, 14); palm.scale(1.05, 0.6, 1.2); palm.translate(0, -0.02, 0.05); { const uv = palm.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 1.5); }
    const pc = new Float32Array(palm.attributes.position.count * 3); for (let i = 0; i < pc.length; i += 3) { pc[i] = 0.075; pc[i + 1] = 0.022; pc[i + 2] = 0.017; } palm.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    parts.push(palm);
    const toe = (x0, ang, len, r) => {
      const d = new V3(Math.sin(ang), 0, Math.cos(ang));
      const P = [new V3(x0 * 0.6, -0.02, 0.05), new V3(x0, -0.03, 0.12).addScaledVector(d, len * 0.3), new V3(x0, -0.06, 0.12).addScaledVector(d, len * 0.65), new V3(x0, -0.11, 0.12).addScaledVector(d, len)];
      const U = P.map(() => new V3(0, 1, 0));
      parts.push(tubeGeo(P, U, 14, 10, (s, sn, th, o) => { const rr = lerp(r, r * 0.65, sn) + 0.012 * gauss((sn - 0.5) / 0.12); o.x = Math.sin(th) * rr; o.y = Math.cos(th) * rr * 0.85; }, { colorFn: (sn, th, c) => { c[0] = 0.08; c[1] = 0.023; c[2] = 0.017; }, vFn: (sn) => sn * 3 }));
      const tip = P[3], dir = d.clone().multiplyScalar(0.8).add(new V3(0, -0.25, 0)).normalize();
      claws.push(placeGeo(hornGeo(0.2, r * 0.75, -1.3, 0, { ridges: 0, tipCol: [0.02, 0.02, 0.02], baseCol: [0.03, 0.022, 0.02] }), tip.clone().addScaledVector(dir, -0.03), dir));
    };
    toe(-0.1, -0.35, 0.4, 0.055); toe(0, 0, 0.46, 0.06); toe(0.1, 0.35, 0.4, 0.055);
    { const P = [new V3(0, -0.02, -0.02), new V3(0, -0.05, -0.12), new V3(0, -0.08, -0.2)], U = P.map(() => new V3(0, 1, 0)); parts.push(tubeGeo(P, U, 8, 8, (s, sn, th, o) => { const rr = lerp(0.045, 0.03, sn); o.x = Math.sin(th) * rr; o.y = Math.cos(th) * rr; }, { colorFn: (sn, th, c) => { c[0] = 0.08; c[1] = 0.023; c[2] = 0.017; } }));
      claws.push(placeGeo(hornGeo(0.13, 0.03, -1.2, 0, { ridges: 0, tipCol: [0.02, 0.02, 0.02], baseCol: [0.03, 0.022, 0.02] }), new V3(0, -0.08, -0.19), new V3(0, -0.35, -1))); }
    const sk = mergeGeometries(parts), cl = mergeGeometries(claws); sk.scale(scale, scale, scale); cl.scale(scale, scale, scale);
    return { sk, cl };
  }
  const LEGS = [
    { name: 'foreL', side: 1, fore: true, hip: new V3(0.52, -0.5, 0.3), lens: [1.05, 0.95, 0.32], target: new V3(0.95, 0.2, 1.0 + 0.6), meta: new V3(0, 0.98, -0.2), pole: -1, rFn: curve1([[0, 0.46], [0.35, 0.44], [0.85, 0.38], [1.3, 0.27], [1.42, 0.27], [1.85, 0.24], [2.3, 0.17], [2.4, 0.17], [2.67, 0.15]]), foot: 1.0 },
    { name: 'foreR', side: -1, fore: true, hip: new V3(-0.52, -0.5, 0.3), lens: [1.05, 0.95, 0.32], target: new V3(-0.95, 0.2, 1.0 + 0.6), meta: new V3(0, 0.98, -0.2), pole: -1, rFn: null, foot: 1.0 },
    { name: 'hindL', side: 1, fore: false, hip: new V3(0.55, -0.22, 0.05), lens: [1.2, 1.15, 0.6], target: new V3(1.0, 0.21, 1.0 - 2.25), meta: new V3(0, 0.85, -0.53), pole: 1, rFn: curve1([[0, 0.66], [0.3, 0.6], [0.95, 0.45], [1.5, 0.29], [1.62, 0.28], [2.15, 0.23], [2.7, 0.16], [3.3, 0.14]]), foot: 1.12 },
    { name: 'hindR', side: -1, fore: false, hip: new V3(-0.55, -0.22, 0.05), lens: [1.2, 1.15, 0.6], target: new V3(-1.0, 0.21, 1.0 - 2.25), meta: new V3(0, 0.85, -0.53), pole: 1, rFn: null, foot: 1.12 },
  ];
  LEGS[1].rFn = LEGS[0].rFn; LEGS[3].rFn = LEGS[2].rFn;
  const footF = footGeo(1.25), footH = footGeo(1.3);
  for (const L of LEGS) {
    L.chain = new Chain();
    L.sweep = new Sweep(46, 18, (s, sn, th, o) => { const r = L.rFn(s), fl = smooth(1.3, 0.2, s) * 0.22; o.x = Math.sin(th) * r * (1 + fl); o.y = Math.cos(th) * r * (1 - fl); }, skinMat,
      { vFn: (sn) => sn * 14, uScale: 0.7, colorFn: (sn, th, c) => { const fr = smooth(-0.5, 0.8, Math.cos(th)); c[0] = lerp(0.2, 0.11, fr * smooth(0.0, 0.4, sn)); c[1] = 0.04; c[2] = 0.027; } });
    root.add(L.sweep.mesh);
    const fg = L.fore ? footF : footH;
    L.footG = new THREE.Group(); L.footG.add(new THREE.Mesh(fg.sk, skinMat)); L.footG.add(new THREE.Mesh(fg.cl, clawMat)); root.add(L.footG);
    L.pts = Array.from({ length: 8 }, () => new V3()); L.ups = Array.from({ length: 8 }, () => new V3());
    // forearm spikes on forelimbs
    if (L.fore) { L.spk = new THREE.Mesh(mergeGeometries([0, 1, 2].map(i => placeGeo(hornGeo(0.16 - i * 0.03, 0.03, 0.4, 0), new V3(0, 0, -0.25 - i * 0.22), new V3(0, -0.5, -0.86)))), hornMat); root.add(L.spk); }
  }

  // =====================================================================================
  // POSES
  // =====================================================================================
  const W_SPREAD = { rake: 0, elev: 0.12, sweep: 0.12, twist: 0.0, elbow: 0.55, wrist: 0.5, spread: 1, curl: 0.05, billow: 0.55, droop: 0.04 };
  const W_FOLD = { rake: 0.55, elev: 1.3, sweep: 0.12, twist: 0.0, elbow: 2.2, wrist: 3.4, spread: 0.06, curl: 0, billow: 0.03, droop: 0 };
  const W_HALF = { rake: 0.5, elev: 1.15, sweep: 0.2, twist: 0.0, elbow: 2.05, wrist: 3.05, spread: 0.2, curl: 0, billow: 0.1, droop: 0.02 };
  const LEG_TUCK = { f: [1.45, -1.35, 0.2], h: [1.15, 1.95, 2.25], fp: -0.4 };
  const BASE = {
    rx: 0, ry: 2.25, rz: 1.0, pitch: 0.06, yaw: 0, roll: 0,
    torsoBend: -0.02, torsoYaw: 0,
    neckLift: 1.05, neckCurl: 0.95, neckYaw: 0, neckWaveA: 0, neckWaveP: 0,
    headPitch: 0.0, headYaw: 0, headRoll: 0,
    jaw: 0.02, throat: 0.25, belly: 0.18, mouthGlow: 0.15, eye: 1, breathe: 0, tongue: 0,
    tailLift: -0.5, tailCurve: 0.5, tailYawBias: 0.6, tailYawA: 0.0, tailYawP: 0, tailWaveA: 0, tailWaveP: 0,
    wL: { ...W_HALF }, wR: { ...W_HALF },
    ground: 1, legF: [...LEG_TUCK.f], legH: [...LEG_TUCK.h], footPitch: LEG_TUCK.fp, dangleA: 0, dangleP: 0, fire: 0,
  };
  function lerpPose(a, b, k) {
    if (typeof a === 'number') return lerp(a, b, k);
    if (Array.isArray(a)) return a.map((v, i) => lerpPose(v, b[i], k));
    const o = {}; for (const key in a) o[key] = lerpPose(a[key], b[key], k); return o;
  }
  const clone = (p) => JSON.parse(JSON.stringify(p));

  function poseIdle(t) {
    const p = clone(BASE), P = 7.0, ph = TAU * t / P, br = Math.sin(TAU * t / 3.5);
    p.breathe = br; p.ry += 0.025 * br; p.pitch += 0.008 * br;
    p.neckLift += 0.03 * Math.sin(TAU * t / 3.5 - 0.6); p.headPitch += 0.02 * Math.sin(TAU * t / 3.5 - 1.0);
    p.headYaw = 0.12 * Math.sin(ph) + 0.03 * Math.sin(2 * ph + 1); p.neckYaw = 0.1 * Math.sin(ph - 0.5);
    p.tailYawA = 0.035; p.tailYawP = ph; p.tailYawBias = 0.6 + 0.12 * Math.sin(ph);
    p.throat = 0.25 + 0.06 * br; p.belly = 0.18 + 0.05 * br;
    p.wL.elev += 0.015 * br; p.wR.elev += 0.015 * br;
    return p;
  }
  // flap cycle: warped phase w so the downstroke is faster than the upstroke
  const warp = (u) => u + 0.45 * (1 - Math.cos(TAU * u)) / TAU;
  function flapWing(w, amp = 1, fold = 1) {
    const c = Math.cos(TAU * w), s = Math.sin(TAU * w), fd = Math.pow(Math.max(0, -s), 1.15) * fold;
    return {
      rake: 0, elev: 0.26 + 0.72 * amp * c, sweep: 0.12 - 0.14 * s + 0.22 * fd, twist: -0.22 * s - 0.05,
      elbow: 0.55 + 1.2 * fd, wrist: 0.5 + 1.75 * fd, spread: 1 - 0.68 * fd, curl: 0.05 + 0.16 * Math.sin(TAU * w - 0.4),
      billow: (0.35 + 0.75 * Math.max(0, Math.sin(TAU * w - 0.2))) * (1 - 0.7 * fd) - 0.15 * fd, droop: 0.04 + 0.06 * c,
    };
  }
  function poseFly(t, P = 1.4) {
    const p = clone(BASE), u = ((t / P) % 1 + 1) % 1, w = warp(u), ph = TAU * w;
    p.ground = 0; p.ry = 3.6 - 0.24 * Math.cos(ph - 0.5); p.rz = 0.6; p.pitch = 0.02 + 0.045 * Math.sin(ph - 1.0);
    p.neckLift = 0.4; p.neckCurl = 0.42; p.neckWaveA = 0.1; p.neckWaveP = ph - 1.3; p.headPitch = -0.02 - 0.05 * Math.sin(ph - 1.8);
    p.tailLift = -0.06; p.tailCurve = 0.02; p.tailYawBias = 0; p.tailWaveA = 0.07; p.tailWaveP = ph - 2.2; p.tailYawA = 0.012; p.tailYawP = ph * 0.5 * 0;
    p.torsoBend = 0.03 * Math.sin(ph - 0.8);
    p.wL = flapWing(w); p.wR = flapWing(w);
    p.legF = [...LEG_TUCK.f]; p.legH = [...LEG_TUCK.h]; p.footPitch = LEG_TUCK.fp;
    p.breathe = 0.5 * Math.sin(ph - 1); p.jaw = 0.04;
    return p;
  }
  function poseGlide(t) {
    const p = clone(BASE), P = 6, ph = TAU * t / P;
    p.ground = 0; p.ry = 3.6 + 0.12 * Math.sin(ph); p.rz = 0.6; p.roll = 0.11 * Math.sin(ph); p.pitch = 0.03 + 0.03 * Math.sin(ph + 1.2); p.yaw = 0.04 * Math.sin(ph - 0.6);
    p.neckLift = 0.4; p.neckCurl = 0.42; p.neckYaw = -0.08 * Math.sin(ph - 0.5); p.headRoll = -0.1 * Math.sin(ph - 0.3); p.headYaw = -0.06 * Math.sin(ph - 0.8);
    p.tailLift = -0.06; p.tailCurve = 0.04; p.tailYawBias = -0.25 * Math.sin(ph - 1.0); p.tailWaveA = 0.03; p.tailWaveP = 2 * ph;
    const g = (k) => ({ ...W_SPREAD, elev: 0.16 + 0.05 * Math.sin(2 * ph + k) + k * 0.06 * Math.sin(ph), twist: -0.03 + k * 0.07 * Math.sin(ph + 0.4), billow: 0.6 + 0.12 * Math.sin(2 * ph + 1 + k), curl: 0.08 + 0.03 * Math.sin(2 * ph + k) });
    p.wL = g(1); p.wR = g(-1);
    p.legF = [...LEG_TUCK.f]; p.legH = [...LEG_TUCK.h]; p.footPitch = LEG_TUCK.fp; p.breathe = Math.sin(TAU * t / 3);
    return p;
  }
  function poseHover(t, P = 1.2) {
    const p = clone(BASE), u = ((t / P) % 1 + 1) % 1, w = warp(u), ph = TAU * w;
    p.ground = 0; p.ry = 4.2 - 0.2 * Math.cos(ph - 0.6); p.rz = 0.4; p.pitch = 0.85 + 0.04 * Math.sin(ph - 1.2);
    p.torsoBend = 0.05;
    p.neckLift = -0.05; p.neckCurl = 0.55; p.neckWaveA = 0.07; p.neckWaveP = ph - 1.4; p.headPitch = -0.25;
    p.tailLift = -0.55; p.tailCurve = -0.2; p.tailYawBias = 0.15; p.tailWaveA = 0.06; p.tailWaveP = ph - 2.4; p.tailYawA = 0.02; p.tailYawP = ph;
    const fw = flapWing(w, 1.1, 0.8); fw.sweep -= 0.35; fw.elev -= 0.1; fw.twist -= 0.25;
    p.wL = fw; p.wR = { ...fw };
    const pt = p.pitch;
    p.legF = [pt + 0.35, pt - 0.5, pt + 0.15]; p.legH = [pt - 0.25, pt + 0.6, pt + 0.1]; p.footPitch = 0.5; p.dangleA = 0.08; p.dangleP = ph - 2.0;
    p.breathe = 0.5 * Math.sin(ph - 1);
    return p;
  }
  // roar / breathe_fire are overlays on a base action (default idle_ground)
  function overlayRoar(base, t) {
    const p = clone(base), D = 2.0;
    const e = smooth(0.0, 0.45, t) * smooth(D, 1.55, t), ant = gauss((t - 0.18) / 0.14) * (t < 0.45 ? 1 : 0);
    const open = smooth(0.3, 0.6, t) * smooth(D - 0.05, 1.6, t), shake = Math.sin(t * 38) * 0.025 * smooth(0.6, 0.8, t) * smooth(1.6, 1.4, t);
    p.neckLift += 0.45 * e - 0.15 * ant; p.neckCurl += -0.15 * e; p.headPitch += 0.55 * e - 0.15 * ant + shake; p.headYaw = lerp(p.headYaw, 0, e) + shake * 0.6; p.headRoll += shake * 0.8;
    p.pitch += 0.1 * e; p.ry += 0.15 * e * p.ground;
    p.jaw = lerp(p.jaw, 0.9, open); p.tongue = 0.5 * open; p.throat = lerp(p.throat, 1.3, open); p.mouthGlow = lerp(p.mouthGlow, 1.2, open); p.belly += 0.4 * open; p.eye = 1 + 0.6 * open;
    p.wL = lerpPose(p.wL, { ...W_HALF, elev: 0.75, sweep: 0.55, elbow: 1.5, wrist: 1.5, spread: 0.65, billow: 0.3 }, e * (p.ground)); p.wR = lerpPose(p.wR, { ...W_HALF, elev: 0.75, sweep: 0.55, elbow: 1.5, wrist: 1.5, spread: 0.65, billow: 0.3 }, e * p.ground);
    p.tailYawA += 0.05 * e; p.breathe = lerp(p.breathe, 1.2, smooth(0.0, 0.4, t) * smooth(0.9, 0.5, t));
    return p;
  }
  function overlayFire(base, t) {
    const p = clone(base), D = 3.4;
    const ant = smooth(0.0, 0.6, t) * smooth(0.82, 0.62, t), thrust = smooth(0.58, 0.82, t) * smooth(D, 2.85, t);
    const open = smooth(0.58, 0.78, t) * smooth(3.05, 2.85, t), hold = smooth(0.8, 0.9, t) * smooth(2.9, 2.8, t);
    const flick = 0.06 * Math.sin(t * 23) + 0.04 * Math.sin(t * 37 + 1);
    const sweepY = 0.13 * Math.sin((t - 0.85) * 1.6) * hold;
    p.neckLift += 0.35 * ant - 0.05 * thrust; p.neckCurl += 0.3 * ant - 0.2 * thrust; p.headPitch += 0.3 * ant - 0.16 * thrust; p.pitch += 0.08 * ant + 0.02 * thrust;
    p.neckYaw = lerp(p.neckYaw, sweepY, thrust); p.headYaw = lerp(p.headYaw, sweepY * 0.6, thrust);
    p.headPitch += 0.015 * Math.sin(t * 31) * hold;
    p.breathe = lerp(p.breathe, 1.6, ant) * (1 - thrust) + thrust * lerp(1.0, -0.6, smooth(0.8, 2.8, t));
    const glow = Math.max(smooth(0.0, 0.6, t) * 0.85 * smooth(3.3, 2.9, t), open * (1 + flick));
    p.jaw = lerp(p.jaw, 1.0, open); p.tongue = -0.3 * open; p.throat = lerp(p.throat, 1.9, glow); p.belly = lerp(p.belly, 0.9, glow); p.mouthGlow = lerp(p.mouthGlow, 2.2, glow); p.eye = 1 + 0.8 * glow;
    p.fire = hold * (1 + flick * 0.5) + open * 0.0;
    p.fire = clamp(smooth(0.72, 0.86, t) * smooth(2.95, 2.8, t), 0, 1);
    p.wL = lerpPose(p.wL, { ...W_HALF, elev: 0.68, sweep: 0.75, elbow: 1.7, wrist: 1.7, spread: 0.55, billow: 0.25 }, Math.max(ant, thrust) * p.ground);
    p.wR = lerpPose(p.wR, { ...W_HALF, elev: 0.68, sweep: 0.75, elbow: 1.7, wrist: 1.7, spread: 0.55, billow: 0.25 }, Math.max(ant, thrust) * p.ground);
    return p;
  }
  function poseLand(t) {
    const D = 2.5, idle = poseIdle(t - D);
    // air phase: two big braking beats, body pitching up into a flare, legs reaching
    const P = 0.95, u = ((t / P) % 1 + 1) % 1, w = warp(u);
    const air = poseFly(t, P);
    const k = smooth(0, 1.7, t);
    air.ry = lerp(7.5, 2.3, smooth(0.0, 1.75, t)) + air.ry - 3.6; air.rz = lerp(-6.0, 1.0, 1 - Math.pow(1 - clamp(t / 1.75, 0, 1), 2));
    air.pitch = lerp(0.1, 0.55, smooth(0.3, 1.3, t)) * (1 - smooth(1.5, 2.0, t)) + 0.04;
    const fw = flapWing(w, 1.15, 0.7); fw.sweep -= 0.35 * k; fw.twist -= 0.3 * k; air.wL = fw; air.wR = { ...fw };
    air.neckLift = lerp(0.4, 0.9, k); air.neckCurl = lerp(0.42, 1.1, k); air.headPitch = -0.1;
    air.tailLift = lerp(-0.06, -0.5, k); air.tailCurve = lerp(0.02, 0.4, k);
    const reach = smooth(0.6, 1.4, t);
    air.legF = lerpPose(LEG_TUCK.f, [0.25, -0.3, 0.1], reach); air.legH = lerpPose(LEG_TUCK.h, [-0.2, 0.5, 0.1], reach); air.footPitch = lerp(LEG_TUCK.fp, 0.2, reach);
    air.ground = smooth(1.35, 1.75, t);
    // settle: crouch absorb then rise into idle
    const crouch = gauss((t - 1.95) / 0.22) * 0.32;
    air.ry -= crouch;
    const pose = lerpPose(air, idle, smooth(1.55, D, t));
    pose.ground = smooth(1.35, 1.75, t); pose.ry -= crouch * smooth(1.55, 1.9, t) * smooth(D, 2.2, t);
    // wings fold late with a little follow-through
    const fold = smooth(1.75, D, t);
    pose.wL = lerpPose(air.wL, idle.wL, fold); pose.wR = lerpPose(air.wR, idle.wR, fold);
    return t >= D ? idle : pose;
  }
  function computePose(t, action) {
    const parts = String(action || 'idle_ground').split('+');
    let base = parts[0], ov = parts[1];
    if (base === 'roar' || base === 'breathe_fire') { ov = base; base = 'idle_ground'; }
    let p;
    switch (base) {
      case 'fly': p = poseFly(t); break;
      case 'glide': p = poseGlide(t); break;
      case 'hover': p = poseHover(t); break;
      case 'land': p = poseLand(t); break;
      default: p = poseIdle(t);
    }
    if (ov === 'roar') p = overlayRoar(p, t);
    if (ov === 'breathe_fire') p = overlayFire(p, t);
    return p;
  }

  // =====================================================================================
  // APPLY POSE
  // =====================================================================================
  const nP = Array.from({ length: NN + 1 }, () => new V3()), nQ = Array.from({ length: NN + 1 }, () => new Q());
  const bP = Array.from({ length: NB + 1 }, () => new V3()), bQ = Array.from({ length: NB + 1 }, () => new Q());
  const chainP = Array.from({ length: NN + NB + 2 }, () => new V3()), chainU = Array.from({ length: NN + NB + 2 }, () => new V3());
  const chest = new THREE.Object3D(); chest.name = 'chest'; root.add(chest);
  const tailTip = new THREE.Object3D(); tailTip.name = 'tailTip'; root.add(tailTip);
  const wing3 = new V3();
  const FS = mkF();
  function frameAtX(x, F) { return bodyChain.eval(x + BACK_LEN, F); }

  function solveWing(W, wp, rootP, rootQ) {
    const sd = W.side;
    const tr = (v) => { const r = v.clone(); r.x *= sd; return r.applyQuaternion(rootQ).add(rootP); };
    const trd = (v) => { const r = v.clone(); r.x *= sd; return r.applyQuaternion(rootQ); };
    const S = WING.S.clone();
    const q0 = qy(wp.sweep).multiply(qz(wp.elev)).multiply(qy(wp.rake || 0)).multiply(qx(wp.twist));
    const E = S.clone().add(new V3(WING.Lh, 0, 0).applyQuaternion(q0));
    const q1 = q0.clone().multiply(qy(-wp.elbow));
    const Wr = E.clone().add(new V3(WING.Lf, 0, 0).applyQuaternion(q1));
    const q2 = q1.clone().multiply(qy(wp.wrist));
    const nrmL = new V3(0, 1, 0).applyQuaternion(q1);
    const fingers = WING.fingers.map((L, k) => {
      const a = WING.fAng[k] * wp.spread + WING.fBunch[k] * (1 - wp.spread);
      const qk = q2.clone().multiply(qy(a)).multiply(qz(-wp.droop * (0.6 + 0.4 * k)));
      const M = Wr.clone().add(new V3(L * 0.55, 0, 0).applyQuaternion(qk));
      const qk2 = qk.clone().multiply(qz(wp.curl * (1.1 - k * 0.15)));
      const T = M.clone().add(new V3(L * 0.45, 0, 0).applyQuaternion(qk2));
      return [tr(Wr), tr(M), tr(T)];
    });
    const Sin = tr(S.clone().add(new V3(-0.32, -0.2, -0.05))), So = tr(S), Eo = tr(E), Wo = tr(Wr), nrm = trd(nrmL).normalize();
    // arm tube
    const up = nrm;
    W.arm.update(W.armChain.set([Sin, So, So.clone().lerp(Eo, 0.5), Eo, Eo.clone().lerp(Wo, 0.5), Wo], [up, up, up, up, up, up]));
    W.fingers.forEach((f, k) => { const [a, m, b] = fingers[k]; f.sw.update(f.ch.set([a, a.clone().lerp(m, 0.5), m, m.clone().lerp(b, 0.5), b], [up, up, up, up, up])); });
    // body attachment line (upper flank) from shoulder to hip
    const bodyLine = [So];
    for (const x of [-0.3, -0.8, -1.3, -1.8, -2.3, -2.6]) {
      frameAtX(x, FS); const th = 0.95, w = PW(x), h = PH(x);
      bodyLine.push(FS.p.clone().addScaledVector(FS.R, sd * w * Math.sin(th) * 1.02).addScaledVector(FS.U, h * Math.cos(th) + PCY(x)));
    }
    frameAtX(1.0, FS);
    const neckPt = FS.p.clone().addScaledVector(FS.R, sd * PW(1.0) * 0.85).addScaledVector(FS.U, PH(1.0) * 0.5);
    const bil = wp.billow;
    fillPatch(W.pPro, polyFn([So, Eo, Wo]), polyFn([neckPt, neckPt.clone().lerp(Wo, 0.5), Wo]), nrm, bil * 0.4, 0.0);
    fillPatch(W.pPlag, polyFn([So, Eo, Wo, fingers[3][1], fingers[3][2]]), polyFn(bodyLine), nrm, bil, 0.22);
    for (let k = 0; k < 3; k++) fillPatch(W.pChiro[k], polyFn(fingers[k]), polyFn(fingers[k + 1]), nrm, bil * 0.8, 0.16 + k * 0.03);
    // thumb + elbow spike
    const thumbDir = trd(new V3(0.2, -0.35, 1).applyQuaternion(q1)).normalize();
    W.thumb.position.copy(Wo); W.thumb.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new V3(), thumbDir.clone().negate(), nrm));
    const elbDir = trd(new V3(-0.7, 0.3, -0.6).applyQuaternion(q0)).normalize();
    W.elbowSpike.position.copy(Eo); W.elbowSpike.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new V3(), elbDir.clone().negate(), nrm));
    W.part.position.copy(So); W.part.quaternion.copy(rootQ).multiply(q0); if (sd < 0) { /* mirrored side: keep orientation readable */ W.part.quaternion.copy(rootQ).multiply(qy(-wp.sweep).multiply(qz(-wp.elev))).multiply(qy(PI)); }
    return { So, Eo, Wo, tips: fingers.map(f => f[2]) };
  }

  function solveLeg(L, p, t, frames) {
    const F = L.fore ? frames.chest : frames.pelvis;
    const sd = L.side;
    const H = F.p.clone().addScaledVector(F.R, L.hip.x).addScaledVector(F.U, L.hip.y).addScaledVector(F.T, L.hip.z);
    const Hin = H.clone().addScaledVector(F.U, L.fore ? 0.45 : 0.55).addScaledVector(F.R, -sd * 0.22);
    const [l1, l2, l3] = L.lens;
    // FK (flight)
    const ang = L.fore ? p.legF : p.legH; const dng = p.dangleA * Math.sin(p.dangleP + (L.fore ? 0 : 0.8) + (sd > 0 ? 0 : 0.4));
    const dir = (a) => F.U.clone().multiplyScalar(-Math.cos(a)).addScaledVector(F.T, -Math.sin(a)).addScaledVector(F.R, sd * 0.12).normalize();
    const Kf = H.clone().addScaledVector(dir(ang[0] + dng), l1), Af = Kf.clone().addScaledVector(dir(ang[1] + dng * 1.6), l2), Ff = Af.clone().addScaledVector(dir(ang[2] + dng * 2.2), l3);
    let K = Kf, A = Af, Fo = Ff;
    if (p.ground > 0.001) {
      const T = L.target.clone(); T.x = L.target.x; // planted foot (object space)
      const Ag = T.clone().addScaledVector(L.meta.clone().normalize(), l3);
      const d0 = Ag.clone().sub(H), d = clamp(d0.length(), Math.abs(l1 - l2) + 0.05, l1 + l2 - 0.02), dn = d0.normalize();
      const Ar = H.clone().addScaledVector(dn, d);
      const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
      const pole = F.T.clone().multiplyScalar(L.pole).addScaledVector(F.R, sd * 0.25); pole.addScaledVector(dn, -pole.dot(dn)).normalize();
      const Kg = H.clone().addScaledVector(dn, a).addScaledVector(pole, hh);
      const Fg = Ar.clone().addScaledVector(L.meta.clone().normalize(), -l3);
      const g = p.ground;
      K = Kf.clone().lerp(Kg, g); A = Af.clone().lerp(Ar, g); Fo = Ff.clone().lerp(Fg, g);
    }
    const P = L.pts, U = L.ups;
    P[0].copy(Hin); P[1].copy(H); P[2].copy(H).lerp(K, 0.5); P[3].copy(K); P[4].copy(K).lerp(A, 0.5); P[5].copy(A); P[6].copy(A).lerp(Fo, 0.5); P[7].copy(Fo);
    for (const u of U) u.copy(F.R);
    L.sweep.update(L.chain.set(P, U));
    // foot orientation
    const lastDir = Fo.clone().sub(A).normalize();
    const Yf = lastDir.clone().negate(); const Zf = new V3().crossVectors(F.R, Yf).normalize(); const Xf = new V3().crossVectors(Yf, Zf);
    const qF = new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(Xf, Yf, Zf)).multiply(qx(p.footPitch));
    const fwd = F.T.clone(); fwd.y = 0; fwd.normalize(); const Xg = new V3().crossVectors(new V3(0, 1, 0), fwd);
    const qG = new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(Xg, new V3(0, 1, 0), fwd));
    L.footG.position.copy(Fo); L.footG.quaternion.copy(qF).slerp(qG, p.ground);
    if (L.spk) { const fa = A.clone().sub(K).normalize(); L.spk.position.copy(A); L.spk.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new V3(), fa, F.T.clone().multiplyScalar(-1))); }
  }

  const spikeM = new THREE.Matrix4(), spikeS = new V3();
  function applyPose(p, t) {
    state.breathe = p.breathe;
    // ---- spine ----
    const rootQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-p.pitch, p.yaw, p.roll, 'YXZ'));
    const rootP = new V3(p.rx, p.ry, p.rz);
    nP[0].copy(rootP); nQ[0].copy(rootQ);
    for (let i = 0; i < NN; i++) {
      const u = i / (NN - 1);
      const w1 = (1 - u) * (1 - u) / 4.3, w2 = u * u / 4.0;
      const up = p.neckLift * w1 - p.neckCurl * w2 + p.neckWaveA * Math.sin(p.neckWaveP - u * 2.2) * 0.25;
      const yw = p.neckYaw / NN;
      nQ[i + 1].copy(nQ[i]).multiply(qx(-up)).multiply(qy(yw));
      nP[i + 1].copy(nP[i]).add(new V3(0, 0, NECK_SEGS[i]).applyQuaternion(nQ[i + 1]));
    }
    bP[0].copy(rootP); bQ[0].copy(rootQ);
    for (let j = 0; j < NB; j++) {
      let up = 0, yw = 0;
      if (j < PELVIS) { up = p.torsoBend / PELVIS; yw = p.torsoYaw / PELVIS; }
      else {
        const k = j - PELVIS, kn = k / 23;
        up = p.tailLift * (k < 6 ? 1 / 6 : 0) + p.tailCurve / 18 * (k >= 6 ? 1 : 0) + p.tailWaveA * Math.sin(p.tailWaveP - kn * 3.2) * (0.3 + kn) * 0.5;
        yw = p.tailYawBias / 24 * Math.sin(kn * PI) * 1.5 + p.tailYawA * Math.sin(p.tailYawP - kn * 4.0) * (0.4 + kn);
      }
      bQ[j + 1].copy(bQ[j]).multiply(qx(up)).multiply(qy(yw));
      bP[j + 1].copy(bP[j]).add(new V3(0, 0, -BACK_SEGS[j]).applyQuaternion(bQ[j + 1]));
    }
    // head frame
    const hQ = nQ[NN].clone().multiply(qx(-p.headPitch)).multiply(qy(p.headYaw)).multiply(qz(p.headRoll));
    head.position.copy(nP[NN]); head.quaternion.copy(hQ);
    // chain tail tip -> root -> head ext
    let c = 0;
    for (let j = NB; j >= 1; j--) { chainP[c].copy(bP[j]); chainU[c].set(0, 1, 0).applyQuaternion(bQ[j]); c++; }
    for (let i = 0; i <= NN; i++) { chainP[c].copy(nP[i]); chainU[c].set(0, 1, 0).applyQuaternion(i === NN ? hQ : nQ[i]); c++; }
    chainP[c].copy(nP[NN]).add(new V3(0, 0, HEAD_EXT).applyQuaternion(hQ)); chainU[c].set(0, 1, 0).applyQuaternion(hQ); c++;
    bodyChain.set(chainP.slice(0, c), chainU.slice(0, c));
    body.update(bodyChain);
    belly.update(bodyChain, BS0, BS1);
    // spikes
    spikeStations.forEach((st, i) => {
      frameAtX(st.x, FS); const h = PH(st.x) * (1 + state.breathe * 0.05 * gauss((st.x + 0.4) / 1.0)) * relief(st.x, 0) + PCY(st.x) - 0.04;
      const pos = FS.p.clone().addScaledVector(FS.U, h);
      spikeM.makeBasis(FS.R, FS.U, FS.T).scale(spikeS.setScalar(st.sz)).setPosition(pos); spikes.setMatrixAt(i, spikeM);
    });
    spikes.instanceMatrix.needsUpdate = true;
    // frames for limbs
    const chestF = { p: rootP.clone(), T: new V3(0, 0, 1).applyQuaternion(rootQ), U: new V3(0, 1, 0).applyQuaternion(rootQ), R: new V3(1, 0, 0).applyQuaternion(rootQ) };
    const pf = mkF(); frameAtX(-2.4, pf); const pelvisF = { p: pf.p.clone(), T: pf.T.clone(), U: pf.U.clone(), R: pf.R.clone() };
    chest.position.copy(rootP); chest.quaternion.copy(rootQ);
    tailTip.position.copy(bP[NB]); tailTip.quaternion.copy(bQ[NB]).multiply(qy(PI));
    // wings
    solveWing(wingL, p.wL, rootP, rootQ); solveWing(wingR, p.wR, rootP, rootQ);
    // legs
    for (const L of LEGS) solveLeg(L, p, t, { chest: chestF, pelvis: pelvisF });
    // head internals
    const jawAng = 0.05 + 0.72 * clamp(p.jaw, 0, 1.1);
    jaw.rotation.x = jawAng; updateCheeks(jawAng); updateTongue(p.tongue);
    throat.scale.set(1.1, 0.5 + 1.6 * clamp(p.jaw, 0, 1), 1); throat.position.y = -0.03 - 0.17 * clamp(p.jaw, 0, 1);
    mouth.rotation.x = jawAng * 0.42; mouth.userData.fire = p.fire;
    heatU.uThroat.value = 0.3 + 1.7 * p.throat; heatU.uBelly.value = 0.25 + 1.0 * p.belly;
    fleshMat.emissiveIntensity = 0.05 + 0.35 * p.mouthGlow; tongueMat.emissiveIntensity = 0.02 + 0.15 * p.mouthGlow; throatMat.emissiveIntensity = 0.3 + 1.6 * p.mouthGlow;
    toothMat.emissiveIntensity = 0.03 * p.mouthGlow;
    mouthLight.intensity = 0.9 * p.mouthGlow * clamp(p.jaw * 1.5, 0.1, 1);
    eyeMat.emissiveIntensity = 2.0 * p.eye;
  }

  const api = {
    object: root, height: 5.2,
    frame: { target: [0, 2.8, -1.4], dist: 28 },
    actions: ['fly', 'glide', 'hover', 'roar', 'breathe_fire', 'land', 'idle_ground'],
    parts: { mouth, head, chest, wingL: wingL.part, wingR: wingR.part, tailTip },
    durations: { fly: 1.4, glide: 6.0, hover: 1.2, roar: 2.0, breathe_fire: 3.4, land: 2.5, idle_ground: 7.0 },
    update(t, action) {
      let a = String(action || 'idle_ground'), cam = null;
      const at = a.indexOf('@'); if (at >= 0) { cam = a.slice(at + 1); a = a.slice(0, at); }
      if (a === 'idle') a = 'idle_ground';
      const p = computePose(t, a); applyPose(p, t);
      // test-only framing helpers: "<action>@head" (front head close-up), "@wide"
      if (cam === 'head') { root.updateMatrixWorld(true); const hp = new V3(0, 0.15, 0.55).applyMatrix4(head.matrixWorld); this.frame = { target: hp.toArray(), dist: 5.6 }; }
      else if (cam === 'wide') this.frame = { target: [0, 3.4, -0.8], dist: 40 };
      else this.frame = { target: [0, 2.8, -1.4], dist: 28 };
    },
  };
  api.update(0, 'idle_ground');
  return api;
}
