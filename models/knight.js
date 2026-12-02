// models/knight.js — ARMOURER agent.
// Original plate-armoured knight, procedurally modelled + rigged (Group hierarchy, analytic 2-bone IK),
// procedural PBR textures, per-frame procedural cloth tabard + horsehair plume. update(t, action) is pure.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export async function build(THREE, { renderer } = {}) {
  const V3 = THREE.Vector3, Q = THREE.Quaternion, M4 = THREE.Matrix4;
  const PI = Math.PI, TAU = PI * 2;
  // ---------------------------------------------------------------- utils
  let seed = 90210;
  const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const sstep5 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
  const gauss = (x, w) => Math.exp(-(x / w) * (x / w));
  const angd = (a, b) => { let d = a - b; while (d > PI) d -= TAU; while (d < -PI) d += TAU; return d; };
  const val = (f, y) => (typeof f === 'function' ? f(y) : f);
  function tbl(pts) { // smooth (Hermite / Catmull-Rom) 1D table
    pts = pts.slice().sort((a, b) => a[0] - b[0]);
    return x => {
      const n = pts.length; if (x <= pts[0][0]) return pts[0][1]; if (x >= pts[n - 1][0]) return pts[n - 1][1];
      let i = 0; while (x > pts[i + 1][0]) i++;
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], h = x1 - x0, t = (x - x0) / h;
      const m0 = i > 0 ? (y1 - pts[i - 1][1]) / (x1 - pts[i - 1][0]) : (y1 - y0) / h;
      const m1 = i < n - 2 ? (pts[i + 2][1] - y0) / (pts[i + 2][0] - x0) : (y1 - y0) / h;
      const t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
    };
  }
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  // ---------------------------------------------------------------- procedural textures
  const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function valueNoise(size, cells, R) {
    const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = R();
    const out = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x / size * cells, fy = y / size * cells, ix = Math.floor(fx), iy = Math.floor(fy);
      let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const x0 = ix % cells, x1 = (ix + 1) % cells, y0 = iy % cells, y1 = (iy + 1) % cells;
      const a = g[y0 * cells + x0], b = g[y0 * cells + x1], c = g[y1 * cells + x0], d = g[y1 * cells + x1];
      const top = a + (b - a) * tx, bot = c + (d - c) * tx; out[y * size + x] = top + (bot - top) * ty;
    }
    return out;
  }
  function fbm(size, base, oct, gain = 0.5) {
    const out = new Float32Array(size * size); let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++) { const n = valueNoise(size, base << o, rnd); for (let i = 0; i < out.length; i++) out[i] += n[i] * amp; tot += amp; amp *= gain; }
    for (let i = 0; i < out.length; i++) out[i] /= tot; return out;
  }
  function normalTex(h, size, strength, rep = [1, 1]) {
    const d = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
      const u = h[((y - 1 + size) % size) * size + x], dn = h[((y + 1) % size) * size + x];
      const nx = (l - r) * strength, ny = (u - dn) * strength, len = Math.hypot(nx, ny, 1), i = (y * size + x) * 4;
      d[i] = (nx / len * 0.5 + 0.5) * 255; d[i + 1] = (ny / len * 0.5 + 0.5) * 255; d[i + 2] = (1 / len * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
    const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = aniso; t.repeat.set(rep[0], rep[1]); t.needsUpdate = true; return t;
  }
  function ctex(c, srgb, rep = [1, 1]) {
    const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.repeat.set(rep[0], rep[1]); return t;
  }
  const heightsOf = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, h = new Float32Array(c.width * c.height);
    for (let i = 0; i < h.length; i++) h[i] = d[i * 4] / 255; return h; };
  function scratches(ctx, S, n, style, wmin, wmax, long = 0.2) {
    for (let i = 0; i < n; i++) {
      ctx.strokeStyle = style(); ctx.lineWidth = wmin + rnd() * (wmax - wmin); ctx.beginPath();
      const x = rnd() * S, y = rnd() * S, a = rnd() * PI, L = (6 + rnd() * 50) * (rnd() < long ? 3 : 1);
      ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a) * L / 2 + (rnd() - .5) * 8, y + Math.sin(a) * L / 2 + (rnd() - .5) * 8, x + Math.cos(a) * L, y + Math.sin(a) * L); ctx.stroke();
    }
  }
  // steel: hammer-dent height + scratches -> normal; roughness smudges; grime colour
  const S = 512;
  const steelH = (() => {
    const c = mkCanvas(S, S), x = c.getContext('2d'), n = fbm(S, 4, 5, 0.55), img = x.createImageData(S, S);
    for (let i = 0; i < S * S; i++) { const v = 128 + (n[i] - 0.5) * 110; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    x.putImageData(img, 0, 0); scratches(x, S, 320, () => `rgba(0,0,0,${0.12 + rnd() * 0.3})`, 0.5, 1.3); return heightsOf(c);
  })();
  const steelNormal = normalTex(steelH, S, 2.2);
  const steelRough = (() => {
    const c = mkCanvas(S, S), x = c.getContext('2d'); x.fillStyle = 'rgb(74,74,74)'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 140; i++) { const px = rnd() * S, py = rnd() * S, r = 15 + rnd() * 110, light = rnd() < 0.6;
      const g = x.createRadialGradient(px, py, 0, px, py, r); const c0 = light ? '150,150,150' : '40,40,40';
      g.addColorStop(0, `rgba(${c0},${0.06 + rnd() * 0.12})`); g.addColorStop(1, `rgba(${c0},0)`); x.fillStyle = g; x.fillRect(px - r, py - r, 2 * r, 2 * r); }
    scratches(x, S, 500, () => `rgba(190,190,190,${0.15 + rnd() * 0.35})`, 0.4, 1.1);
    const img = x.getImageData(0, 0, S, S); for (let i = 0; i < S * S; i++) { const v = (rnd() - 0.5) * 14; for (let k = 0; k < 3; k++) img.data[i * 4 + k] = clamp(img.data[i * 4 + k] + v, 0, 255); }
    x.putImageData(img, 0, 0); return ctex(c, false);
  })();
  const steelColor = (() => {
    const c = mkCanvas(S, S), x = c.getContext('2d'); x.fillStyle = '#ececec'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 90; i++) { const px = rnd() * S, py = rnd() * S, r = 10 + rnd() * 90;
      const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(70,62,52,${0.03 + rnd() * 0.08})`); g.addColorStop(1, 'rgba(70,62,52,0)');
      x.fillStyle = g; x.fillRect(px - r, py - r, 2 * r, 2 * r); }
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(110,62,30,${0.15 + rnd() * 0.3})`; x.beginPath(); x.arc(rnd() * S, rnd() * S, 0.6 + rnd() * 2, 0, TAU); x.fill(); }
    scratches(x, S, 200, () => `rgba(255,255,255,${0.2 + rnd() * 0.3})`, 0.4, 1.0);
    return ctex(c, true);
  })();
  // chainmail ring tile
  const mail = (() => {
    const M = 256, rows = 8, sp = M / rows, h = new Float32Array(M * M);
    for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
      let best = 0;
      for (let r = -1; r <= rows; r++) for (let cI = -1; cI <= rows; cI++) {
        const cx = (cI + (r & 1) * 0.5) * sp, cy = r * sp; const dx = x - cx, dy = (y - cy) * 1.15; if (Math.abs(dx) > sp || Math.abs(dy) > sp) continue;
        const d = Math.hypot(dx, dy), ring = 1 - Math.pow((d - sp * 0.47) / (sp * 0.16), 2);
        if (ring > 0) best = Math.max(best, ring * (0.75 + 0.25 * ((r + cI) & 1)));
      }
      h[y * M + x] = best;
    }
    const c = mkCanvas(M, M), x = c.getContext('2d'), img = x.createImageData(M, M);
    for (let i = 0; i < M * M; i++) { const v = 25 + Math.sqrt(h[i]) * 215; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    x.putImageData(img, 0, 0);
    return { normal: normalTex(h, M, 5, [7, 6]), color: ctex(c, true, [7, 6]) };
  })();
  const leather = (() => {
    const L = 256, n = fbm(L, 8, 5, 0.6), c = mkCanvas(L, L), x = c.getContext('2d'), img = x.createImageData(L, L);
    for (let i = 0; i < L * L; i++) { const v = n[i]; img.data[i * 4] = 52 + v * 40; img.data[i * 4 + 1] = 34 + v * 26; img.data[i * 4 + 2] = 22 + v * 16; img.data[i * 4 + 3] = 255; }
    x.putImageData(img, 0, 0); scratches(x, L, 120, () => `rgba(20,12,6,${0.2 + rnd() * 0.3})`, 0.5, 1.2);
    return { color: ctex(c, true), normal: normalTex(n, L, 6) };
  })();
  const grip = (() => { // spiral leather wrap
    const c = mkCanvas(128, 256), x = c.getContext('2d'); x.fillStyle = '#3a2416'; x.fillRect(0, 0, 128, 256);
    for (let i = -8; i < 24; i++) { x.strokeStyle = 'rgba(12,6,2,0.85)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, i * 16); x.lineTo(128, i * 16 + 40); x.stroke();
      x.strokeStyle = 'rgba(120,80,50,0.35)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, i * 16 + 5); x.lineTo(128, i * 16 + 45); x.stroke(); }
    return ctex(c, true);
  })();
  const cloth = (() => {
    const W = 512, H = 1024, c = mkCanvas(W, H), x = c.getContext('2d'), n = fbm(256, 8, 4, 0.6);
    const img = x.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const i = y * W + xx, v = n[(y % 256) * 256 + (xx % 256)], streak = Math.sin(xx * 0.9 + v * 6) * 3;
      let r = 214 + (v - 0.5) * 22 + streak, g = 205 + (v - 0.5) * 22 + streak, b = 184 + (v - 0.5) * 20 + streak;
      const fy = y / H; // red stripes near hem
      const stripe = (fy > 0.765 && fy < 0.775) || (fy > 0.80 && fy < 0.845) || (fy > 0.872 && fy < 0.88);
      if (stripe) { r = 132 + (v - 0.5) * 30; g = 24 + (v - 0.5) * 10; b = 20; }
      const dirt = sstep(0.55, 1.0, fy) * (0.45 + 0.55 * v); // mud toward hem
      r = lerp(r, 92, dirt * 0.55); g = lerp(g, 74, dirt * 0.55); b = lerp(b, 52, dirt * 0.55);
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    // ragged hem darkening + stains
    for (let i = 0; i < 30; i++) { const px = rnd() * W, py = H * (0.5 + rnd() * 0.5), r = 10 + rnd() * 50;
      const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(80,60,40,${0.1 + rnd() * 0.15})`); g.addColorStop(1, 'rgba(80,60,40,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, 2 * r, 2 * r); }
    const T = 128, wh = new Float32Array(T * T), wn = fbm(T, 8, 3);
    for (let y = 0; y < T; y++) for (let xx = 0; xx < T; xx++) {
      const h1 = Math.sin(PI * ((y % 4) / 4)), h2 = Math.sin(PI * ((xx % 4) / 4));
      wh[y * T + xx] = ((((xx >> 2) + (y >> 2)) & 1) ? h1 : h2) * 0.8 + wn[y * T + xx] * 0.4;
    }
    return { color: ctex(c, true), normal: normalTex(wh, T, 0.6, [22, 40]) };
  })();
  const shieldTex = (() => {
    const W = 512, H = 656, c = mkCanvas(W, H), x = c.getContext('2d'), n = fbm(256, 4, 5, 0.6);
    const img = x.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const i = y * W + xx, v = n[(y % 256) * 256 + (xx % 256)], grain = Math.sin(xx * 0.35 + v * 9) * 5;
      const edge = Math.min(xx, W - xx) / W; const vig = 1 - 0.25 * (1 - sstep(0, 0.18, edge));
      img.data[i * 4] = (138 + (v - 0.5) * 40 + grain) * vig; img.data[i * 4 + 1] = (22 + (v - 0.5) * 10) * vig; img.data[i * 4 + 2] = (18 + (v - 0.5) * 8) * vig; img.data[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    // original device: white tower with gate, on red
    const cx = W / 2, white = '#e4ddcb';
    x.fillStyle = white;
    x.fillRect(cx - 62, 190, 124, 320);                      // tower body
    x.fillRect(cx - 80, 160, 160, 36);                       // parapet
    for (let k = 0; k < 4; k++) x.fillRect(cx - 80 + k * 44, 122, 28, 40); // merlons
    x.fillRect(cx - 92, 505, 184, 26);                       // plinth
    x.strokeStyle = 'rgba(120,110,95,0.55)'; x.lineWidth = 2;      // masonry
    for (let r = 0; r < 10; r++) { const y = 220 + r * 29; x.beginPath(); x.moveTo(cx - 62, y); x.lineTo(cx + 62, y); x.stroke();
      for (let k = 0; k < 3; k++) { const xx = cx - 62 + ((r & 1) ? 20 : 41) + k * 41; x.beginPath(); x.moveTo(xx, y - 29); x.lineTo(xx, y); x.stroke(); } }
    x.fillStyle = '#2a0b08'; // gate + windows (field colour shows through)
    x.beginPath(); x.moveTo(cx - 30, 510); x.lineTo(cx - 30, 445); x.arc(cx, 445, 30, PI, 0); x.lineTo(cx + 30, 510); x.fill();
    for (const wx of [-30, 30]) { x.beginPath(); x.moveTo(cx + wx - 9, 330); x.lineTo(cx + wx - 9, 300); x.arc(cx + wx, 300, 9, PI, 0); x.lineTo(cx + wx + 9, 330); x.fill(); }
    x.beginPath(); x.moveTo(cx - 8, 245); x.lineTo(cx - 8, 222); x.arc(cx, 222, 8, PI, 0); x.lineTo(cx + 8, 245); x.fill();
    // weathering: chips to wood, scratches
    for (let i = 0; i < 260; i++) { const ex = rnd(), px = ex < 0.5 ? (rnd() < 0.5 ? rnd() * 60 : W - rnd() * 60) : rnd() * W, py = rnd() * H;
      x.fillStyle = `rgba(${90 + rnd() * 30},${62 + rnd() * 20},${40},${0.5 + rnd() * 0.5})`; x.beginPath();
      const r = 1 + rnd() * 5; x.ellipse(px, py, r, r * (0.4 + rnd()), rnd() * PI, 0, TAU); x.fill(); }
    scratches(x, W, 160, () => `rgba(230,210,190,${0.15 + rnd() * 0.3})`, 0.5, 1.4, 0.3);
    scratches(x, W, 60, () => `rgba(30,10,5,${0.2 + rnd() * 0.3})`, 1, 2.5, 0.3);
    const t = ctex(c, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  })();

  // ---------------------------------------------------------------- materials
  const DS = THREE.DoubleSide;
  const steel = new THREE.MeshPhysicalMaterial({ color: 0xd2d5da, metalness: 1, roughness: 1, roughnessMap: steelRough, normalMap: steelNormal,
    normalScale: new THREE.Vector2(0.2, 0.2), map: steelColor, vertexColors: true, side: DS, envMapIntensity: 1.2 });
  const steelDark = steel.clone(); steelDark.color.set(0x7d8188); steelDark.roughness = 1.35;
  const bladeMat = steel.clone(); bladeMat.color.set(0xe2e5e8); bladeMat.roughness = 0.7; bladeMat.normalScale.set(0.1, 0.1);
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08a4e, metalness: 1, roughness: 1, roughnessMap: steelRough, map: steelColor, vertexColors: true, side: DS });
  const mailMat = new THREE.MeshStandardMaterial({ color: 0x9a9ea5, metalness: 1, roughness: 0.48, map: mail.color, normalMap: mail.normal,
    normalScale: new THREE.Vector2(1.2, 1.2), vertexColors: true, side: DS });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: leather.color, normalMap: leather.normal, normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.72, metalness: 0, vertexColors: true, side: DS });
  const gripMat = new THREE.MeshStandardMaterial({ map: grip, roughness: 0.65, vertexColors: true, side: DS });
  const clothMat = new THREE.MeshStandardMaterial({ map: cloth.color, normalMap: cloth.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.93, side: DS });
  const plumeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: DS });
  const voidMat = new THREE.MeshStandardMaterial({ color: 0x030303, roughness: 1, vertexColors: true, side: DS });
  const paintMat = new THREE.MeshStandardMaterial({ map: shieldTex, roughness: 0.62, metalness: 0.0, vertexColors: true, side: DS });

  // ---------------------------------------------------------------- geometry helpers
  function paramGeo(fn, nu, nv, o = {}) {
    const P = [], UV = [], C = [], I = [], t = new V3();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv; fn(u, v, t); P.push(t.x, t.y, t.z); UV.push(u * (o.uvU || 1), v * (o.uvV || 1));
      const a = o.ao ? o.ao(u, v) : 1; C.push(a, a, a);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      if (o.keep && !o.keep((i + 0.5) / nu, (j + 0.5) / nv)) continue;
      const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; I.push(a, b, d, a, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals();
    if (o.closedU) { const N = g.attributes.normal; for (let j = 0; j <= nv; j++) { const a = j * (nu + 1), b = a + nu;
      const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1;
      N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); } }
    g.userData.fn = fn; return g;
  }
  const fnAt = (fn, u, v) => { const t = new V3(); fn(u, v, t); return t; };
  function frameAt(fn, u, v, center) { // surface point + outward normal
    const e = 1e-3, p = fnAt(fn, u, v);
    const du = fnAt(fn, Math.min(1, u + e), v).sub(fnAt(fn, Math.max(0, u - e), v));
    const dv = fnAt(fn, u, Math.min(1, v + e)).sub(fnAt(fn, u, Math.max(0, v - e)));
    const n = new V3().crossVectors(du, dv).normalize();
    const c = center ? center(p) : new V3(0, p.y, 0); if (n.dot(p.clone().sub(c)) < 0) n.negate();
    return { p, n };
  }
  function edgeTube(fn, uvs, r, closed, center, push = 0.55) {
    const pts = uvs.map(([u, v]) => { const f = frameAt(fn, u, v, center); return f.p.add(f.n.multiplyScalar(r * push)); });
    const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
    return new THREE.TubeGeometry(curve, Math.max(12, pts.length * 2), r, 6, closed);
  }
  const lineUV = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  const perimUV = (n) => [...lineUV(n, s => [s, 0]), ...lineUV(n / 4 | 0, s => [1, s]).slice(1), ...lineUV(n, s => [1 - s, 1]).slice(1), ...lineUV(n / 4 | 0, s => [0, 1 - s]).slice(1, -1)];
  const rivetGeo = (r) => new THREE.SphereGeometry(r, 8, 4, 0, TAU, 0, PI / 2);
  function rivets(fn, uvs, r, center) {
    return uvs.map(([u, v]) => { const f = frameAt(fn, u, v, center); const g = rivetGeo(r);
      g.applyQuaternion(new Q().setFromUnitVectors(new V3(0, 1, 0), f.n)); g.translate(f.p.x, f.p.y, f.p.z); return g; });
  }
  // elliptical band around local Y
  function band(o) {
    const { y0, y1, rx, rzf, rzb = rzf, cx = 0, cz = 0, a0 = -PI, a1 = PI, rot = 0, disp } = o;
    const fn = (u, v, t) => {
      const a = a0 + (a1 - a0) * u, y = typeof y1 === 'function' ? lerp(y0, y1(a), v) : lerp(y0, y1, v), aa = a + rot;
      const s = Math.sin(aa), c = Math.cos(aa); let x = val(rx, y) * s, z = (c >= 0 ? val(rzf, y) : val(rzb, y)) * c;
      if (disp) { const d = disp(a, y, v); x += d * s; z += d * c; }
      t.set(cx + x, y, cz + z);
    };
    return paramGeo(fn, o.nu || 48, o.nv || 6, { closedU: (a1 - a0) > TAU - 1e-4, ao: o.ao, keep: o.keep, uvU: o.uvU, uvV: o.uvV });
  }
  // revolve profile [[r, y], ...] around Y (sx/sz elliptical scale)
  function revolve(prof, o = {}) {
    const n = prof.length - 1, a0 = o.a0 ?? -PI, a1 = o.a1 ?? PI;
    const fn = (u, v, t) => { const f = v * n, i = Math.min(n - 1, Math.floor(f)), k = f - i;
      const r = lerp(prof[i][0], prof[i + 1][0], k), y = lerp(prof[i][1], prof[i + 1][1], k), a = a0 + (a1 - a0) * u;
      t.set((o.cx || 0) + r * Math.sin(a) * (o.sx || 1), y, (o.cz || 0) + r * Math.cos(a) * (o.sz || 1)); };
    return paramGeo(fn, o.nu || 32, n * (o.sub || 1), { closedU: (a1 - a0) > TAU - 1e-4, ao: o.ao, uvU: o.uvU, uvV: o.uvV });
  }
  // spherical cap; axis given by quaternion q (cap axis = +Y before q)
  function cap(R, thMax, o = {}) {
    const q = o.q || new Q(), c = o.c || new V3(), sc = o.scale || [1, 1, 1];
    const fn = (u, v, t) => { const ph = u * TAU - PI, th = v * (typeof thMax === 'function' ? thMax(ph) : thMax);
      t.set(Math.sin(th) * Math.cos(ph) * R * sc[0], Math.cos(th) * R * sc[1], Math.sin(th) * Math.sin(ph) * R * sc[2]).applyQuaternion(q).add(c); };
    return paramGeo(fn, o.nu || 40, o.nv || 14, { closedU: true, ao: o.ao });
  }
  const qFromTo = (a, b) => new Q().setFromUnitVectors(new V3(...a).normalize(), new V3(...b).normalize());
  function boxAt(geo, pos, quat) { if (quat) geo.applyQuaternion(quat); geo.translate(pos[0], pos[1], pos[2]); return geo; }
  function basisQ(X, Y, Z) { return new Q().setFromRotationMatrix(new M4().makeBasis(X, Y, Z)); }

  // buckets: merge everything per (bone, material)
  const buckets = new Map();
  function put(bone, mat, ...geos) { const k = bone.uuid + mat.uuid; if (!buckets.has(k)) buckets.set(k, { bone, mat, geos: [] }); buckets.get(k).geos.push(...geos.flat()); }
  function normGeo(g) {
    if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); }
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.attributes.color) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    g.clearGroups(); return g;
  }
  let triCount = 0;
  function finalize() {
    for (const { bone, mat, geos } of buckets.values()) {
      const g = mergeGeometries(geos.map(normGeo), false); triCount += g.index.count / 3;
      const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; bone.add(m);
    }
  }

  // ---------------------------------------------------------------- skeleton
  const object = new THREE.Group(); object.name = 'Knight';
  const rig = new THREE.Group(); rig.name = 'rig'; object.add(rig);
  const bone = (name, parent, x, y, z) => { const b = new THREE.Group(); b.name = name; b.position.set(x, y, z); parent.add(b); return b; };
  const hips = bone('hips', rig, 0, 0.98, 0); hips.rotation.order = 'YXZ';
  const spine = bone('spine', hips, 0, 0.10, 0); spine.rotation.order = 'YXZ';
  const chest = bone('chest', spine, 0, 0.20, 0); chest.rotation.order = 'YXZ';
  const neck = bone('neck', chest, 0, 0.27, 0); neck.rotation.order = 'YXZ';
  const head = bone('head', neck, 0, 0.09, 0.01); head.rotation.order = 'YXZ';
  const SH_X = 0.23, LA1 = 0.30, LA2 = 0.26, LL1 = 0.44, LL2 = 0.40;
  const side = {};
  for (const s of [1, -1]) {
    const k = s > 0 ? 'L' : 'R';
    const clav = bone('clav' + k, chest, s * 0.04, 0.19, -0.01);
    const upper = bone('upperArm' + k, clav, s * (SH_X - 0.04), 0.01, 0);
    const fore = bone('forearm' + k, upper, 0, -LA1, 0);
    const hand = bone('hand' + k, fore, 0, -LA2, 0);
    const paul = bone('pauldron' + k, clav, s * (SH_X - 0.04), 0.01, 0);
    const couter = bone('couter' + k, upper, 0, -LA1, 0);
    const thigh = bone('thigh' + k, hips, s * 0.10, -0.06, 0);
    const shin = bone('shin' + k, thigh, 0, -LL1, 0);
    const foot = bone('foot' + k, shin, 0, -LL2, 0);
    const poleyn = bone('poleyn' + k, thigh, 0, -LL1, 0);
    side[k] = { s, clav, upper, fore, hand, paul, couter, thigh, shin, foot, poleyn };
  }

  // ---------------------------------------------------------------- torso armour
  const tRx = tbl([[1.03, 0.150], [1.10, 0.148], [1.20, 0.158], [1.32, 0.170], [1.42, 0.172], [1.50, 0.160], [1.55, 0.145]]);
  const tRf = tbl([[1.03, 0.130], [1.10, 0.128], [1.22, 0.146], [1.34, 0.160], [1.44, 0.146], [1.50, 0.118], [1.55, 0.10]]);
  const tRb = tbl([[1.03, 0.118], [1.10, 0.115], [1.25, 0.124], [1.40, 0.128], [1.50, 0.112], [1.55, 0.10]]);
  { // breast + back plate (chest bone, origin y=1.28)
    const Y0 = 1.28;
    const topY = a => 1.515 - 0.055 * gauss(angd(a, 0), 0.45) - 0.105 * (gauss(angd(a, PI / 2), 0.42) + gauss(angd(a, -PI / 2), 0.42)) - 0.02 * gauss(angd(a, PI), 0.5);
    const fn = (u, v, t) => {
      const a = -PI + TAU * u, y = lerp(1.10, topY(a), v), s = Math.sin(a), c = Math.cos(a);
      const r = c >= 0 ? tRf(y) : tRb(y);
      const ridge = 0.009 * gauss(a, 0.10) * sstep(1.10, 1.26, y) * (1 - sstep(1.40, 1.48, y));
      const spineGroove = -0.006 * gauss(angd(a, PI), 0.12);
      const d = ridge + spineGroove;
      t.set((tRx(y) + d) * s, y - Y0, (r + d) * c);
    };
    const ao = (u, v) => 0.62 + 0.38 * sstep(0, 0.3, v);
    put(chest, steel, paramGeo(fn, 120, 26, { closedU: true, ao }));
    put(chest, steel, edgeTube(fn, lineUV(120, s => [s, 1]), 0.006, true));
    put(chest, steel, edgeTube(fn, lineUV(80, s => [s, 0]), 0.005, true));
    put(chest, steel, rivets(fn, [0.32, 0.38, 0.62, 0.68, 0.18, 0.82].map(u => [u, 0.93]), 0.0055));
    // besagew-ish ridge lines on backplate: subtle flutes
    for (const du of [-0.06, 0.06]) put(chest, steelDark, edgeTube(fn, lineUV(16, s => [0.5 + du + (du > 0 ? 1 : -1) * s * 0.02, 0.15 + s * 0.65]), 0.0025, false));
    // gorget (lames)
    const g0 = band({ y0: 1.465 - Y0, y1: 1.535 - Y0, rx: y => lerp(0.178, 0.118, (y + Y0 - 1.465) / 0.07), rzf: y => lerp(0.150, 0.106, (y + Y0 - 1.465) / 0.07), rzb: y => lerp(0.140, 0.102, (y + Y0 - 1.465) / 0.07), nu: 64, nv: 5, ao: (u, v) => 0.75 + 0.25 * v });
    put(chest, steel, g0, edgeTube(g0.userData.fn, lineUV(64, s => [s, 0]), 0.0055, true));
    const g1 = band({ y0: 1.525 - Y0, y1: 1.565 - Y0, rx: y => lerp(0.120, 0.098, (y + Y0 - 1.525) / 0.04), rzf: y => lerp(0.108, 0.092, (y + Y0 - 1.525) / 0.04), nu: 48, nv: 3, ao: (u, v) => 0.6 + 0.4 * v });
    put(chest, steel, g1, edgeTube(g1.userData.fn, lineUV(48, s => [s, 0]), 0.004, true));
    put(chest, steel, rivets(g0.userData.fn, [0.25, 0.75, 0.5].map(u => [u, 0.5]), 0.005));
    // padded/mail body under plates (fills gaps at armpits)
    put(chest, mailMat, revolve([[0.125, -0.12], [0.14, 0.0], [0.14, 0.12], [0.11, 0.22]], { nu: 32, sz: 0.78 }));
  }
  { // plackart (spine bone, origin 1.08)
    const Y0 = 1.08, A = 1.22;
    const top = a => 1.29 - 0.16 * Math.pow(Math.abs(a) / A, 1.6);
    const fn = (u, v, t) => {
      const a = -A + 2 * A * u, y = lerp(1.052, top(a), v), s = Math.sin(a), c = Math.cos(a);
      const flute = 0.0035 * Math.cos(a * 11) * gauss(a, 0.6) * sstep(1.06, 1.16, y);
      const d = 0.009 + 0.008 * gauss(a, 0.09) + flute;
      t.set((tRx(y) + d) * s, y - Y0, (tRf(y) + d) * c);
    };
    put(spine, steel, paramGeo(fn, 60, 14, { ao: (u, v) => 0.7 + 0.3 * sstep(0, 0.4, v) }));
    put(spine, steel, edgeTube(fn, perimUV(60), 0.0055, true));
    put(spine, steel, rivets(fn, [[0.08, 0.45], [0.92, 0.45], [0.5, 0.93]], 0.006));
    put(spine, mailMat, revolve([[0.138, -0.08], [0.138, 0.05], [0.14, 0.16]], { nu: 32, sz: 0.78 }));
  }
  { // faulds + belt + scabbard + mail skirt (hips, origin 0.98)
    const Y0 = 0.98;
    for (let k = 0; k < 3; k++) {
      const yT = 1.075 - k * 0.058, yB = yT - 0.075, rT = 0.158 + 0.014 * k, rB = rT + 0.024;
      const r = y => lerp(rT, rB, (yT - (y + Y0)) / 0.075);
      const g = band({ y0: yT - Y0, y1: yB - Y0, rx: y => r(y) * 1.04, rzf: y => r(y) * 0.92, rzb: y => r(y) * 0.86, cz: 0.004, nu: 72, nv: 4,
        ao: (u, v) => 0.5 + 0.5 * sstep(0, 0.6, v) });
      put(hips, steel, g, edgeTube(g.userData.fn, lineUV(72, s => [s, 1]), 0.0045, true));
      put(hips, steel, rivets(g.userData.fn, [0.12, 0.25, 0.375, 0.625, 0.75, 0.88].map(u => [u, 0.35]), 0.0045));
    }
    put(hips, mailMat, revolve([[0.15, 0.06], [0.17, -0.05], [0.19, -0.17]], { nu: 40, sz: 0.85 }));
    // belt
    const bt = band({ y0: 1.032 - Y0, y1: 1.074 - Y0, rx: 0.174, rzf: 0.152, rzb: 0.142, nu: 72, nv: 2 });
    put(hips, leatherMat, bt, edgeTube(bt.userData.fn, lineUV(72, s => [s, 0]), 0.003, true), edgeTube(bt.userData.fn, lineUV(72, s => [s, 1]), 0.003, true));
    put(hips, brass, rivets(bt.userData.fn, lineUV(14, s => [s, 0.5]).slice(0, -1).filter(([u]) => Math.abs(u - 0.5) > 0.06), 0.0055));
    { // buckle
      const a = 0.22, p = new V3(0.176 * Math.sin(a), 1.053 - Y0, 0.156 * Math.cos(a)), q = new Q().setFromAxisAngle(new V3(0, 1, 0), a);
      const parts = [[0.006, 0.05, 0.006, [-0.022, 0, 0]], [0.006, 0.05, 0.006, [0.022, 0, 0]], [0.05, 0.006, 0.006, [0, 0.022, 0]], [0.05, 0.006, 0.006, [0, -0.022, 0]], [0.04, 0.004, 0.004, [0.0, 0.0, 0.003]]];
      for (const [w, h, d, o] of parts) put(hips, brass, boxAt(new RoundedBoxGeometry(w, h, d, 1, 0.002), [o[0], o[1], o[2] + 0.004], null).applyQuaternion(q).translate(p.x, p.y, p.z));
      const tail = new RoundedBoxGeometry(0.036, 0.15, 0.005, 1, 0.002); tail.translate(0.03, -0.07, 0.006); tail.rotateZ(0.12);
      put(hips, leatherMat, tail.applyQuaternion(q).translate(p.x, p.y, p.z));
    }
    { // scabbard on left hip (empty; sword is in hand)
      const top = new V3(0.222, 0.035, 0.01), d = new V3(0.10, -0.80, -0.56).normalize(), L = 0.95;
      const eT = new V3(1, 0, 0).sub(d.clone().multiplyScalar(d.x)).normalize(), eW = new V3().crossVectors(d, eT);
      const fn = (u, v, t) => { const a = u * TAU, s = v * L, w = lerp(0.033, 0.021, v) * (v > 0.97 ? Math.sqrt(Math.max(0, 1 - ((v - 0.97) / 0.03) ** 2)) * 0.8 + 0.2 : 1), th = 0.013;
        t.copy(top).addScaledVector(d, s).addScaledVector(eW, Math.cos(a) * w).addScaledVector(eT, Math.sin(a) * th); };
      put(hips, leatherMat, paramGeo(fn, 16, 30, { closedU: true }));
      const fn2 = (r0, r1, s0, s1) => (u, v, t) => { const a = u * TAU, s = lerp(s0, s1, v) * L, w = lerp(0.033, 0.021, s / L) + r0, th = 0.013 + r1;
        t.copy(top).addScaledVector(d, s).addScaledVector(eW, Math.cos(a) * w).addScaledVector(eT, Math.sin(a) * th); };
      put(hips, steel, paramGeo(fn2(0.003, 0.003, 0.0, 0.09), 16, 3, { closedU: true }), paramGeo(fn2(0.003, 0.003, 0.86, 0.985), 16, 4, { closedU: true }));
      const strap = band({ y0: 0.0, y1: 0.03, rx: 0.04, rzf: 0.018, nu: 16, nv: 1 }); strap.applyQuaternion(qFromTo([0, 1, 0], d.toArray())).translate(top.x, top.y - 0.06, top.z - 0.03);
      put(hips, leatherMat, strap);
    }
  }

  // ---------------------------------------------------------------- helm (head bone, origin 1.64)
  const helmR = tbl([[-0.128, 0.130], [-0.11, 0.125], [-0.06, 0.120], [0.02, 0.121], [0.10, 0.122], [0.145, 0.117], [0.18, 0.101], [0.205, 0.074], [0.222, 0.038], [0.229, 0.0]]);
  const SLIT0 = 0.060, SLIT1 = 0.080, SLITA = 1.12;
  const helmP = (a, y, t) => {
    const s = Math.sin(a), c = Math.cos(a), R = helmR(y);
    const snout = 0.030 * gauss(a, 0.42) * sstep(SLIT0 + 0.01, -0.02, y) * (1 - sstep(-0.06, -0.125, y));
    const ridge = 0.005 * gauss(a, 0.07) * (1 - sstep(0.19, 0.225, y));
    const brow = 0.006 * gauss(a, 0.9) * gauss(y - (SLIT1 + 0.012), 0.012);
    const d = snout + ridge + brow, zs = c >= 0 ? 1.10 : 1.0;
    t.set((R + d) * s, y, (R * zs + d) * c + 0.004);
  };
  { const yB = -0.128, yT = 0.229;
    const lower = (u, v, t) => helmP(-PI + TAU * u, lerp(yB, SLIT0, v), t);
    const upper = (u, v, t) => helmP(-PI + TAU * u, lerp(SLIT1, yT, Math.sin(v * PI / 2)), t);
    const sideF = (lo) => (u, v, t) => helmP(lo + (TAU - 2 * SLITA) * u, lerp(SLIT0, SLIT1, v), t);
    const ao = (u, v) => 1;
    put(head, steel, paramGeo(lower, 96, 22, { closedU: true, ao: (u, v) => 0.7 + 0.3 * sstep(0, 0.2, v) }), paramGeo(upper, 96, 20, { closedU: true, ao }), paramGeo(sideF(SLITA), 40, 2));
    put(head, steel, edgeTube(lower, lineUV(96, s => [s, 0]), 0.0065, true));
    const uA = (PI - SLITA) / TAU, uB = (PI + SLITA) / TAU;
    put(head, steel, edgeTube(lower, lineUV(40, s => [lerp(uA, uB, s), 1]), 0.0035, false), edgeTube(upper, lineUV(40, s => [lerp(uA, uB, s), 0]), 0.0045, false));
    // crown seam band + rivets
    put(head, steel, edgeTube(upper, lineUV(96, s => [s, 0.42]), 0.004, true));
    put(head, steel, rivets(upper, lineUV(16, s => [s, 0.40]).slice(0, -1), 0.005), rivets(lower, lineUV(16, s => [s, 0.12]).slice(0, -1), 0.005));
    // breaths (right cheek) — dark perforations
    const holes = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) {
      const a = -0.95 + i * 0.12 + (j & 1) * 0.06, y = -0.075 + j * 0.022, t = new V3(); helmP(a, y, t);
      const n = new V3(Math.sin(a), 0, Math.cos(a)), g = new THREE.CircleGeometry(0.0045, 8);
      g.applyQuaternion(qFromTo([0, 0, 1], n.toArray())); g.translate(t.x + n.x * 0.0012, t.y, t.z + n.z * 0.0012); holes.push(g);
    }
    put(head, voidMat, holes);
    put(head, voidMat, cap(0.112, PI, { c: new V3(0, 0.06, 0.0), scale: [1, 0.9, 1.05], nu: 24, nv: 12 }));
    // plume socket
    const sock = revolve([[0.0, 0.0], [0.016, 0.0], [0.014, 0.05], [0.017, 0.055], [0.0, 0.056]], { nu: 16 });
    sock.rotateX(-0.45); sock.translate(0, 0.205, -0.045); put(head, brass, sock);
    put(neck, mailMat, revolve([[0.085, -0.06], [0.075, 0.03], [0.07, 0.10]], { nu: 24 }));
    const g2 = band({ y0: 1.555 - 1.55, y1: 1.592 - 1.55, rx: 0.1, rzf: 0.093, nu: 40, nv: 2, ao: (u, v) => 0.65 + 0.35 * v });
    put(neck, steel, g2, edgeTube(g2.userData.fn, lineUV(40, s => [s, 0]), 0.0035, true));
  }

  // ---------------------------------------------------------------- arms
  for (const k of ['L', 'R']) {
    const { s, upper, fore, hand, paul, couter } = side[k];
    // pauldron dome (follows 45% of arm)
    const tilt = new Q().setFromAxisAngle(new V3(0, 0, 1), -s * 0.55);
    const thMax = ph => 1.36 + 0.26 * Math.cos(ph) - 0.10 * Math.cos(2 * ph);
    const domeFn = (u, v, t) => { const ph = u * TAU - PI, th = v * thMax(ph);
      t.set(Math.sin(th) * Math.cos(ph) * 0.142 * s, Math.cos(th) * 0.122, Math.sin(th) * Math.sin(ph) * 0.150).applyQuaternion(tilt).add(new V3(s * 0.018, 0.022, 0)); };
    const dome = paramGeo(domeFn, 56, 16, { closedU: true, ao: (u, v) => 0.85 + 0.15 * (1 - v) });
    put(paul, steel, dome, edgeTube(domeFn, lineUV(56, x => [x, 1]), 0.0065, true, () => new V3(s * 0.018, 0.0, 0), 0.4));
    put(paul, steel, rivets(domeFn, [0.42, 0.5, 0.58].map(u => [u, 0.9]), 0.006, () => new V3(s * 0.018, 0.0, 0)));
    // medial ridge on dome
    put(paul, steel, edgeTube(domeFn, lineUV(12, x => [0.5, 0.05 + x * 0.85]), 0.004, false, () => new V3(s * 0.018, 0.0, 0), 0.2));
    // besagew (front rondel)
    const bes = revolve([[0.0, 0.016], [0.006, 0.012], [0.012, 0.009], [0.04, 0.003], [0.046, 0.0], [0.047, -0.004]], { nu: 32 });
    bes.applyQuaternion(qFromTo([0, 1, 0], [s * 0.35, 0.05, 1])); bes.translate(-s * 0.035, -0.07, 0.10); put(paul, steel, bes);
    // pauldron lames on upper arm (outer side)
    for (let i = 0; i < 3; i++) {
      const yT = -0.045 - 0.05 * i, yB = yT - 0.07, rT = 0.096 - 0.008 * i;
      const g = band({ y0: yT, y1: yB, rx: y => rT + 0.006 * (yT - y) / 0.07, rzf: y => (rT + 0.006 * (yT - y) / 0.07) * 1.05, cx: s * 0.012, a0: -1.95, a1: 1.95, rot: s * PI / 2, nu: 30, nv: 3,
        ao: (u, v) => 0.55 + 0.45 * sstep(0, 0.55, v) });
      put(upper, steel, g, edgeTube(g.userData.fn, perimUV(30), 0.0045, true, p => new V3(s * 0.012, p.y, 0)));
      put(upper, steel, rivets(g.userData.fn, [[0.5, 0.3], [0.15, 0.3], [0.85, 0.3]], 0.0045, p => new V3(s * 0.012, p.y, 0)));
    }
    put(upper, mailMat, revolve([[0.0, 0.07], [0.05, 0.055], [0.062, 0.0], [0.052, -0.06], [0.05, -0.33]], { nu: 24, sub: 2 }));
    const rere = band({ y0: -0.175, y1: -0.272, rx: 0.057, rzf: 0.06, nu: 36, nv: 3, ao: (u, v) => 0.8 + 0.2 * v });
    put(upper, steel, rere, edgeTube(rere.userData.fn, lineUV(36, x => [x, 0]), 0.004, true), edgeTube(rere.userData.fn, lineUV(36, x => [x, 1]), 0.004, true));
    // couter (follows 50% of elbow)
    put(couter, steel, cap(0.058, 1.2, { q: qFromTo([0, 1, 0], [0, 0, -1]), c: new V3(0, 0, 0.004), scale: [1, 1, 1.05], nu: 32, nv: 10 }));
    const fan = revolve([[0, 0.012], [0.03, 0.009], [0.052, 0.002], [0.057, -0.002]], { nu: 32, sz: 1.25 });
    fan.applyQuaternion(qFromTo([0, 1, 0], [s, 0, -0.35])); fan.translate(s * 0.045, 0, -0.012); put(couter, steel, fan);
    for (const [y0, y1, r] of [[0.075, 0.03, 0.06], [-0.03, -0.075, 0.056]]) { const g = band({ y0, y1, rx: r, rzf: r, nu: 32, nv: 2 }); put(couter, steel, g, edgeTube(g.userData.fn, lineUV(32, x => [x, y0 > 0 ? 0 : 1]), 0.0035, true)); }
    put(couter, steel, rivets(fan.userData.fn, [[0, 0]], 0.006, () => new V3(0, 0, 0)));
    // vambrace
    put(fore, mailMat, revolve([[0.046, 0.04], [0.046, -0.09]], { nu: 20 }));
    const vam = band({ y0: -0.05, y1: -0.238, rx: y => lerp(0.048, 0.039, (-0.05 - y) / 0.188), rzf: y => lerp(0.045, 0.036, (-0.05 - y) / 0.188), nu: 36, nv: 6,
      disp: (a) => 0.003 * gauss(angd(a, s * PI / 2), 0.15) });
    put(fore, steel, vam, edgeTube(vam.userData.fn, lineUV(36, x => [x, 0]), 0.0045, true), edgeTube(vam.userData.fn, lineUV(36, x => [x, 1]), 0.0035, true));
    put(fore, steel, rivets(vam.userData.fn, [[0.5 - s * 0.25, 0.2], [0.5 - s * 0.25, 0.8], [0.5 + s * 0.25, 0.5]], 0.004, p => new V3(0, p.y, 0)));
    // gauntlet
    const cuff = revolve([[0.041, -0.03], [0.045, 0.0], [0.053, 0.03], [0.062, 0.055], [0.064, 0.06]], { nu: 32, sz: 0.95 });
    put(hand, steel, cuff, edgeTube(cuff.userData.fn, lineUV(32, x => [x, 1]), 0.004, true));
    put(hand, leatherMat, new RoundedBoxGeometry(0.044, 0.09, 0.086, 2, 0.014).translate(0, -0.07, 0));
    for (let i = 0; i < 3; i++) { const g = new RoundedBoxGeometry(0.012, 0.032, 0.094, 2, 0.005); g.rotateZ(s * 0.12); g.translate(s * 0.023, -0.032 - 0.024 * i, 0); put(hand, steel, g); }
    const kn = new RoundedBoxGeometry(0.02, 0.02, 0.094, 2, 0.008); kn.translate(s * 0.022, -0.104, 0); put(hand, steel, kn);
    const g = new V3(-s * 0.004, -0.124, 0), rF = 0.028;
    for (let f = 0; f < 4; f++) {
      const z = 0.031 - f * 0.0205, w = 0.018 - f * 0.001; const angs = [0.55, -0.55, -1.75, -2.85];
      for (let p = 0; p < 3; p++) {
        const A = new V3(g.x + s * rF * Math.cos(angs[p]), g.y + rF * Math.sin(angs[p]), z), B = new V3(g.x + s * rF * Math.cos(angs[p + 1]), g.y + rF * Math.sin(angs[p + 1]), z);
        const T = B.clone().sub(A), len = T.length(); T.normalize(); const am = (angs[p] + angs[p + 1]) / 2, N = new V3(s * Math.cos(am), Math.sin(am), 0).normalize();
        const Z = new V3().crossVectors(T, N); const bx = new RoundedBoxGeometry(len + 0.004, 0.017, w, 2, 0.005);
        bx.applyQuaternion(basisQ(T, N, Z)); const m = A.clone().add(B).multiplyScalar(0.5); bx.translate(m.x, m.y, m.z); put(hand, steel, bx);
      }
    }
    const thumbPts = [new V3(-s * 0.022, -0.05, 0.035), new V3(-s * 0.016, -0.092, 0.055), new V3(s * 0.006, -0.113, 0.054)];
    for (let i = 0; i < 2; i++) { const A = thumbPts[i], B = thumbPts[i + 1], T = B.clone().sub(A), len = T.length(); T.normalize();
      const N = new V3().crossVectors(T, new V3(0, 0, 1)).normalize(), Z = new V3().crossVectors(T, N);
      const bx = new RoundedBoxGeometry(len + 0.008, 0.019, 0.019, 2, 0.007); bx.applyQuaternion(basisQ(T, N, Z)); const m = A.clone().add(B).multiplyScalar(0.5); bx.translate(m.x, m.y, m.z); put(hand, steel, bx); }
  }

  // ---------------------------------------------------------------- legs
  for (const k of ['L', 'R']) {
    const { s, thigh, shin, foot, poleyn } = side[k];
    put(thigh, mailMat, revolve([[0.085, 0.04], [0.082, -0.1], [0.07, -0.3], [0.06, -0.47]], { nu: 28, sub: 2 }));
    const cuisse = band({ y0: -0.05, y1: -0.37, rx: y => lerp(0.092, 0.071, (-0.05 - y) / 0.32), rzf: y => lerp(0.094, 0.074, (-0.05 - y) / 0.32), a0: -1.85, a1: 1.85, rot: s * 0.22, nu: 40, nv: 12,
      disp: (a) => 0.005 * gauss(a, 0.12), ao: (u, v) => 0.75 + 0.25 * Math.sin(u * PI) });
    put(thigh, steel, cuisse, edgeTube(cuisse.userData.fn, perimUV(40), 0.0048, true, p => new V3(0, p.y, 0)));
    put(thigh, steel, rivets(cuisse.userData.fn, [[0.08, 0.9], [0.92, 0.9], [0.08, 0.15], [0.92, 0.15]], 0.005, p => new V3(0, p.y, 0)));
    const pl = band({ y0: -LL1 + 0.09, y1: -LL1 + 0.045, rx: 0.074, rzf: 0.076, a0: -1.7, a1: 1.7, nu: 30, nv: 2, ao: (u, v) => 0.7 + 0.3 * (1 - v) });
    put(thigh, steel, pl, edgeTube(pl.userData.fn, lineUV(30, x => [x, 0]), 0.004, false, p => new V3(0, p.y, 0)));
    // poleyn (half knee rotation)
    put(poleyn, steel, cap(0.062, 1.22, { q: qFromTo([0, 1, 0], [0, 0, 1]), c: new V3(0, 0, 0.0), scale: [1, 1.08, 0.95], nu: 32, nv: 10 }));
    put(poleyn, steel, edgeTube((u, v, t) => t.set(Math.sin(1.22) * Math.cos(u * TAU) * 0.062, Math.sin(1.22) * Math.sin(u * TAU) * 0.062 * 1.08, Math.cos(1.22) * 0.062 * 0.95), lineUV(32, x => [x, 0]), 0.004, true, () => new V3(0, 0, -0.1), 0));
    const wing = revolve([[0, 0.012], [0.03, 0.009], [0.05, 0.002], [0.055, -0.002]], { nu: 32, sz: 1.3 });
    wing.applyQuaternion(qFromTo([0, 1, 0], [s, 0, 0.25])); wing.translate(s * 0.052, 0, 0.005); put(poleyn, steel, wing);
    put(poleyn, steel, rivets(wing.userData.fn, [[0, 0]], 0.006, () => new V3(0, 0, 0)));
    // greave (shin bone)
    put(shin, mailMat, revolve([[0.062, 0.07], [0.06, -0.1]], { nu: 24 }));
    const pl2 = band({ y0: -0.035, y1: -0.08, rx: 0.064, rzf: 0.066, a0: -1.7, a1: 1.7, nu: 30, nv: 2, ao: (u, v) => 0.6 + 0.4 * v });
    put(shin, steel, pl2, edgeTube(pl2.userData.fn, lineUV(30, x => [x, 1]), 0.0038, false, p => new V3(0, p.y, 0)));
    const gRx = tbl([[-0.07, 0.057], [-0.15, 0.06], [-0.26, 0.052], [-0.37, 0.044]]), gRf = tbl([[-0.07, 0.054], [-0.37, 0.043]]), gRb = tbl([[-0.07, 0.06], [-0.16, 0.075], [-0.27, 0.06], [-0.37, 0.047]]);
    const greave = band({ y0: -0.07, y1: -0.37, rx: gRx, rzf: gRf, rzb: gRb, nu: 48, nv: 14, disp: (a) => 0.007 * gauss(a, 0.16), ao: (u, v) => 0.65 + 0.35 * sstep(0, 0.25, v) });
    put(shin, steel, greave, edgeTube(greave.userData.fn, lineUV(48, x => [x, 0]), 0.0045, true), edgeTube(greave.userData.fn, lineUV(48, x => [x, 1]), 0.0045, true));
    put(shin, steel, rivets(greave.userData.fn, [0.15, 0.35, 0.55, 0.75].map(v => [0.5 + s * 0.25, v]), 0.0042));
    // foot: sole, ankle lame, heel, sabatons
    put(foot, leatherMat, new RoundedBoxGeometry(0.096, 0.024, 0.28, 2, 0.009).translate(0, -0.069, 0.06));
    const ank = band({ y0: 0.025, y1: -0.03, rx: 0.052, rzf: 0.056, rzb: 0.058, nu: 36, nv: 2 });
    put(foot, steel, ank, edgeTube(ank.userData.fn, lineUV(36, x => [x, 1]), 0.0038, true));
    put(foot, steel, cap(0.05, 1.35, { q: qFromTo([0, 1, 0], [0, -0.2, -1]), c: new V3(0, -0.035, -0.015), scale: [0.95, 1, 0.85], nu: 28, nv: 8 }));
    const zT = 0.262, W = z => 0.048 * (z < 0.07 ? 1 : Math.sqrt(Math.max(0, 1 - ((z - 0.07) / (zT - 0.07)) ** 2))) + 0.004;
    const H = z => 0.072 * (1 - 0.7 * sstep(-0.01, 0.2, z)) * (z > 0.2 ? Math.sqrt(Math.max(0, 1 - ((z - 0.2) / (zT - 0.2)) ** 2)) : 1) + 0.006;
    const NL = 6;
    for (let i = 0; i < NL; i++) {
      const z0 = -0.01 + i * 0.036, z1 = i === NL - 1 ? zT : z0 + 0.046, off = 0.0022 * (NL - i);
      const fn = (u, v, t) => { const a = -PI / 2 + PI * u, z = lerp(z0, z1, v); t.set(Math.sin(a) * (W(z) + off), -0.058 + Math.cos(a) * (H(z) + off), z); };
      put(foot, steel, paramGeo(fn, 20, i === NL - 1 ? 8 : 3, { ao: (u, v) => 0.65 + 0.35 * sstep(0, 0.6, v) }));
      if (i < NL - 1) put(foot, steel, edgeTube(fn, lineUV(20, x => [x, 1]), 0.0028, false, p => new V3(0, -0.06, p.z)));
    }
  }

  // ---------------------------------------------------------------- sword (in right hand, axis = sword local +Z)
  const sword = new THREE.Group(); sword.name = 'sword';
  const ALPHA_R = 0.22, ALPHA_L = 0.15;
  sword.position.set(0.004, -0.124, 0); sword.quaternion.setFromAxisAngle(new V3(1, 0, 0), ALPHA_R); side.R.hand.add(sword);
  {
    const z0 = 0.078, Lb = 0.90, ST = 48, ring = [];
    const geo = new THREE.BufferGeometry(), P = [];
    for (let i = 0; i <= ST; i++) {
      const s = i / ST, z = z0 + s * Lb;
      let w = 0.026 * (1 - 0.42 * s); if (s > 0.84) w *= Math.sqrt(Math.max(0, 1 - ((s - 0.84) / 0.16) ** 2));
      const th = 0.0048 * (1 - 0.5 * s) * (s > 0.84 ? Math.max(0.15, w / (0.026 * 0.65)) : 1), f = s < 0.68 ? 0.0024 * (1 - sstep(0.5, 0.68, s)) : 0, fw = Math.min(0.0062, w * 0.3);
      ring.push([[0, w], [th * 0.5, w * 0.55], [th, fw * 1.6], [th - f, fw * 0.6], [th - f, -fw * 0.6], [th, -fw * 1.6], [th * 0.5, -w * 0.55], [0, -w],
        [-th * 0.5, -w * 0.55], [-th, -fw * 1.6], [-(th - f), -fw * 0.6], [-(th - f), fw * 0.6], [-th, fw * 1.6], [-th * 0.5, w * 0.55]].map(([x, y]) => [x, y, z]));
    }
    for (let i = 0; i < ST; i++) for (let k = 0; k < 14; k++) {
      const a = ring[i][k], b = ring[i][(k + 1) % 14], c = ring[i + 1][k], d = ring[i + 1][(k + 1) % 14]; P.push(...a, ...b, ...d, ...a, ...d, ...c);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.computeVertexNormals();
    put(sword, bladeMat, geo);
    // guard
    put(sword, steel, new RoundedBoxGeometry(0.019, 0.235, 0.017, 3, 0.007).translate(0, 0, 0.066), new RoundedBoxGeometry(0.026, 0.044, 0.026, 2, 0.006).translate(0, 0, 0.066));
    for (const e of [-1, 1]) put(sword, steel, new THREE.SphereGeometry(0.012, 12, 8).scale(0.85, 1, 1).translate(0, e * 0.118, 0.07));
    // grip (risers) + pommel
    const gripFn = (u, v, t) => { const a = u * TAU, z = lerp(-0.118, 0.056, v), r = 0.0148 + 0.0016 * Math.abs(Math.sin((z + 0.118) / 0.174 * PI * 4)) + 0.001 * Math.sin(v * PI);
      t.set(Math.cos(a) * r * 0.9, Math.sin(a) * r, z); };
    put(sword, gripMat, paramGeo(gripFn, 20, 24, { closedU: true, uvV: 1.5 }));
    const pom = [[0, -0.151], [0.008, -0.151], [0.011, -0.148], [0.022, -0.147], [0.032, -0.140], [0.034, -0.136], [0.032, -0.131], [0.022, -0.125], [0.013, -0.123], [0.013, -0.118], [0.0, -0.118]];
    const pf = (u, v, t) => { const n = pom.length - 1, f = v * n, i = Math.min(n - 1, Math.floor(f)), k = f - i, a = u * TAU;
      const r = lerp(pom[i][0], pom[i + 1][0], k), z = lerp(pom[i][1], pom[i + 1][1], k); t.set(Math.cos(a) * r * 0.55, Math.sin(a) * r, z); };
    put(sword, steel, paramGeo(pf, 32, 20, { closedU: true }));
  }
  const swordTip = new THREE.Object3D(); swordTip.name = 'swordTip'; swordTip.position.set(0, 0, 0.978); sword.add(swordTip);

  // ---------------------------------------------------------------- shield (on left forearm)
  const shield = new THREE.Group(); shield.name = 'shield'; side.L.fore.add(shield);
  {
    const sh = new THREE.Shape(); const HW = 0.29, TOP = 0.345, BOT = -0.40;
    sh.moveTo(-HW + 0.02, TOP); sh.lineTo(HW - 0.02, TOP); sh.quadraticCurveTo(HW, TOP, HW, TOP - 0.02); sh.lineTo(HW, 0.06);
    sh.bezierCurveTo(HW, -0.14, 0.13, -0.30, 0, BOT); sh.bezierCurveTo(-0.13, -0.30, -HW, -0.14, -HW, 0.06); sh.lineTo(-HW, TOP - 0.02); sh.quadraticCurveTo(-HW, TOP, -HW + 0.02, TOP);
    // conforming curved grid (lids of ExtrudeGeometry have no interior verts, so bending them fails)
    const outline = sh.getSpacedPoints(400).filter(p => p.x >= 0).sort((a, b) => a.y - b.y);
    const hw = y => { if (y <= outline[0].y) return 0; for (let i = 0; i < outline.length - 1; i++) { const a = outline[i], b = outline[i + 1];
      if (y >= a.y && y <= b.y) return lerp(a.x, b.x, (y - a.y) / Math.max(1e-6, b.y - a.y)); } return HW; };
    const SZ = (x, y) => 0.005 - 1.05 * x * x - 0.18 * y * y;
    const surf = (dz) => (u, v, t) => { const y = lerp(BOT + 0.0005, TOP, v), x = (2 * u - 1) * hw(y) * 0.995; t.set(x, y, SZ(x, y) + dz); };
    const front = paramGeo(surf(0), 28, 40), uvA = front.attributes.uv, pA = front.attributes.position;
    for (let i = 0; i < uvA.count; i++) uvA.setXY(i, (pA.getX(i) + HW) / (2 * HW), (pA.getY(i) - BOT) / (TOP - BOT));
    const sg = new THREE.Group(); shield.add(sg);
    put(sg, paintMat, front);
    put(sg, leatherMat, paramGeo(surf(-0.022), 20, 30));
    const rimPts = sh.getSpacedPoints(160).map(p => new V3(p.x, p.y, SZ(p.x, p.y) - 0.0085));
    put(sg, steel, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 260, 0.0125, 8, true));
    put(sg, steel, sh.getSpacedPoints(28).slice(0, -1).map(p => { const q = p.clone().multiplyScalar(0.92); return rivetGeo(0.0065).rotateX(PI / 2).translate(q.x, q.y, SZ(q.x, q.y) - 0.0005); }));
    for (const [y, l] of [[0.06, 0.2], [-0.07, 0.16]]) put(sg, leatherMat, new RoundedBoxGeometry(l, 0.035, 0.012, 1, 0.004).translate(0, y, -0.05));
  }

  // ---------------------------------------------------------------- plume (dynamic, head space)
  const NP = 120, PSEG = 12;
  const plumeStrips = [];
  for (let i = 0; i < NP; i++) plumeStrips.push({ psi: (rnd() - 0.5) * 0.34 * (0.4 + rnd()), len: 0.40 + rnd() * 0.22, th0: 0.12 + rnd() * 0.32, bend: 1.55 + rnd() * 0.6,
    w: 0.018 + rnd() * 0.016, ph: rnd() * TAU, ph2: rnd() * TAU, bx: (rnd() - 0.5) * 0.018, bz: (rnd() - 0.5) * 0.02, shade: 0.7 + rnd() * 0.45, fr: 0.85 + rnd() * 0.3 });
  const plumeGeo = new THREE.BufferGeometry();
  {
    const nv = NP * (PSEG + 1) * 2, col = new Float32Array(nv * 3), idx = []; const base = new THREE.Color(0xa0160f), tip = new THREE.Color(0xd22a1c);
    plumeStrips.forEach((st, i) => { for (let k = 0; k <= PSEG; k++) { const c = base.clone().lerp(tip, k / PSEG).multiplyScalar(st.shade * (0.55 + 0.45 * Math.min(1, k / 3)));
      for (let e = 0; e < 2; e++) { const vi = (i * (PSEG + 1) + k) * 2 + e; col[vi * 3] = c.r; col[vi * 3 + 1] = c.g; col[vi * 3 + 2] = c.b; } }
      for (let k = 0; k < PSEG; k++) { const a = (i * (PSEG + 1) + k) * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); } });
    plumeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); plumeGeo.setAttribute('color', new THREE.BufferAttribute(col, 3)); plumeGeo.setIndex(idx);
  }
  const plume = new THREE.Mesh(plumeGeo, plumeMat); plume.frustumCulled = false; plume.name = 'plume'; head.add(plume);
  const PLUME_BASE = new V3(0, 0.232, -0.068);

  // ---------------------------------------------------------------- cloth tabard skirt (dynamic, hips space)
  const CI = 18, CJ = 26, CL_TOP = 1.052, CL_LEN = 0.74;
  const clothRx = tbl([[1.06, 0.168], [1.04, 0.177], [1.0, 0.197], [0.942, 0.213], [0.884, 0.229], [0.80, 0.238], [0.30, 0.272]]);
  function makePanel(back) {
    const n = (CI + 1) * (CJ + 1), uv = [], idx = [];
    for (let j = 0; j <= CJ; j++) for (let i = 0; i <= CI; i++) uv.push(back ? 1 - i / CI : i / CI, 1 - j / CJ);
    for (let j = 0; j < CJ; j++) for (let i = 0; i < CI; i++) { const a = j * (CI + 1) + i, b = a + 1, c = a + CI + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, clothMat); m.frustumCulled = false; m.name = back ? 'tabardBack' : 'tabardFront'; hips.add(m); return { g, back };
  }
  const panels = [makePanel(false), makePanel(true)];

  finalize();

  // ---------------------------------------------------------------- poses (pure functions of t)
  const clone = P => { const o = {}; for (const k in P) o[k] = Array.isArray(P[k]) ? P[k].slice() : P[k]; return o; };
  const mixP = (A, B, w) => { const o = {}; for (const k in A) { const a = A[k], b = B[k]; o[k] = Array.isArray(a) ? a.map((x, i) => lerp(x, b[i], w)) : lerp(a, b, w); } return o; };
  const lerpA = (a, b, w) => a.map((x, i) => lerp(x, b[i], w));
  // hand = [px,py,pz, dirx,diry,dirz, polex,poley,polez, frame(0 hips,1 chest)] in nominal chest coords (chest origin ~1.28 m)
  function idleP(t) {
    const br = Math.sin(TAU * t / 4), sw = Math.sin(TAU * t / 8), sw2 = Math.sin(TAU * t / 8 + 1.3), hd = Math.sin(TAU * t / 8 + 2.2);
    return {
      hips: [0.016 * sw, 0.963 + 0.003 * br, 0, 0.015, 0.03 * sw2, -0.022 * sw],
      spine: [0.008 * br, -0.015 * sw2, 0.012 * sw], chest: [-0.02 + 0.014 * br, -0.01 * sw2, 0.012 * sw + 0.0],
      neck: [0.03, 0.04 * hd, 0], head: [0.03 + 0.008 * br, 0.07 * hd, 0.012 * sw],
      fL: [0.125, 0.05, 0, 0.12, 0], fR: [-0.125, -0.05, 0, 0.15, 0],
      hR: [-0.285, -0.31, 0.10, -0.10, -0.80, 0.59, -0.7, 0.0, -0.4, 0],
      hL: [0.285, -0.31, 0.11, 0.10, -0.25, 1, 0.7, 0.0, -0.4, 0],
      wind: [-0.25, 0, -0.75], turb: 0, br, sw: 0,
    };
  }
  const SHIELD_SPEC = { // per action: [normal (chest frame), up offset, along offset]
    idle: [[1, 0.02, 0.38], -0.07, 0.0], draw: [[0.6, 0.06, 1], -0.03, 0], brace: [[0.06, 0.16, 1], 0.0, 0.0], look_up: null, charge: [[0.42, 0.06, 1], -0.02, 0],
  };
  function drawP(t) {
    const I = idleP(t), G = clone(I);
    G.hips = [I.hips[0] * 0.3, 0.93 + 0.003 * I.br, -0.01, 0.04, -0.12, 0]; G.spine = [0.05 + I.spine[0], -0.02, 0]; G.chest = [I.chest[0] + 0.02, -0.08, 0];
    G.neck = [0.0, 0.04, 0]; G.head = [-0.02, 0.06, 0];
    G.fL = [0.13, 0.14, 0, 0.12, 0]; G.fR = [-0.16, -0.19, 0, 0.42, 0];
    G.hR = [-0.15, -0.19, 0.36, 0.02, 0.80, 0.60, -0.6, -0.45, -0.05, 1];
    G.hL = [0.22, -0.21, 0.27, -0.3, 0.2, 1, 0.7, -0.3, -0.25, 1];
    const wb = sstep5(0.1, 1.05, t), P = mixP(I, G, wb);
    const e = sstep5(0.22, 1.2, t), ant = Math.pow(Math.sin(PI * sstep(0.0, 0.42, t)), 2), arc = Math.sin(PI * e);
    const h = lerpA(I.hR, G.hR, e);
    h[0] += -0.07 * arc + 0.01 * ant; h[1] += 0.10 * arc - 0.03 * ant; h[2] += -0.03 * arc - 0.05 * ant;
    h[3] += -0.25 * arc; h[4] += 0.2 * arc - 0.15 * ant; P.hR = h;
    P.hL = lerpA(I.hL, G.hL, sstep5(0.15, 1.0, t));
    const sL = sstep5(0.3, 0.72, t), sR = sstep5(0.42, 0.9, t);
    P.fL = lerpA(I.fL, G.fL, sL); P.fL[2] = 0.055 * Math.sin(PI * sL); P.fR = lerpA(I.fR, G.fR, sR); P.fR[2] = 0.065 * Math.sin(PI * sR);
    P.sw = sstep5(0.15, 1.0, t); return P;
  }
  function braceP(t) {
    const I = idleP(t), B = clone(I);
    B.hips = [0, 0.80, -0.05, 0.12, -0.30, 0.02]; B.spine = [0.15, -0.04, 0]; B.chest = [0.10, -0.04, -0.02]; B.neck = [-0.12, 0.08, 0]; B.head = [-0.10, 0.10, 0];
    B.fL = [0.17, 0.30, 0, 0.25, 0]; B.fR = [-0.20, -0.37, 0, 0.6, 0];
    B.hL = [0.05, -0.03, 0.33, 0, 1, 0.2, 0.75, -0.45, 0.05, 1]; B.hR = [-0.30, -0.27, 0.04, -0.15, -0.35, 0.92, -0.7, 0, -0.45, 1];
    B.wind = [0, 0.25, -6.5]; B.turb = 1;
    const w = sstep5(0, 0.5, t), P = mixP(I, B, w);
    const tr = w * (0.65 + 0.35 * Math.sin(TAU * 0.875 * t));
    const n1 = Math.sin(TAU * 11 * t) * 0.5 + Math.sin(TAU * 17.3 * t + 1) * 0.3 + Math.sin(TAU * 6.7 * t + 2) * 0.4;
    const n2 = Math.sin(TAU * 13.1 * t + 0.5) * 0.5 + Math.sin(TAU * 19.7 * t + 2.1) * 0.3 + Math.sin(TAU * 5.3 * t + 1.2) * 0.4;
    P.chest[0] += 0.010 * n1 * tr; P.chest[2] += 0.008 * n2 * tr; P.spine[0] += 0.005 * n2 * tr; P.hips[0] += 0.003 * n1 * tr;
    P.hips[2] += -0.014 * (0.5 + 0.5 * Math.sin(TAU * 0.7 * t)) * w; P.head[2] += 0.01 * n2 * tr;
    const sL = sstep5(0.0, 0.32, t), sR = sstep5(0.08, 0.45, t);
    P.fL = lerpA(I.fL, B.fL, sL); P.fL[2] = 0.05 * Math.sin(PI * sL); P.fR = lerpA(I.fR, B.fR, sR); P.fR[2] = 0.06 * Math.sin(PI * sR);
    P.sw = w; return P;
  }
  function lookP(t) {
    const I = idleP(t), L = clone(I);
    L.hips = [I.hips[0] * 0.5, I.hips[1] - 0.008, -0.025, -0.03, I.hips[4], I.hips[5] * 0.5];
    L.spine = [I.spine[0] - 0.07, I.spine[1], I.spine[2]]; L.chest = [I.chest[0] - 0.17, I.chest[1] + 0.04, I.chest[2]];
    L.neck = [-0.16, 0.05, 0]; L.head = [-0.24, 0.10 + 0.09 * Math.sin(TAU * t / 8), 0.02];
    L.fR = [-0.13, -0.10, 0, 0.18, 0]; L.hR = [-0.29, -0.29, 0.12, -0.08, -0.74, 0.66, -0.7, 0.0, -0.4, 0];
    L.wind = [-0.3, 0, -1.1];
    const w = sstep5(0.1, 1.6, t), P = mixP(I, L, w);
    const sR = sstep5(0.15, 0.65, t); P.fR = lerpA(I.fR, L.fR, sR); P.fR[2] = 0.03 * Math.sin(PI * sR);
    P.sw = 0; return P;
  }
  const RUN_T = 0.8, Z_F = 0.27, Z_B = -0.33, DUTY = 0.4;
  function runFoot(p) {
    p = ((p % 1) + 1) % 1;
    if (p < DUTY) { const s = p / DUTY; return [Z_F + (Z_B - Z_F) * s, 0, 0.62 * Math.pow(Math.max(0, (s - 0.5) / 0.5), 2)]; }
    const s = (p - DUTY) / (1 - DUTY), m = (Z_B - Z_F) / DUTY * (1 - DUTY);
    const z = (2 * s ** 3 - 3 * s * s + 1) * Z_B + (s ** 3 - 2 * s * s + s) * m + (-2 * s ** 3 + 3 * s * s) * Z_F + (s ** 3 - s * s) * m;
    const lift = 0.21 * Math.sin(PI * s) * (1.2 - 0.4 * s);
    const pitch = 0.62 * (1 - s) ** 2 - 0.4 * Math.sin(PI * s) * s * s;
    return [z, lift, pitch];
  }
  function chargeP(t) {
    const I = idleP(t), w = sstep5(0, 0.45, t), c = TAU * t / RUN_T, R = clone(I);
    R.hips = [0.01 * Math.sin(c), 0.905 - 0.028 * Math.cos(2 * c - TAU * 0.4), 0.03, 0.09 + 0.02 * Math.cos(2 * c), -0.13 * Math.cos(c), 0.035 * Math.sin(c)];
    R.spine = [0.12, 0.05 * Math.cos(c), -0.015 * Math.sin(c)]; R.chest = [0.10 + 0.01 * Math.cos(2 * c), 0.06 * Math.cos(c), -0.01 * Math.sin(c)];
    R.neck = [-0.10, -0.03 * Math.cos(c), 0]; R.head = [-0.14 - 0.015 * Math.cos(2 * c), -0.03 * Math.cos(c), 0];
    const fl = runFoot(t / RUN_T), fr = runFoot(t / RUN_T + 0.5);
    R.fL = [0.11, fl[0], fl[1], 0.08, fl[2]]; R.fR = [-0.11, fr[0], fr[1], 0.08, fr[2]];
    R.hR = [-0.17, -0.15 + 0.022 * Math.sin(2 * c), 0.30, 0.08, 0.42, 0.9, -0.6, -0.5, -0.1, 1];
    R.hL = [0.16, -0.16 + 0.02 * Math.sin(2 * c + 0.6), 0.27, -0.2, 0.2, 1, 0.7, -0.4, -0.2, 1];
    R.wind = [0, 0.1, -3.8]; R.turb = 0.8;
    const P = mixP(I, R, w); P.sw = w; return P;
  }
  const ACTIONS = { idle: idleP, draw: drawP, brace: braceP, look_up: lookP, charge: chargeP };
  const poseAt = (t, a) => (ACTIONS[a] || idleP)(Math.max(0, t));

  // ---------------------------------------------------------------- pose application (IK)
  const _m = new M4(), _q = new Q(), _q2 = new Q(), _a = new V3(), _b = new V3(), _c = new V3(), XA = new V3(1, 0, 0), YA = new V3(0, 1, 0);
  function ik2(upper, lower, targetW, poleW, L1, L2, protrude) {
    upper.parent.updateWorldMatrix(true, false);
    const inv = _m.copy(upper.parent.matrixWorld).invert();
    const T = _a.copy(targetW).applyMatrix4(inv).sub(upper.position), P = _b.copy(poleW).applyMatrix4(inv).sub(upper.position);
    let L = T.length(); const d = T.clone().divideScalar(L || 1);
    L = clamp(L, Math.abs(L1 - L2) + 1e-3, (L1 + L2) * 0.9995);
    const cosA = clamp((L1 * L1 + L * L - L2 * L2) / (2 * L1 * L), -1, 1), A = Math.acos(cosA);
    const pd = P.sub(d.clone().multiplyScalar(P.dot(d))); if (pd.lengthSq() < 1e-8) pd.set(0, 0, 1); pd.normalize();
    const ud = d.clone().multiplyScalar(cosA).addScaledVector(pd, Math.sin(A));
    const Y = ud.clone().negate(), Z = pd.clone().multiplyScalar(protrude); Z.addScaledVector(Y, -Z.dot(Y)).normalize();
    const X = new V3().crossVectors(Y, Z);
    upper.quaternion.copy(basisQ(X, Y, Z));
    const cosB = clamp((L1 * L1 + L2 * L2 - L * L) / (2 * L1 * L2), -1, 1), bend = PI - Math.acos(cosB);
    lower.quaternion.setFromAxisAngle(XA, protrude > 0 ? bend : -bend);
  }
  function setWorldQ(obj, qW) { obj.parent.updateWorldMatrix(true, false); obj.parent.getWorldQuaternion(_q2); obj.quaternion.copy(_q2.invert().multiply(qW)); }
  const hipsQ = new Q(), chestQ = new Q(), rigQ = new Q();
  function frameP(p, f) { const h = hips.localToWorld(new V3(p[0], p[1] + 0.30, p[2])), c = chest.localToWorld(new V3(p[0], p[1], p[2])); return h.lerp(c, f); }
  function frameD(d, f) { const v = new V3(d[0], d[1], d[2]); return v.clone().applyQuaternion(hipsQ).lerp(v.applyQuaternion(chestQ), f).normalize(); }
  const mounts = {}; let mountsReady = false;
  const QI = new Q();
  function applyPose(P, action) {
    hips.position.set(P.hips[0], P.hips[1], P.hips[2]); hips.rotation.set(P.hips[3], P.hips[4], P.hips[5]);
    spine.rotation.set(...P.spine); chest.rotation.set(...P.chest); neck.rotation.set(...P.neck); head.rotation.set(...P.head);
    for (const k of ['L', 'R']) { const S2 = side[k], hd = P['h' + k]; const raise = sstep(-0.3, 0.05, hd[1]) * hd[9];
      S2.clav.rotation.set(0, -S2.s * 0.18 * sstep(0.1, 0.35, hd[2]) * hd[9], S2.s * (0.006 * P.br + 0.16 * raise)); }
    object.updateWorldMatrix(true, true);
    rig.getWorldQuaternion(rigQ); hips.getWorldQuaternion(hipsQ); chest.getWorldQuaternion(chestQ);
    // legs
    for (const k of ['L', 'R']) {
      const S2 = side[k], f = P['f' + k], yaw = S2.s * f[3], pitch = f[4];
      const qf = new Q().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      const ball = new V3(0, -0.08, 0.15).applyQuaternion(qf), heel = new V3(0, -0.08, -0.06).applyQuaternion(qf);
      const ay = Math.max(-ball.y, -heel.y) + f[2];
      const tgt = rig.localToWorld(new V3(f[0], ay, f[1]));
      const hipW = S2.thigh.getWorldPosition(new V3());
      const fwd = new V3(Math.sin(yaw) * 0.4 + S2.s * 0.05, 0, Math.cos(yaw)).applyQuaternion(rigQ);
      const pole = hipW.clone().add(tgt).multiplyScalar(0.5).addScaledVector(fwd, 0.8);
      ik2(S2.thigh, S2.shin, tgt, pole, LL1, LL2, 1);
      setWorldQ(S2.foot, rigQ.clone().multiply(qf));
      S2.poleyn.quaternion.slerpQuaternions(QI, S2.shin.quaternion, 0.5);
    }
    // arms
    for (const k of ['L', 'R']) {
      const S2 = side[k], h = P['h' + k], f = h[9];
      const tgt = frameP(h, f), pole = frameP([h[6], h[7], h[8]], f);
      ik2(S2.upper, S2.fore, tgt, pole, LA1, LA2, -1);
      S2.fore.updateWorldMatrix(true, false);
      const Z = frameD([h[3], h[4], h[5]], f), Yh = new V3(0, 1, 0).applyQuaternion(S2.fore.getWorldQuaternion(new Q()));
      Yh.addScaledVector(Z, -Yh.dot(Z)).normalize(); const X = new V3().crossVectors(Yh, Z);
      const qS = basisQ(X, Yh, Z), alpha = k === 'R' ? ALPHA_R : ALPHA_L;
      setWorldQ(S2.hand, qS.multiply(new Q().setFromAxisAngle(XA, -alpha)));
      S2.paul.quaternion.slerpQuaternions(QI, S2.upper.quaternion, 0.42);
      S2.couter.quaternion.slerpQuaternions(QI, S2.fore.quaternion, 0.5);
    }
    // shield mount
    if (mountsReady) {
      const m0 = mounts.idle, m1 = mounts[action] || m0, w = P.sw;
      shield.position.lerpVectors(m0.p, m1.p, w); shield.quaternion.slerpQuaternions(m0.q, m1.q, w);
    }
    object.updateWorldMatrix(true, true);
  }
  function computeMount(action, t) {
    const spec = SHIELD_SPEC[action]; if (!spec) return null;
    const P = poseAt(t, action); applyPose(P, action);
    const fore = side.L.fore, hand = side.L.hand, e = fore.getWorldPosition(new V3()), w = hand.getWorldPosition(new V3());
    const fd = w.clone().sub(e).normalize(), mid = e.clone().lerp(w, 0.5 + spec[2]);
    const n = frameD(spec[0], 1); n.addScaledVector(fd, -n.dot(fd)).normalize();
    const up = new V3(0, 1, 0).applyQuaternion(action === 'idle' ? rigQ : chestQ); up.addScaledVector(n, -up.dot(n)).normalize();
    const X = new V3().crossVectors(up, n), qW = basisQ(X, up, n);
    const pW = mid.addScaledVector(n, 0.118).addScaledVector(up, spec[1]);
    const inv = fore.matrixWorld.clone().invert(); const mW = new M4().compose(pW, qW, new V3(1, 1, 1)), mL = inv.multiply(mW);
    const p = new V3(), q = new Q(), sc = new V3(); mL.decompose(p, q, sc); return { p, q };
  }
  const HOLD = { idle: 0, draw: 2.0, brace: 1.0, charge: 1.0 };
  for (const a of Object.keys(HOLD)) mounts[a] = computeMount(a, HOLD[a]);
  mountsReady = true;

  // ---------------------------------------------------------------- secondary motion: plume + cloth
  const pitchOf = P => P.hips[3] + P.spine[0] + P.chest[0] + P.neck[0] + P.head[0];
  function updatePlume(t, action, P) {
    const pos = plumeGeo.attributes.position, headQ = head.getWorldQuaternion(new Q());
    const wL = new V3(...P.wind).applyQuaternion(rigQ).applyQuaternion(headQ.clone().invert());
    const mag = wL.length(), k = clamp(mag / 5, 0, 1), amp = 0.05 + Math.min(0.3, 0.045 * mag);
    const p0 = pitchOf(P), lags = [], ys = [];
    for (let s = 0; s <= PSEG; s++) { const Pp = poseAt(t - s * 0.028, action); lags.push(pitchOf(Pp) - p0); ys.push(Pp.hips[1] - P.hips[1]); }
    const tmp = new V3(), dir = new V3(), sd = new V3();
    plumeStrips.forEach((st, i) => {
      tmp.set(PLUME_BASE.x + st.bx, PLUME_BASE.y, PLUME_BASE.z + st.bz);
      for (let s = 0; s <= PSEG; s++) {
        const u = s / PSEG;
        const flut = amp * u * ((1 - k) * Math.sin(TAU * 0.5 * t * st.fr * 2 - 0.9 * s + st.ph) * 0.8 + k * (Math.sin(TAU * 3 * t * st.fr - 1.3 * s + st.ph) * 0.7 + Math.sin(TAU * 5 * t - 2.1 * s + st.ph2) * 0.3));
        let th = st.th0 + st.bend * Math.pow(u, 1.35) + 0.9 * lags[s] * u - ys[s] * 7 * u - 0.11 * clamp(wL.z, -8, 4) * u - 0.04 * wL.y * u + flut;
        th = clamp(th, -0.3, 2.95);
        const psi = st.psi * (1 + 0.5 * u) + clamp(wL.x, -4, 4) * 0.10 * u + 0.25 * flut * Math.sin(st.ph2);
        dir.set(Math.sin(th) * Math.sin(psi), Math.cos(th), -Math.sin(th) * Math.cos(psi));
        if (s > 0) tmp.addScaledVector(dir, st.len / PSEG);
        sd.set(Math.cos(psi), 0, Math.sin(psi)); sd.addScaledVector(dir, -sd.dot(dir)).normalize();
        const w = st.w * (s === 0 ? 0.6 : (1 - 0.75 * u) * (0.8 + 0.4 * Math.sin(PI * Math.min(1, u * 1.6))));
        const vi = (i * (PSEG + 1) + s) * 2;
        pos.setXYZ(vi, tmp.x - sd.x * w / 2, tmp.y - sd.y * w / 2, tmp.z - sd.z * w / 2); pos.setXYZ(vi + 1, tmp.x + sd.x * w / 2, tmp.y + sd.y * w / 2, tmp.z + sd.z * w / 2);
      }
    });
    pos.needsUpdate = true; plumeGeo.computeVertexNormals();
  }
  function updateCloth(t, action, P) {
    const hipsWQ = hips.getWorldQuaternion(new Q()), invH = hipsWQ.clone().invert();
    const wL = new V3(...P.wind).applyQuaternion(rigQ).applyQuaternion(invH), mag = wL.length(), k = clamp(mag / 5, 0, 1);
    // hips velocity lag (pose history)
    const Pp = poseAt(t - 0.1, action), vel = new V3(P.hips[0] - Pp.hips[0], P.hips[1] - Pp.hips[1], P.hips[2] - Pp.hips[2]).multiplyScalar(10);
    const dyaw = (P.hips[4] - Pp.hips[4]) * 10;
    // leg collision spheres in hips space
    const sph = [];
    for (const kk of ['L', 'R']) { const S2 = side[kk];
      const hp = hips.worldToLocal(S2.thigh.getWorldPosition(new V3())), kn = hips.worldToLocal(S2.shin.getWorldPosition(new V3())), an = hips.worldToLocal(S2.foot.getWorldPosition(new V3()));
      for (let i = 0; i <= 10; i++) sph.push([hp.clone().lerp(kn, i / 10), lerp(0.103, 0.088, i / 10)]);
      for (let i = 1; i <= 8; i++) sph.push([kn.clone().lerp(an, i / 8), lerp(0.08, 0.062, i / 8)]); }
    const rowLen = CL_LEN / CJ;
    for (const pn of panels) {
      const pos = pn.g.attributes.position, sg = pn.back ? -1 : 1;
      const X = new Float32Array((CI + 1) * (CJ + 1)), Y = new Float32Array(X.length), Z = new Float32Array(X.length);
      for (let j = 0; j <= CJ; j++) {
        const h = j / CJ, yw = CL_TOP - CL_LEN * h, rx = clothRx(yw), rz = rx * (pn.back ? 0.84 : 0.90) + 0.004;
        const half = pn.back ? 0.80 + 0.22 * h : 0.62 + 0.26 * h;
        for (let i = 0; i <= CI; i++) {
          const a = (i / CI * 2 - 1) * half + (pn.back ? PI : 0), q = j * (CI + 1) + i;
          let x = rx * Math.sin(a), y = yw - 0.98, z = rz * Math.cos(a);
          const hh = Math.pow(h, 1.4), lat = i / CI * 2 - 1;
          const flut = (0.007 + Math.min(0.03, 0.0045 * mag)) * Math.pow(h, 1.5) *
            ((1 - k) * (Math.sin(TAU * 0.5 * t - 5 * h + 2.2 * lat + (pn.back ? 1.7 : 0)) + 0.5 * Math.sin(TAU * 0.75 * t - 7 * h - 3 * lat)) +
              k * (Math.sin(TAU * 2.5 * t - 9 * h + 4 * lat + (pn.back ? 1.1 : 0)) + 0.6 * Math.sin(TAU * 4 * t - 13 * h - 5 * lat)));
          z += sg * flut * 1.0 + clamp(wL.z, -8, 8) * 0.026 * hh - vel.z * 0.05 * h;
          x += clamp(wL.x, -8, 8) * 0.02 * hh - vel.x * 0.05 * h - dyaw * 0.04 * h * (pn.back ? -1 : 1) + flut * 0.3 * lat;
          y += Math.min(0.12, 0.012 * mag) * h * h * (pn.back ? 1 : 0.3) - vel.y * 0.04 * h;
          X[q] = x; Y[q] = y; Z[q] = z;
        }
      }
      for (let i = 0; i <= CI; i++) {
        for (let j = 1; j <= CJ; j++) { // leg collision (keep outside), hang below pushed rows, column inextensibility
          const q = j * (CI + 1) + i, qa = q - (CI + 1); let z = Z[q];
          for (const [c, r] of sph) { const dx = X[q] - c.x, dy = Y[q] - c.y, d2 = dx * dx + dy * dy; if (d2 < r * r) { const zc = c.z + sg * (Math.sqrt(r * r - d2) + 0.012);
            if (sg > 0 ? zc > z : zc < z) z = zc; } }
          const lim = Z[qa] - sg * rowLen * 0.7; if (sg > 0 ? z < lim : z > lim) z = lim;
          Z[q] = z;
          const dx = X[q] - X[qa], dz = Z[q] - Z[qa]; const dy = Math.sqrt(Math.max(rowLen * rowLen * 0.15, rowLen * rowLen - dx * dx - dz * dz));
          Y[q] = Math.min(Y[q], Y[qa] - dy * 0.98) + (Y[q] - (Y[qa] - dy)) * 0.0;
        }
      }
      for (let q = 0; q < X.length; q++) pos.setXYZ(q, X[q], Y[q], Z[q]);
      pos.needsUpdate = true; pn.g.computeVertexNormals();
    }
  }

  function update(t, action = 'idle') {
    if (!ACTIONS[action]) action = 'idle';
    const P = poseAt(t, action);
    applyPose(P, action);
    updatePlume(t, action, P);
    updateCloth(t, action, P);
  }
  update(0, 'idle');

  // Self-shadow acne guard: DoubleSide thin shells render into the shadow map double-sided, and a bias-less
  // point light then shadows every surface onto itself (moire). Push our shadow-caster distance/depth back a bit.
  const distMat = new THREE.MeshDistanceMaterial();
  distMat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('float dist = length( vWorldPosition - referencePosition );', 'float dist = length( vWorldPosition - referencePosition ) + 0.035;'); };
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });
  object.traverse(o => { if (o.isMesh) { o.customDistanceMaterial = distMat; o.customDepthMaterial = depthMat; } });
  console.log('[knight] triangles (static):', triCount);
  object.userData.triangles = triCount;
  object.userData.chargeGroundSpeed = (Z_F - Z_B) / (DUTY * RUN_T);
  return {
    object, height: 1.85,
    frame: { target: [0, 1.12, 0], dist: 4.4 },
    actions: Object.keys(ACTIONS),
    update,
    parts: { swordTip, shield, head, rightHand: side.R.hand, leftHand: side.L.hand, sword, chest, hips, plume },
  };
}
