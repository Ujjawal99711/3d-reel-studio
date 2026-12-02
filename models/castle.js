// Gothic castle on a rocky cliff — procedural, Three.js r170.
// Castle Architect agent. 1 unit = 1 m. Origin = ground centre, castle faces +Z.
import { mergeGeometries, mergeVertices as mergeVerts0 } from 'three/addons/utils/BufferGeometryUtils.js';
const mergeVerts = (g) => { g.deleteAttribute('normal'); g.deleteAttribute('uv'); return mergeVerts0(g); };

export async function build(THREE, { renderer, quality } = {}) {
  const T = THREE;
  const P = 9;                       // plateau (courtyard) height on top of the cliff
  const maxAniso = Math.min(2, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
  const V2 = (x, y) => new T.Vector2(x, y);
  const V3 = (x, y, z) => new T.Vector3(x, y, z);
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;

  // ---------------------------------------------------------------- noise
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function makePerlin(seed) {
    const r = mulberry32(seed), perm = new Uint8Array(256); for (let i = 0; i < 256; i++) perm[i] = i;
    for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    const p = new Uint8Array(512); for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10), L = (a, b, t) => a + t * (b - a);
    const g = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : (h === 12 || h === 14 ? x : z); return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
    return (x, y, z) => {
      const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z); const X = fx & 255, Y = fy & 255, Z = fz & 255;
      x -= fx; y -= fy; z -= fz; const u = fade(x), v = fade(y), w = fade(z);
      const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
      return L(L(L(g(p[AA], x, y, z), g(p[BA], x - 1, y, z), u), L(g(p[AB], x, y - 1, z), g(p[BB], x - 1, y - 1, z), u), v),
        L(L(g(p[AA + 1], x, y, z - 1), g(p[BA + 1], x - 1, y, z - 1), u), L(g(p[AB + 1], x, y - 1, z - 1), g(p[BB + 1], x - 1, y - 1, z - 1), u), v), w);
    };
  }
  const perlin = makePerlin(1337);
  const fbm3 = (x, y, z, o = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * perlin(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; };
  function tileNoise(rng, px, py = px) {
    const g = new Float32Array(px * py); for (let i = 0; i < g.length; i++) g[i] = rng() * 2 - 1;
    return (u, v) => {
      const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px, y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
      const a = g[y0 * px + x0], b = g[y0 * px + x1], c = g[y1 * px + x0], d = g[y1 * px + x1];
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
  }
  function tileFbm(rng, px, py, oct, gain = 0.5) {
    const ns = []; for (let o = 0; o < oct; o++) ns.push(tileNoise(rng, px << o, py << o));
    return (u, v) => { let s = 0, a = 1, n = 0; for (let o = 0; o < oct; o++) { s += a * ns[o](u, v); n += a; a *= gain; } return s / n; };
  }

  // ---------------------------------------------------------------- canvas textures
  function canvasTex(w, h, rgba, { srgb = false, repeat = true } = {}) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); const id = ctx.createImageData(w, h); id.data.set(rgba); ctx.putImageData(id, 0, 0);
    const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = maxAniso; t.needsUpdate = true; return t;
  }
  function normalFromHeight(H, S, strength) {
    const out = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const l = H[y * S + ((x - 1 + S) % S)], r = H[y * S + ((x + 1) % S)], u = H[((y - 1 + S) % S) * S + x], d = H[((y + 1) % S) * S + x];
      let nx = (l - r) * strength, ny = (d - u) * strength, nz = 1; const il = 1 / Math.hypot(nx, ny, nz);
      const i = (y * S + x) * 4; out[i] = (nx * il * 0.5 + 0.5) * 255; out[i + 1] = (ny * il * 0.5 + 0.5) * 255; out[i + 2] = (nz * il * 0.5 + 0.5) * 255; out[i + 3] = 255;
    }
    return out;
  }
  function texSet(S, H, A, R, nStrength) {
    return { map: canvasTex(S, S, A, { srgb: true }), normalMap: canvasTex(S, S, normalFromHeight(H, S, nStrength)), roughnessMap: canvasTex(S, S, R) };
  }

  // Ashlar: running-bond dressed stone blocks with recessed mortar, chipped arrises, per-block tone
  function genAshlar(seed, { S = 1024, tile = 4, rows = 12, minW = 0.45, maxW = 1.2, base = [92, 94, 95], mortar = [104, 102, 97], tv = 0.13 } = {}) {
    const rng = mulberry32(seed);
    const H = new Float32Array(S * S), A = new Uint8ClampedArray(S * S * 4), R = new Uint8ClampedArray(S * S * 4);
    const rh = []; let sum = 0; for (let i = 0; i < rows; i++) { const h = 0.7 + rng() * 0.6; rh.push(h); sum += h; }
    const rowStart = [0]; let acc = 0; for (let i = 0; i < rows; i++) { acc += rh[i]; rowStart.push(Math.round(acc / sum * S)); } rowStart[rows] = S;
    const rowOf = new Int16Array(S); for (let r = 0; r < rows; r++) for (let y = rowStart[r]; y < rowStart[r + 1]; y++) rowOf[y] = r;
    const off = [], blockOf = new Int32Array(rows * S), bS = [], bE = [], tone = [], tx = [], ty = [], hue = [];
    for (let r = 0; r < rows; r++) {
      off.push((rng() * S) | 0); const ws = []; let s = 0; while (s < S) { const w = (minW + rng() * (maxW - minW)) / tile * S; ws.push(w); s += w; }
      const k = S / s; let x = 0;
      for (let i = 0; i < ws.length; i++) {
        const id = bS.length, x0 = Math.round(x); x += ws[i] * k; const x1 = i === ws.length - 1 ? S : Math.round(x);
        bS.push(x0); bE.push(x1); tone.push(1 + (rng() * 2 - 1) * tv); tx.push((rng() * 2 - 1) * 0.1); ty.push((rng() * 2 - 1) * 0.1); hue.push(rng() * 2 - 1);
        for (let xx = x0; xx < x1; xx++) blockOf[r * S + xx] = id;
      }
    }
    const nL = tileFbm(rng, 5, 5, 5), nG = tileFbm(rng, 160, 160, 2), bev = [], nF = tileFbm(rng, 40, 40, 3), nM = tileFbm(rng, 20, 20, 3), nC = tileFbm(rng, 10, 10, 4), nS = tileFbm(rng, 3, 3, 4);
    for (let y = 0; y < S; y++) {
      const r = rowOf[y], y0 = rowStart[r], y1 = rowStart[r + 1], dy = Math.min(y - y0, y1 - 1 - y), rH = y1 - y0;
      for (let x = 0; x < S; x++) {
        const xs = (x + off[r]) % S, b = blockOf[r * S + xs], dx = Math.min(xs - bS[b], bE[b] - 1 - xs);
        const u = x / S, v = y / S, l = nL(u, v), gr = nG(u, v), f = nF(u, v) * 0.7 + gr * 0.5, m = nM(u, v), c = nC(u, v), st = nS(u, v);
        const mw = 2.4 + (m + 0.5) * 3.2, d = Math.min(dx, dy) + f * 2.5;
        let h, cr, cg, cb, ro; const i = (y * S + x) * 4;
        if (d < mw) {
          h = 0.08 + 0.08 * f; const t = 0.85 + 0.35 * (l + 0.5);
          cr = mortar[0] * t; cg = mortar[1] * t; cb = mortar[2] * t; ro = 0.97;
        } else {
          let e = Math.min(1, (d - mw) / (6 + 8 * ((hue[b] + 1) * 0.5))); e = e * e * (3 - 2 * e);
          if (c > 0.12 && d < mw + 16) e *= 0.25 + 0.75 * clamp(1 - (c - 0.12) * 6);           // chipped arrises
          const bw = bE[b] - bS[b], cx = (xs - bS[b]) / bw - 0.5, cy = (y - y0) / rH - 0.5;
          h = 0.22 + 0.5 * e + 0.25 * l + 0.09 * f + tx[b] * cx + ty[b] * cy;
          const t = tone[b] * (0.93 + 0.12 * (l + 0.5)) + f * 0.12 + gr * 0.08;
          const hu = hue[b] * 0.03;
          cr = base[0] * t * (1 + hu); cg = base[1] * t; cb = base[2] * t * (1 - hu);
          // fine speckle + darker pits
          const sp = f > 0.28 ? 0.8 : 1; cr *= sp; cg *= sp; cb *= sp;
          ro = 0.74 + 0.16 * (f + 0.5) + 0.06 * (1 - e);
        }
        // broad stains baked into the tile (very subtle; strong stains come from vertex colour)
        const stn = 0.95 + 0.1 * (st + 0.5); cr *= stn; cg *= stn; cb *= stn;
        H[y * S + x] = h; A[i] = cr; A[i + 1] = cg; A[i + 2] = cb; A[i + 3] = 255;
        const rr = clamp(ro) * 255; R[i] = rr; R[i + 1] = rr; R[i + 2] = rr; R[i + 3] = 255;
      }
    }
    return texSet(S, H, A, R, 5.5);
  }

  // Rock: layered sediment + ridged cracks
  function genRock(seed, S = 1024) {
    const rng = mulberry32(seed);
    const H = new Float32Array(S * S), A = new Uint8ClampedArray(S * S * 4), R = new Uint8ClampedArray(S * S * 4);
    const nB = tileFbm(rng, 4, 4, 6, 0.55), nStr = tileFbm(rng, 3, 28, 4), nCr = tileFbm(rng, 6, 6, 4), nF = tileFbm(rng, 64, 64, 2), nLi = tileFbm(rng, 8, 8, 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, b = nB(u, v), s = nStr(u, v), c = nCr(u, v), f = nF(u, v), li = nLi(u, v);
      const ridge = 1 - Math.abs(b) * 2;
      const crack = sstep(0.035, 0.0, Math.abs(c));
      let h = 0.45 + 0.35 * b + 0.18 * ridge + 0.28 * s + 0.06 * f - 0.35 * crack;
      const t = 0.8 + 0.5 * (b + 0.5) + 0.25 * s;
      let cr = 78 * t, cg = 77 * t, cb = 74 * t;
      cr *= 1 - 0.45 * crack; cg *= 1 - 0.45 * crack; cb *= 1 - 0.45 * crack;
      if (li > 0.16) { const k = sstep(0.16, 0.3, li) * 0.5; cr = mix(cr, 120, k); cg = mix(cg, 126, k); cb = mix(cb, 108, k); } // lichen
      const i = (y * S + x) * 4; H[y * S + x] = h; A[i] = cr; A[i + 1] = cg; A[i + 2] = cb; A[i + 3] = 255;
      const ro = clamp(0.82 + 0.15 * (f + 0.5) + 0.1 * crack) * 255; R[i] = R[i + 1] = R[i + 2] = ro; R[i + 3] = 255;
    }
    return texSet(S, H, A, R, 7);
  }

  // Slate: overlapping rectangular slates, bottom edge thick
  function genSlate(seed, S = 512, rows = 10) {
    const rng = mulberry32(seed);
    const H = new Float32Array(S * S), A = new Uint8ClampedArray(S * S * 4), R = new Uint8ClampedArray(S * S * 4);
    const rh = S / rows, nF = tileFbm(rng, 32, 32, 3), nL = tileFbm(rng, 4, 4, 4);
    const rowsW = []; for (let r = 0; r < rows; r++) { const ws = []; let s = 0; while (s < S) { const w = S * (0.07 + rng() * 0.06); ws.push(w); s += w; } const k = S / s; let x = 0, arr = []; for (const w of ws) { arr.push([x, x + w * k, 0.75 + rng() * 0.5, rng()]); x += w * k; } rowsW.push({ off: (rng() * S) | 0, arr }); }
    for (let y = 0; y < S; y++) {
      const r = Math.min(rows - 1, Math.floor(y / rh)), fy = (y - r * rh) / rh; const row = rowsW[r];
      for (let x = 0; x < S; x++) {
        const xs = (x + row.off) % S; let tile = row.arr[0]; for (const a of row.arr) if (xs >= a[0] && xs < a[1]) { tile = a; break; }
        const dx = Math.min(xs - tile[0], tile[1] - xs), u = x / S, v = y / S, f = nF(u, v), l = nL(u, v);
        let h = 0.2 + 0.7 * fy + 0.05 * f;            // row bottom (larger y in canvas = lower on roof) is the thick lip
        if (dx < 1.6) h *= 0.3; if (fy > 0.94) h *= 0.5;
        const t = tile[2] * (0.85 + 0.3 * (l + 0.5)) + 0.1 * f;
        let cr = 50 * t, cg = 56 * t, cb = 64 * t;
        if (tile[3] > 0.92) { cr *= 1.25; cg *= 1.2; cb *= 1.05; }     // odd brownish slate
        if (dx < 1.6 || fy > 0.94) { cr *= 0.4; cg *= 0.4; cb *= 0.4; }
        const i = (y * S + x) * 4; H[y * S + x] = h; A[i] = cr; A[i + 1] = cg; A[i + 2] = cb; A[i + 3] = 255;
        const ro = clamp(0.5 + 0.25 * (f + 0.5) + (tile[2] - 1) * 0.3) * 255; R[i] = R[i + 1] = R[i + 2] = ro; R[i + 3] = 255;
      }
    }
    return texSet(S, H, A, R, 4);
  }

  function genWood(seed, S = 256) {
    const rng = mulberry32(seed); const H = new Float32Array(S * S), A = new Uint8ClampedArray(S * S * 4), R = new Uint8ClampedArray(S * S * 4);
    const nG = tileFbm(rng, 4, 64, 3), nK = tileFbm(rng, 8, 8, 3); const planks = 8;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, pl = Math.floor(u * planks), fx = u * planks - pl; const g = nG(u, v), k = nK(u, v);
      const gap = fx < 0.04 || fx > 0.96; const tone = 0.8 + 0.4 * mulberry32(pl * 77 + 3)();
      let h = gap ? 0.1 : 0.7 + 0.2 * g; const t = tone * (0.75 + 0.5 * (g + 0.5)) * (gap ? 0.3 : 1);
      const i = (y * S + x) * 4; H[y * S + x] = h; A[i] = 66 * t; A[i + 1] = 46 * t; A[i + 2] = 30 * t; A[i + 3] = 255;
      const ro = (0.75 + 0.2 * (k + 0.5)) * 255; R[i] = R[i + 1] = R[i + 2] = ro; R[i + 3] = 255;
    }
    return texSet(S, H, A, R, 3);
  }

  // Leaded diamond quarries for warm-lit windows (emissive map)
  function genLeaded(S = 256) {
    const rng = mulberry32(99); const A = new Uint8ClampedArray(S * S * 4); const nF = tileFbm(rng, 8, 8, 3);
    const n = 4; // diamonds per tile
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S * n, v = y / S * n * 0.75; const a = u + v, b = u - v;
      const fa = a - Math.floor(a), fb = b - Math.floor(b); const ld = Math.min(fa, 1 - fa, fb, 1 - fb);
      const cell = (Math.floor(a) * 31 + Math.floor(b) * 17) & 255; const pv = 0.7 + 0.3 * mulberry32(cell + 11)();
      const lead = sstep(0.035, 0.06, ld); const f = nF(x / S, y / S);
      const t = pv * lead * (0.85 + 0.3 * (f + 0.5));
      const i = (y * S + x) * 4; A[i] = 255 * t; A[i + 1] = 165 * t; A[i + 2] = 70 * t; A[i + 3] = 255;
    }
    return canvasTex(S, S, A, { srgb: true });
  }
  // Stained-glass rose (emissive map, polar)
  function genRose(S = 512) {
    const A = new Uint8ClampedArray(S * S * 4);
    const pal = [[40, 70, 210], [200, 30, 35], [235, 170, 50], [40, 150, 80], [130, 40, 170]];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, r = Math.hypot(u, v), a = Math.atan2(v, u);
      const seg = (a / (Math.PI * 2) + 1) * 12, si = Math.floor(seg) % 12, fs = seg - Math.floor(seg);
      let c, lead = 1;
      if (r < 0.22) { c = pal[3]; lead = sstep(0.0, 0.02, Math.abs(r - 0.22)) ; }
      else if (r < 0.62) { c = pal[(si % 2) ? 0 : 1]; lead = Math.min(sstep(0.0, 0.04, Math.min(fs, 1 - fs)), sstep(0, 0.02, Math.abs(r - 0.22))); const pet = Math.abs(fs - 0.5) * 2; if (r > 0.3 + 0.25 * (1 - pet * pet)) c = pal[2]; }
      else { c = pal[(si % 3 === 0) ? 2 : (si % 3 === 1 ? 0 : 4)]; const fs2 = seg * 2 - Math.floor(seg * 2); lead = Math.min(sstep(0, 0.05, Math.min(fs2, 1 - fs2)), sstep(0, 0.015, Math.abs(r - 0.62)), sstep(0, 0.015, Math.abs(r - 0.82))); }
      if (r > 0.97) lead = 0;
      const k = lead * (0.75 + 0.25 * Math.sin(x * 0.31 + y * 0.17) * Math.sin(y * 0.23));
      const i = (y * S + x) * 4; A[i] = c[0] * k; A[i + 1] = c[1] * k; A[i + 2] = c[2] * k; A[i + 3] = 255;
    }
    return canvasTex(S, S, A, { srgb: true, repeat: false });
  }
  function genMoon(S = 512) {
    const A = new Uint8ClampedArray(S * S * 4); const pm = makePerlin(4242); const rng = mulberry32(5);
    const craters = []; for (let i = 0; i < 60; i++) craters.push([rng() * 2 - 1, rng() * 2 - 1, 0.01 + Math.pow(rng(), 3) * 0.12]);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, r = Math.hypot(u, v); const i = (y * S + x) * 4;
      if (r > 0.985) { A[i + 3] = 0; continue; }
      const mu = Math.sqrt(1 - r * r); let t = 0.72 + 0.28 * Math.pow(mu, 0.45);                       // limb darkening
      const m = pm(u * 1.6 + 3, v * 1.6, 1.7) + 0.5 * pm(u * 3.7, v * 3.7, 7.1) + 0.25 * pm(u * 8, v * 8, 2.2); t *= 1 - 0.26 * sstep(-0.02, 0.22, m); // maria
      t *= 0.94 + 0.06 * pm(u * 26, v * 26, 2) + 0.03 * pm(u * 70, v * 70, 5);
      for (const c of craters) { const d = Math.hypot(u - c[0], v - c[1]) / c[2]; if (d < 2.5) t *= 1 + 0.10 * Math.exp(-d * d * 2.5) - 0.06 * Math.exp(-((d - 1) ** 2) * 30); }
      const a = sstep(0.985, 0.965, r);
      A[i] = clamp(212 * t, 0, 255); A[i + 1] = clamp(228 * t, 0, 255); A[i + 2] = clamp(236 * t, 0, 255); A[i + 3] = 255 * a;
    }
    return canvasTex(S, S, A, { srgb: true, repeat: false });
  }
  function genGlow(S = 256, col = [255, 255, 255], k = 3.2) {
    const A = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const r = Math.hypot((x + 0.5) / S * 2 - 1, (y + 0.5) / S * 2 - 1); const a = r >= 1 ? 0 : Math.exp(-r * k) * (1 - r) * (1 - r);
      const i = (y * S + x) * 4; A[i] = col[0]; A[i + 1] = col[1]; A[i + 2] = col[2]; A[i + 3] = 255 * a;
    }
    return canvasTex(S, S, A, { srgb: true, repeat: false });
  }
  function genCloud(seed, S = 512) {
    const A = new Uint8ClampedArray(S * S * 4); const pm = makePerlin(seed);
    const den = (u, v) => { const wx = pm(u * 1.7, v * 1.7, seed) * 0.35, wy = pm(u * 1.7 + 9, v * 1.7, seed) * 0.35; const e = Math.hypot(u * 1.0, v * 1.7 + 0.15 * u * u); const fall = sstep(1.0, 0.35, e);
      return fall * (0.5 + 1.5 * fbm3((u + wx) * 2.4 + seed, (v + wy) * 3.6, seed * 0.37, 6)) + 0.12 * (1 - Math.abs(pm(u * 6, v * 8, 3)) * 2) * fall; };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1; const d = den(u, v); const a = sstep(0.46, 0.7, d);
      const lit = clamp(1.0 - (den(u + 0.02, v - 0.05) - d) * 4.0 - (d - 0.5) * 0.9); // light from above (-v): exposed edges brighter, thick cores dark
      const i = (y * S + x) * 4; A[i] = mix(8, 118, lit * lit * lit); A[i + 1] = mix(13, 146, lit * lit * lit); A[i + 2] = mix(19, 160, lit * lit * lit); A[i + 3] = 255 * a * 0.95;
    }
    return canvasTex(S, S, A, { srgb: true, repeat: false });
  }
  function genFlame(W = 128, Hh = 256) {
    const A = new Uint8ClampedArray(W * Hh * 4); const pm = makePerlin(77);
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W * 2 - 1, v = 1 - (y + 0.5) / Hh; // v: 0 bottom, 1 top
      const wob = 0.18 * pm(v * 4, 0.3, 1) * v; const w = 0.62 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.05 + 0.04)), 0.7) * (1 - v * 0.55);
      const d = Math.abs(u - wob) / Math.max(0.001, w); let a = sstep(1, 0.25, d) * sstep(1.0, 0.55, v) * sstep(0.0, 0.08, v);
      a *= 0.75 + 0.25 * pm(u * 5, v * 9, 4);
      const core = sstep(0.55, 0.0, d) * sstep(0.7, 0.1, v);
      const i = (y * W + x) * 4; A[i] = 255; A[i + 1] = clamp(90 + 150 * core + 40 * (1 - v), 0, 255); A[i + 2] = clamp(20 + 170 * core * core, 0, 255); A[i + 3] = clamp(a * 255, 0, 255);
    }
    return canvasTex(W, Hh, A, { srgb: true, repeat: false });
  }
  function genSmoke(S = 128) {
    const A = new Uint8ClampedArray(S * S * 4); const pm = makePerlin(31);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, r = Math.hypot(u, v);
      const a = sstep(1, 0.2, r + 0.25 * fbm3(u * 3, v * 3, 0.5, 3)); const i = (y * S + x) * 4; A[i] = 40; A[i + 1] = 38; A[i + 2] = 36; A[i + 3] = a * 255;
    }
    return canvasTex(S, S, A, { srgb: true, repeat: false });
  }

  const texStone = genAshlar(11);
  const texRock = genRock(23);
  const texSlate = genSlate(31);
  const texWood = genWood(41);
  const texLead = genLeaded();
  const texRose = genRose();

  // ---------------------------------------------------------------- materials
  // quality: 'fast' (default; Lambert + normal maps on the big stone/rock surfaces -> ~2x cheaper per pixel on SwiftShader)
  //          'high' (MeshStandardMaterial with roughness maps everywhere). Override: build(THREE,{renderer, quality:'high'}) or ?castleHQ
  const HQ = quality === 'high' || (typeof location !== 'undefined' && location.search.includes('castleHQ'));
  const Big = HQ ? T.MeshStandardMaterial : T.MeshLambertMaterial;
  const bigOpts = (o) => { if (!HQ) { delete o.roughness; delete o.metalness; delete o.roughnessMap; } return o; };
  const mats = {
    stone: new Big(bigOpts({ ...texStone, color: HQ ? 0xc4c8c8 : 0xb4b8b8, vertexColors: true, roughness: 1, metalness: 0, normalScale: V2(1.1, 1.1) })),
    rock: new Big(bigOpts({ ...texRock, color: HQ ? 0xb8b8b2 : 0xa8a8a2, vertexColors: true, roughness: 1, metalness: 0, normalScale: V2(1.4, 1.4) })),
    slate: new T.MeshStandardMaterial({ ...texSlate, color: 0xb0b8c4, vertexColors: true, roughness: 1, metalness: 0, normalScale: V2(1, 1) }),
    wood: new T.MeshStandardMaterial({ ...texWood, color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 }),
    iron: new T.MeshStandardMaterial({ color: 0x2b2c2e, vertexColors: true, roughness: 0.55, metalness: 1 }),
    lead: new T.MeshStandardMaterial({ color: 0x5d646b, vertexColors: true, roughness: 0.42, metalness: 0.9, normalMap: texSlate.normalMap, normalScale: V2(0.4, 0.4) }),
    dark: new T.MeshStandardMaterial({ color: 0x040506, vertexColors: true, roughness: 1, metalness: 0 }),
    tree: new T.MeshLambertMaterial({ color: 0x15221c, vertexColors: true, side: T.DoubleSide }),
    terrain: new T.MeshLambertMaterial({ map: texRock.map, color: 0xa8aca0, vertexColors: true }),
  };
  const glassBase = new T.MeshStandardMaterial({ color: 0x0b0e12, roughness: 0.18, metalness: 0.2, emissive: 0xffffff, emissiveMap: texLead, emissiveIntensity: 0 });

  // ---------------------------------------------------------------- weathering (vertex colours, linear)
  function weatherStone(base = P) {
    return (x, y, z, nx, ny, nz) => {
      const h = y - base;
      const n = fbm3(x * 0.13, y * 0.13, z * 0.13, 3);
      const streak = fbm3(x * 0.7 + z * 0.7, y * 0.045, (x - z) * 0.05, 3);
      const moss = clamp(sstep(3.2, 0.0, h + n * 2.2) * 0.9 + (ny > 0.6 ? 0.35 : 0));
      const tone = 0.82 + 0.3 * (fbm3(x * 0.04 + 9, y * 0.04, z * 0.04, 3) + 0.5);
      const st = 0.6 + 0.4 * sstep(-0.3, 0.3, streak);
      let r = tone * st, g = tone * st, b = tone * st;
      r = mix(r, 0.34, moss * 0.7); g = mix(g, 0.42, moss * 0.7); b = mix(b, 0.30, moss * 0.7);
      return [r, g, b];
    };
  }
  const wStone = weatherStone(P);
  const wPlain = (x, y, z) => { const t = 0.85 + 0.25 * (fbm3(x * 0.08, y * 0.08, z * 0.08, 3) + 0.5); return [t, t, t]; };
  const wWhite = () => [1, 1, 1];
  const wRock = (x, y, z, nx, ny, nz) => {
    const n = fbm3(x * 0.06, y * 0.1, z * 0.06, 4);
    let t = 0.7 + 0.45 * (n + 0.5) + 0.08 * Math.sin(y * 3.1 + n * 4);
    let r = t, g = t, b = t * 0.97;
    const top = sstep(0.45, 0.8, ny); // ledge tops: moss / grass
    r = mix(r, 0.26, top * 0.85); g = mix(g, 0.34, top * 0.85); b = mix(b, 0.22, top * 0.85);
    const low = sstep(2.5, -1, y); r *= 1 - 0.3 * low; g *= 1 - 0.25 * low; b *= 1 - 0.3 * low;
    return [r, g, b];
  };

  // ---------------------------------------------------------------- geometry assembly
  const buckets = {};
  const tmpV = new T.Vector3(), tA = new T.Vector3(), tB = new T.Vector3(), tC = new T.Vector3();
  function boxUV(g, TS, ox = 0, oy = 0) {
    const p = g.attributes.position, n = p.count, uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i += 3) {
      tA.fromBufferAttribute(p, i); tB.fromBufferAttribute(p, i + 1); tC.fromBufferAttribute(p, i + 2);
      const nn = tB.clone().sub(tA).cross(tC.clone().sub(tA)); const ax = Math.abs(nn.x), ay = Math.abs(nn.y), az = Math.abs(nn.z);
      for (let k = 0; k < 3; k++) {
        const v = k === 0 ? tA : k === 1 ? tB : tC; let u, w;
        if (ay >= ax && ay >= az) { u = v.x; w = v.z; } else if (ax >= az) { u = (nn.x > 0 ? -v.z : v.z); w = v.y; } else { u = (nn.z > 0 ? v.x : -v.x); w = v.y; }
        uv[(i + k) * 2] = u / TS + ox; uv[(i + k) * 2 + 1] = w / TS + oy;
      }
    }
    g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  }
  function prep(geo, matrix, map = { type: 'box', T: 4 }, cfn = wStone) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (map.type === 'localbox') boxUV(g, map.T, map.ox || 0, map.oy || 0);
    if (map.type === 'lathe') { const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * map.rep, (p.getY(i) * (map.vk || 1)) / map.T); }
    if (map.type === 'uv') { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * map.su, uv.getY(i) * map.sv); }
    if (matrix) g.applyMatrix4(matrix);
    if (map.flat || !g.attributes.normal) g.computeVertexNormals();
    if (map.type === 'box') boxUV(g, map.T, map.ox || 0, map.oy || 0);
    if (!g.attributes.uv) g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const pos = g.attributes.position, nor = g.attributes.normal, n = pos.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const c = cfn(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i)); col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {}; g.clearGroups();
    return g;
  }
  function add(cat, geo, matrix, map, cfn) { (buckets[cat] ||= []).push(prep(geo, matrix, map, cfn)); }
  const Mx = (x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => new T.Matrix4().compose(V3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz, 'YXZ')), V3(sx, sy, sz));
  // subdivided box (for vertex-colour resolution); y = bottom
  function addBox(cat, w, h, d, x, yb, z, ry = 0, map = { type: 'box', T: 4 }, cfn = wStone) {
    const g = new T.BoxGeometry(w, h, d, Math.max(1, Math.round(w / 1.2)), Math.max(1, Math.round(h / 1.0)), Math.max(1, Math.round(d / 1.2)));
    add(cat, g, Mx(x, yb + h / 2, z, ry), map, cfn);
  }
  function densify(pts, step = 1) {
    const out = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; const L = a.distanceTo(b), n = Math.max(1, Math.ceil(L / step)); for (let k = 0; k < n; k++) out.push(V2(mix(a.x, b.x, k / n), mix(a.y, b.y, k / n))); }
    return out;
  }
  // extrude a cross-section (x = outward, y = up) along segment A->B (xz), outward side = 'out' normal
  function extrudeAlong(cat, pts, A, B, out, step = 1.2, cfn = wStone, map = { type: 'box', T: 4 }) {
    let a = A.clone(), b = B.clone(); let d = V3(b.x - a.x, 0, b.y - a.y); const L = d.length(); d.normalize();
    let n = V3(d.z, 0, -d.x); if (n.x * out.x + n.z * out.y < 0) { [a, b] = [b, a]; d.negate(); n = V3(d.z, 0, -d.x); }
    const shape = new T.Shape(densify(pts, 1.1));
    const g = new T.ExtrudeGeometry(shape, { depth: L, steps: Math.max(1, Math.round(L / step)), bevelEnabled: false });
    const m = new T.Matrix4().makeBasis(n, V3(0, 1, 0), d).setPosition(a.x, 0, a.y);
    add(cat, g, m, map, cfn);
  }
  // lathe made of separate bands so corners stay crisp; profile entries are arrays of [r,y]
  function addLathe(cat, bands, x, y, z, seg, map, cfn = wStone, ry = 0) {
    for (const band of bands) {
      const pts = band.map(([r, yy]) => V2(r, yy));
      const g = new T.LatheGeometry(pts, seg);
      add(cat, g, Mx(x, y, z, ry), map, cfn);
    }
  }
  // pointed (equilateral) arch outline, ccw, bottom at y=0
  function archPts(w, h, seg = 9) {
    const hs = Math.max(0, h - w * 0.866), pts = [V2(-w / 2, 0), V2(w / 2, 0), V2(w / 2, hs)];
    for (let i = 1; i <= seg; i++) { const a = (Math.PI / 3) * i / seg; pts.push(V2(-w / 2 + w * Math.cos(a), hs + w * Math.sin(a))); }
    for (let i = 1; i < seg; i++) { const a = Math.PI * 2 / 3 + (Math.PI / 3) * i / seg; pts.push(V2(w / 2 + w * Math.cos(a), hs + w * Math.sin(a))); }
    pts.push(V2(-w / 2, hs)); return pts;
  }
  const archTop = (w, h, x) => { const hs = Math.max(0, h - w * 0.866), ax = Math.abs(x); return hs + Math.sqrt(Math.max(0, w * w - (ax + w / 2) ** 2)); };
  const shiftPts = (pts, dx, dy) => pts.map(p => V2(p.x + dx, p.y + dy));

  // instancing helpers
  const instGroups = {};
  function inst(name, matrix) { (instGroups[name] ||= []).push(matrix); }
  const ringPlace = (name, cx, cz, R, y, count, phase = 0, sy = 1) => { for (let i = 0; i < count; i++) { const a = phase + i / count * Math.PI * 2; inst(name, Mx(cx + R * Math.sin(a), y, cz + R * Math.cos(a), a, 1, sy, 1)); } };
  function linePlace(name, x0, z0, x1, z1, y, spacing, sy = 1) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.floor(L / spacing)), a = Math.atan2(-(z1 - z0), x1 - x0);
    const pad = (L - (n - 1) * spacing) / 2;
    for (let i = 0; i < n; i++) { const t = (pad + i * spacing) / L; inst(name, Mx(mix(x0, x1, t), y, mix(z0, z1, t), a, 1, sy, 1)); }
  }

  const root = new T.Group(); root.name = 'castle';
  const windows = [];

  // =============================================================== CLIFF
  const CZ = 2, SA = 29, SB = 27, SN = 6;
  function rimR(th) {
    const c = Math.cos(th), s = Math.sin(th);
    const r = 1 / Math.pow(Math.pow(Math.abs(c) / SA, SN) + Math.pow(Math.abs(s) / SB, SN), 1 / SN);
    return r + 1.1 + 1.3 * perlin(c * 2.1 + 5, s * 2.1, 0.5) + 0.45 * perlin(c * 7, s * 7, 3.3);
  }
  const ledges = [{ h: 2.3, k: 0 }, { h: 4.9, k: 1 }, { h: 7.1, k: 2 }];
  function cliffR(th, y) {
    const c = Math.cos(th), s = Math.sin(th);
    let r = rimR(th) + 0.3 * (P - y) + 6.5 * Math.pow(sstep(1.8, -2.2, y), 1.4);
    for (const L of ledges) {
      const hk = L.h + 0.9 * perlin(c * 2.6, s * 2.6, L.k * 7.7);
      const amt = clamp(0.4 + 1.6 * perlin(c * 3.3 + L.k, s * 3.3, 11 + L.k)) * 1.9;
      r += amt * sstep(hk + 0.25, hk - 0.25, y);
    }
    const x = r * c, z = CZ + r * s;
    r += 1.2 * fbm3(x * 0.085, y * 0.2, z * 0.085, 4) + 0.38 * fbm3(x * 0.38, y * 0.75, z * 0.38, 2) + 0.12 * Math.sin(y * 6.3 + 3 * perlin(x * 0.2, y * 0.3, z * 0.2));
    return r;
  }
  {
    const N = 260, Mr = 58, y0 = -2.5, TSr = 7;
    const nRep = Math.round(2 * Math.PI * 34 / TSr);
    const pos = [], uv = [], idx = [];
    const rimPts = [];
    for (let j = 0; j <= Mr; j++) {
      const y = j === Mr ? P : y0 + (P - y0) * Math.pow(j / Mr, 0.92);
      for (let i = 0; i <= N; i++) {
        const th = (i % N) / N * Math.PI * 2; let r = cliffR(th, y);
        if (j === Mr) { r = rimR(th) + 0.25 * perlin(Math.cos(th) * 9, Math.sin(th) * 9, 1); rimPts.push([r * Math.cos(th), CZ + r * Math.sin(th)]); }
        if (j === Mr - 1) r = Math.max(r, rimR(th) + 0.15);
        pos.push(r * Math.cos(th), y, CZ + r * Math.sin(th)); uv.push(i / N * nRep, y / TSr);
      }
    }
    const W = N + 1;
    for (let j = 0; j < Mr; j++) for (let i = 0; i < N; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; idx.push(a, c, d, a, d, b); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    fixWinding(g, (p) => V3(p.x, 0, p.z - CZ));
    g.computeVertexNormals();
    add('rock', g, null, { type: 'keep' }, wRock);
    // plateau top
    const rings = [1, 0.86, 0.68, 0.48, 0.28, 0.1]; const tp = [], tuv = [], ti = [];
    for (let k = 0; k < rings.length; k++) for (let i = 0; i < N; i++) { const [rx, rz] = rimPts[i]; const x = rx * rings[k], z = CZ + (rz - CZ) * rings[k]; tp.push(x, P, z); tuv.push(x / TSr, z / TSr); }
    tp.push(0, P, CZ); tuv.push(0, CZ / TSr); const cI = rings.length * N;
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < N; i++) { const a = k * N + i, b = k * N + (i + 1) % N, c = a + N, d = b + N; ti.push(a, c, d, a, d, b); }
    for (let i = 0; i < N; i++) ti.push((rings.length - 1) * N + i, cI, (rings.length - 1) * N + (i + 1) % N);
    const gt = new T.BufferGeometry(); gt.setAttribute('position', new T.Float32BufferAttribute(tp, 3)); gt.setAttribute('uv', new T.Float32BufferAttribute(tuv, 2)); gt.setIndex(ti);
    fixWinding(gt, () => V3(0, 1, 0)); gt.computeVertexNormals();
    add('rock', gt, null, { type: 'keep' }, (x, y, z) => { const n = fbm3(x * 0.1, 0, z * 0.1, 3); const t = 0.55 + 0.3 * (n + 0.5); return [t * 0.85, t * 0.9, t * 0.75]; });
  }
  function fixWinding(g, refFn) {
    const p = g.attributes.position, ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      tA.fromBufferAttribute(p, ix[i]); tB.fromBufferAttribute(p, ix[i + 1]); tC.fromBufferAttribute(p, ix[i + 2]);
      const n = tB.clone().sub(tA).cross(tC.clone().sub(tA)); if (n.dot(refFn(tA)) < 0) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
    }
  }

  // terrain apron + distant hills
  function apronY(x, z, th, r, rb) {
    let y = 0.12 + 1.6 * Math.max(0, fbm3(x * 0.03, 0, z * 0.03, 4) + 0.15) * sstep(rb, rb + 15, r) + 0.5 * sstep(rb + 6, rb, r);
    return y + 30 * sstep(90, 220, r) * (0.55 + fbm3(Math.cos(th) * 1.8, 2, Math.sin(th) * 1.8, 4) * 1.4);
  }
  {
    const N = 160, R = 40, pos = [], uv = [], idx = [];
    for (let j = 0; j <= R; j++) for (let i = 0; i <= N; i++) {
      const th = (i % N) / N * Math.PI * 2, rb = cliffR(th, -1.2) - 1.5; const f = j / R; const r = rb + (230 - rb) * Math.pow(f, 1.9);
      const x = r * Math.cos(th), z = CZ + r * Math.sin(th);
      const y = apronY(x, z, th, r, rb);
      pos.push(x, y, z); uv.push(x / 8, z / 8);
    }
    const W = N + 1; for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; idx.push(a, c, d, a, d, b); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    fixWinding(g, () => V3(0, 1, 0)); g.computeVertexNormals();
    add('terrain', g, null, { type: 'keep' }, (x, y, z, nx, ny) => { const n = fbm3(x * 0.05, 1, z * 0.05, 4); const t = 0.38 + 0.25 * (n + 0.5); return [t * 0.75, t * 0.9, t * 0.7]; });
  }

  // =============================================================== CURTAIN WALL
  const WX = 19, WZf = 13, WZb = -15;
  const wallSec = [V2(-1.3, -2.5), V2(2.4, -2.5), V2(1.3, 2.6), V2(1.3, 8.1), V2(1.5, 8.1), V2(1.5, 8.35), V2(1.3, 8.35), V2(1.3, 10.0), V2(0.7, 10.0), V2(0.7, 9.0), V2(-0.9, 9.0), V2(-0.9, 9.55), V2(-1.3, 9.55)]
    .map(p => V2(p.x, p.y + P));
  const wallSegs = [
    [[-WX + 3.0, WZf], [-3.6, WZf], [0, 1]], [[3.6, WZf], [WX - 3.0, WZf], [0, 1]],
    [[-WX, WZf - 3.0], [-WX, 2.2], [-1, 0]], [[-WX, -4.2], [-WX, WZb + 3.4], [-1, 0]],
    [[WX, WZf - 3.0], [WX, 2.2], [1, 0]], [[WX, -4.2], [WX, WZb + 3.4], [1, 0]],
    [[-WX + 3.4, WZb], [WX - 3.4, WZb], [0, -1]],
  ];
  for (const [a, b, o] of wallSegs) {
    extrudeAlong('stone', wallSec, V2(...a), V2(...b), V2(...o));
    // merlons on the outer parapet (centre 1.0 m out from wall axis)
    const ox = o[0] * 1.0, oz = o[1] * 1.0;
    linePlace('merlon', a[0] + ox, a[1] + oz, b[0] + ox, b[1] + oz, P + 10.0, 1.9);
    // arrow slits through the wall face
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(L / 4.2);
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; const x = mix(a[0], b[0], t) + o[0] * 1.32, z = mix(a[1], b[1], t) + o[1] * 1.32; inst('slit', Mx(x, P + 5.2, z, Math.atan2(o[0], o[1]))); }
  }

  // drum tower helper
  function drumTower(cx, cz, r, hTop, { cap = 'crenel', roofH = 8, slits = 3, phase = 0 } = {}) {
    const H = hTop - P, rep = Math.max(1, Math.round(2 * Math.PI * r / 4));
    const body = [[r + 1.3, -2.5], [r + 1.05, 0], [r + 0.15, 3.2], [r, 3.6]];
    for (let y = 4.6; y < H; y += 1.1) body.push([r, y]); body.push([r, H]);
    addLathe('stone', [body.map(([a, b]) => [a, b + P])], cx, 0, cz, 44, { type: 'lathe', rep, T: 4 });
    // string course
    addLathe('stone', [[[r, P + 6.0], [r + 0.16, P + 6.05], [r + 0.16, P + 6.3], [r, P + 6.35]]], cx, 0, cz, 44, { type: 'lathe', rep, T: 4 });
    if (cap === 'crenel') {
      const R2 = r + 0.45, yb = hTop;
      addLathe('stone', [
        [[r - 0.05, yb - 0.02], [R2, yb]],                   // underside of overhang (normal down)
        [[R2, yb], [R2, yb + 1.15]],                          // parapet outer face
        [[R2, yb + 1.15], [R2 - 0.6, yb + 1.15]],             // parapet top
      ], cx, 0, cz, 44, { type: 'lathe', rep, T: 4 });
      // inner parapet face (normal inward) built from reversed profile
      addLathe('stone', [[[R2 - 0.6, yb + 1.15], [R2 - 0.6, yb + 0.25]]], cx, 0, cz, 44, { type: 'lathe', rep, T: 4 });
      // roof deck
      addLathe('stone', [[[R2 - 0.6, yb + 0.25], [0.01, yb + 0.25]]], cx, 0, cz, 30, { type: 'lathe', rep, T: 4 });
      ringPlace('corbel', cx, cz, r + 0.02, yb - 1.0, Math.round(2 * Math.PI * r / 0.85), phase);
      ringPlace('merlon', cx, cz, R2 - 0.3, yb + 1.15, Math.round(2 * Math.PI * (R2 - 0.3) / 1.9), phase + 0.1);
    } else {
      // corbel table + conical slate roof
      const R2 = r + 0.25, yb = hTop;
      addLathe('stone', [[[r - 0.02, yb - 0.02], [R2, yb]], [[R2, yb], [R2, yb + 0.6]]], cx, 0, cz, 44, { type: 'lathe', rep, T: 4 });
      ringPlace('corbel', cx, cz, r + 0.02, yb - 1.0, Math.round(2 * Math.PI * r / 0.85), phase);
      addCone(cx, yb + 0.6, cz, R2 + 0.55, roofH);
    }
    for (let k = 0; k < slits; k++) for (let lv = 0; lv < 2; lv++) {
      const a = phase + (k + lv * 0.5) / slits * Math.PI * 2 + 0.4; inst('slit', Mx(cx + (r + 0.02) * Math.sin(a), P + 4.5 + lv * 4.5, cz + (r + 0.02) * Math.cos(a), a));
    }
  }
  function addCone(cx, yb, cz, R, H, { finial = true, mat = 'slate' } = {}) {
    const pts = []; const n = 14;
    for (let i = 0; i <= n; i++) { const s = i / n; pts.push([Math.max(0.02, R * Math.pow(1 - s, 1.12) * (1 - 0.06 * Math.sin(s * Math.PI))), H * s]); }
    const rep = Math.max(2, Math.round(2 * Math.PI * R / 2));
    addLathe(mat, [[[R * 0.55, 0], [R, 0]]], cx, yb, cz, 40, { type: 'lathe', rep, T: 2 }, wPlain);
    addLathe(mat, [pts], cx, yb, cz, 40, { type: 'lathe', rep, T: 2, vk: 1.1 }, (x, y, z) => { const t = 0.8 + 0.35 * (fbm3(x * 0.2, y * 0.2, z * 0.2, 3) + 0.5); return [t, t, t]; });
    if (finial) {
      add('iron', new T.CylinderGeometry(0.05, 0.08, 2.4, 6), Mx(cx, yb + H + 0.9, cz), { type: 'box', T: 1 }, wWhite);
      add('iron', new T.SphereGeometry(0.2, 10, 8), Mx(cx, yb + H + 0.25, cz), { type: 'box', T: 1 }, wWhite);
      add('iron', new T.ConeGeometry(0.12, 0.5, 6), Mx(cx, yb + H + 2.3, cz), { type: 'box', T: 1 }, wWhite);
    }
  }

  drumTower(-WX, WZf, 3.7, P + 15.5, { cap: 'crenel', phase: 0.2 });
  drumTower(WX, WZf, 3.5, P + 14.5, { cap: 'crenel', phase: 0.7 });
  drumTower(-WX, WZb, 3.9, P + 17, { cap: 'cone', roofH: 9.5, phase: 0.3 });
  drumTower(WX, WZb, 3.6, P + 16, { cap: 'cone', roofH: 8.5, phase: 0.9 });

  // square mid towers on the side walls
  function squareTower(cx, cz, w, d, hTop, { roof = 'crenel', roofH = 6 } = {}) {
    addBox('stone', w + 1.6, 3.2, d + 1.6, cx, P - 2.5, cz);
    addBox('stone', w, hTop - P + 2.5, d, cx, P - 2.5, cz);
    addBox('stone', w + 0.3, 0.3, d + 0.3, cx, P + 6.0, cz);
    if (roof === 'crenel') {
      addBox('stone', w + 0.7, 1.15, d + 0.7, cx, hTop, cz);
      addBox('stone', w - 0.5, 0.05, d - 0.5, cx, hTop + 1.12, cz, 0, { type: 'box', T: 4 }, (x, y, z) => [0.3, 0.3, 0.3]);
      const hx = (w + 0.7) / 2 - 0.3, hz = (d + 0.7) / 2 - 0.3;
      linePlace('merlon', cx - hx, cz + hz, cx + hx, cz + hz, hTop + 1.15, 1.9); linePlace('merlon', cx - hx, cz - hz, cx + hx, cz - hz, hTop + 1.15, 1.9);
      linePlace('merlon', cx - hx, cz - hz, cx - hx, cz + hz, hTop + 1.15, 1.9); linePlace('merlon', cx + hx, cz - hz, cx + hx, cz + hz, hTop + 1.15, 1.9);
      linePlace('corbel', cx - w / 2 + 0.3, cz + d / 2 + 0.02, cx + w / 2 - 0.3, cz + d / 2 + 0.02, hTop - 1.0, 0.85);
      linePlace('corbel', cx + w / 2 - 0.3, cz - d / 2 - 0.02, cx - w / 2 + 0.3, cz - d / 2 - 0.02, hTop - 1.0, 0.85);
      linePlace('corbel', cx + w / 2 + 0.02, cz + d / 2 - 0.3, cx + w / 2 + 0.02, cz - d / 2 + 0.3, hTop - 1.0, 0.85);
      linePlace('corbel', cx - w / 2 - 0.02, cz - d / 2 + 0.3, cx - w / 2 - 0.02, cz + d / 2 - 0.3, hTop - 1.0, 0.85);
    } else {
      addBox('stone', w + 0.4, 0.5, d + 0.4, cx, hTop, cz);
      const g = new T.ConeGeometry((Math.max(w, d) + 1.2) * 0.7071, roofH, 4, 6); g.rotateY(Math.PI / 4); g.translate(0, roofH / 2, 0);
      add('slate', g, Mx(cx, hTop + 0.5, cz, 0, w / Math.max(w, d), 1, d / Math.max(w, d)), { type: 'localbox', T: 2, flat: true }, wPlain);
      add('iron', new T.CylinderGeometry(0.05, 0.07, 2, 6), Mx(cx, hTop + 0.5 + roofH + 0.8, cz), { type: 'box', T: 1 }, wWhite);
    }
  }
  squareTower(-WX, -1, 6, 6.2, P + 12.5);
  squareTower(WX, -1, 6, 6.2, P + 12);

  // =============================================================== GATEHOUSE
  const GW = 8, GZ0 = 11, GZ1 = 17, GH = 12.2, AW = 3.4, AH = 5.6;
  {
    const sh = new T.Shape(densify([V2(-GW / 2, -2.5), V2(GW / 2, -2.5), V2(GW / 2, GH), V2(-GW / 2, GH)], 1.2));
    sh.holes.push(new T.Path(archPts(AW, AH, 10)));
    const g = new T.ExtrudeGeometry(sh, { depth: GZ1 - GZ0, steps: 5, bevelEnabled: false, curveSegments: 10 });
    add('stone', g, Mx(0, P, GZ0), { type: 'box', T: 4 });
    // arch voussoirs (front + back)
    for (const zf of [GZ1, GZ0]) {
      const vs = new T.Shape(archPts(AW + 0.9, AH + 0.55, 10).map(p => V2(p.x, p.y - 0.1))); vs.holes.push(new T.Path(archPts(AW, AH, 10)));
      const vg = new T.ExtrudeGeometry(vs, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1, curveSegments: 10 });
      add('stone', vg, Mx(0, P, zf === GZ1 ? GZ1 - 0.1 : GZ0 - 0.2), { type: 'box', T: 3, ox: 0.37 }, wPlain);
    }
    // projecting machicolation gallery over the gate
    addBox('stone', GW + 0.4, 1.3, 0.9, 0, P + GH - 1.3, GZ1 + 0.3);
    linePlace('corbel', -GW / 2 + 0.2, GZ1 + 0.02, GW / 2 - 0.2, GZ1 + 0.02, P + GH - 2.3, 0.8);
    // parapet ring on top
    addBox('stone', GW + 0.4, 1.1, 0.6, 0, P + GH, GZ1 + 0.45); addBox('stone', GW, 1.1, 0.6, 0, P + GH, GZ0 + 0.3);
    linePlace('merlon', -GW / 2, GZ1 + 0.45, GW / 2, GZ1 + 0.45, P + GH + 1.1, 1.7);
    linePlace('merlon', -GW / 2, GZ0 + 0.3, GW / 2, GZ0 + 0.3, P + GH + 1.1, 1.9);
    addBox('stone', GW - 0.6, 0.05, GZ1 - GZ0 - 0.8, 0, P + GH, (GZ0 + GZ1) / 2, 0, { type: 'box', T: 4 }, () => [0.35, 0.35, 0.33]);
    // portcullis slot + heraldic panel above the arch
    addBox('stone', 1.6, 2.2, 0.25, 0, P + AH + 1.4, GZ1 + 0.02, 0, { type: 'box', T: 3 }, wPlain);
    addBox('dark', 1.2, 1.8, 0.1, 0, P + AH + 1.6, GZ1 + 0.12, 0, { type: 'box', T: 3 }, wWhite);
    // flanking D towers
    drumTower(-GW / 2 - 0.9, GZ1 - 1.2, 2.9, P + 14.2, { cap: 'crenel', slits: 2, phase: 1.1 });
    drumTower(GW / 2 + 0.9, GZ1 - 1.2, 2.9, P + 14.2, { cap: 'crenel', slits: 2, phase: 2.3 });
  }
  // gate: doors + portcullis (animatable via parts.gate.userData.open)
  const gate = new T.Group(); gate.name = 'gate'; root.add(gate);
  const gateParts = {};
  {
    const dz = 13.6; const mkHalf = (side) => {
      const pts = []; const hs = AH - AW * 0.866;
      if (side < 0) { pts.push(V2(-AW / 2, 0), V2(0, 0), V2(0, AH)); for (let i = 1; i <= 8; i++) { const a = Math.PI * 2 / 3 + (Math.PI / 3) * i / 8; pts.push(V2(AW / 2 + AW * Math.cos(a), hs + AW * Math.sin(a))); } }
      else { pts.push(V2(0, 0), V2(AW / 2, 0), V2(AW / 2, hs)); for (let i = 1; i <= 8; i++) { const a = (Math.PI / 3) * i / 8; pts.push(V2(-AW / 2 + AW * Math.cos(a), hs + AW * Math.sin(a))); } }
      const g = new T.ExtrudeGeometry(new T.Shape(pts.map(p => V2(p.x - side * AW / 2, p.y))), { depth: 0.16, bevelEnabled: false, curveSegments: 6 });
      const grp = new T.Group(); grp.position.set(side * AW / 2, P, dz);
      const parts = [prep(g, null, { type: 'localbox', T: 2 }, wWhite)];
      const iron = [];
      for (const yy of [0.9, 2.5, 4.1]) iron.push(prep(new T.BoxGeometry(AW / 2 - 0.15, 0.14, 0.05), Mx(-side * AW / 4, yy, 0.19), { type: 'box', T: 1 }, wWhite));
      for (let k = 0; k < 14; k++) iron.push(prep(new T.SphereGeometry(0.045, 6, 4), Mx(-side * (0.2 + (k % 7) * 0.22), [0.9, 2.5][k / 7 | 0], 0.23), { type: 'box', T: 1 }, wWhite));
      const m1 = new T.Mesh(mergeGeometries(parts), mats.wood), m2 = new T.Mesh(mergeGeometries(iron), mats.iron); grp.add(m1, m2); gate.add(grp); return grp;
    };
    gateParts.doorL = mkHalf(-1); gateParts.doorR = mkHalf(1);
    // portcullis grid clipped to the arch
    const bars = []; const pz = GZ1 - 0.7;
    for (let x = -AW / 2 + 0.2; x <= AW / 2 - 0.15; x += 0.3) { const top = archTop(AW, AH, x) + 1.5; bars.push(prep(new T.BoxGeometry(0.09, top + 0.2, 0.09), Mx(x, (top + 0.2) / 2 - 0.2, 0), { type: 'box', T: 1 }, wWhite)); bars.push(prep(new T.ConeGeometry(0.07, 0.3, 4), Mx(x, -0.35, 0, 0, 1, 1, 1, Math.PI), { type: 'box', T: 1 }, wWhite)); }
    for (let y = 0.35; y < AH + 1.4; y += 0.5) bars.push(prep(new T.BoxGeometry(AW - 0.1, 0.08, 0.08), Mx(0, y, 0.06), { type: 'box', T: 1 }, wWhite));
    const port = new T.Mesh(mergeGeometries(bars), mats.iron); port.position.set(0, P + 0.25, pz); port.name = 'portcullis';
    gate.add(port); gateParts.portcullis = port;
    gate.userData.open = 0;
  }

  // forecourt terrace in front of the gate (knight stands here)
  const FX = 9.5, FZ0 = GZ1, FZ1 = 24.5;
  {
    const sec = [V2(-0.4, -1.5), V2(0.8, -1.5), V2(0.4, 0.4), V2(0.4, 1.15), V2(-0.4, 1.15)].map(p => V2(p.x, p.y + P));
    extrudeAlong('stone', sec, V2(-FX, FZ1), V2(FX, FZ1), V2(0, 1));
    extrudeAlong('stone', sec, V2(-FX, FZ0 + 2.2), V2(-FX, FZ1 + 0.4), V2(-1, 0));
    extrudeAlong('stone', sec, V2(FX, FZ0 + 2.2), V2(FX, FZ1 + 0.4), V2(1, 0));
    linePlace('merlonS', -FX, FZ1, FX, FZ1, P + 1.15, 1.55);
    linePlace('merlonS', -FX, FZ0 + 2.6, -FX, FZ1, P + 1.15, 1.55);
    linePlace('merlonS', FX, FZ0 + 2.6, FX, FZ1, P + 1.15, 1.55);
    // flagstone paving
    const pv = new T.BoxGeometry(2 * FX - 0.8, 0.12, FZ1 - FZ0 + 1.6, 12, 1, 6);
    add('stone', pv, Mx(0, P + 0.0, (FZ0 + FZ1) / 2 - 0.4), { type: 'box', T: 2.6, ox: 0.21 }, (x, y, z) => { const n = fbm3(x * 0.3, 0, z * 0.3, 3); const t = 0.55 + 0.3 * (n + 0.5); return [t * 0.92, t, t * 0.88]; });
  }

  // =============================================================== INNER BUILDINGS
  function hall(x0, x1, z0, z1, wallTop, ridge, { gableAxis = 'z' } = {}) {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const half = w / 2, ph = wallTop - P + 2.5;
    const sec = densify([V2(-half, -2.5), V2(half, -2.5), V2(half, ph - 2.5), V2(0, ridge - P), V2(-half, ph - 2.5)], 1.1).map(p => V2(p.x, p.y + P));
    const g = new T.ExtrudeGeometry(new T.Shape(sec), { depth: d, steps: Math.round(d / 1.2), bevelEnabled: false });
    add('stone', g, Mx(cx, 0, z0), { type: 'box', T: 4 });
    // roof slabs
    roofSlabs(cx, cz, half, wallTop, ridge, d);
    return { cx, cz, half };
  }
  function roofSlabs(cx, cz, half, eaveY, ridgeY, len, { over = 0.55, thick = 0.32, mat = 'slate' } = {}) {
    for (const s of [1, -1]) {
      const e = V2(s * (half + over), eaveY - over * (ridgeY - eaveY) / half), rg = V2(0, ridgeY + 0.25);
      const up = V3(rg.x - e.x, rg.y - e.y, 0); const L = up.length(); up.normalize();
      const xa = V3(0, 0, s); const ya = up.clone().cross(xa);
      const m = new T.Matrix4().makeBasis(xa, ya, up);
      const c = V3((e.x + rg.x) / 2 + cx, (e.y + rg.y) / 2, cz).addScaledVector(ya, thick / 2);
      m.setPosition(c);
      const g = new T.BoxGeometry(len + 2 * over, thick, L + 0.1, Math.round(len / 2), 1, Math.round(L / 1.5));
      add(mat, g, m, { type: 'localbox', T: 2 }, (x, y, z) => { const t = 0.75 + 0.4 * (fbm3(x * 0.15, y * 0.15, z * 0.15, 3) + 0.5); return [t, t, t]; });
    }
    // ridge cap
    add('lead', new T.CylinderGeometry(0.18, 0.18, len + 2 * over, 8), Mx(cx, ridgeY + 0.28, cz, 0, 1, 1, 1, Math.PI / 2), { type: 'box', T: 2 }, wWhite);
  }
  hall(-WX + 1.4, -WX + 7.6, -13.6, 8.0, P + 10.5, P + 14.2);
  hall(WX - 7.4, WX - 1.4, -13.6, 2.5, P + 10, P + 13.6);
  squareTower(WX - 4.2, 5.2, 4.4, 4.4, P + 16.5, { roof: 'pyramid', roofH: 7.5 });
  // chimneys
  for (const [x, z] of [[-14.5, -6], [-14.5, 3.5], [14.8, -9]]) { addBox('stone', 0.9, 4.6, 0.9, x, P + 11, z); addBox('stone', 1.1, 0.25, 1.1, x, P + 15.6, z); }

  // =============================================================== KEEP / CATHEDRAL
  const KX = 8, KZ0 = -11, KZ1 = 3, KW = P + 20, KR = P + 28;   // walls to y=29, ridge at y=37
  {
    const sec = densify([V2(-KX, -2.5), V2(KX, -2.5), V2(KX, KW - P), V2(0, KR - P), V2(-KX, KW - P)], 1.0).map(p => V2(p.x, p.y + P));
    const g = new T.ExtrudeGeometry(new T.Shape(sec), { depth: KZ1 - KZ0, steps: Math.round((KZ1 - KZ0) / 1.0), bevelEnabled: false });
    add('stone', g, Mx(0, 0, KZ0), { type: 'box', T: 4 });
    // plinth + string courses
    for (const [y, o, hh] of [[P - 0.5, 0.35, 1.4], [P + 8.0, 0.18, 0.28], [P + 19.6, 0.3, 0.45]]) {
      addBox('stone', 2 * KX + 2 * o, hh, KZ1 - KZ0 + 2 * o, 0, y, (KZ0 + KZ1) / 2, 0, { type: 'box', T: 3 }, wPlain);
    }
    roofSlabs(0, (KZ0 + KZ1) / 2 - 0.2, KX, KW, KR, KZ1 - KZ0 - 0.6, { over: 0.6 });
    // iron cresting along ridge
    linePlace('fleuron', 0, KZ0 + 0.5, 0, KZ1 - 0.8, KR + 0.45, 0.9);
    // gable copings with crockets (front and back)
    for (const zf of [KZ1 + 0.2, KZ0 - 0.2]) for (const s of [1, -1]) {
      const a = V2(s * (KX + 0.4), KW - 0.2), b = V2(0, KR + 0.5); const L = a.distanceTo(b), ang = Math.atan2(b.y - a.y, b.x - a.x);
      add('stone', new T.BoxGeometry(L, 0.7, 1.2), Mx((a.x + b.x) / 2, (a.y + b.y) / 2, zf, 0, 1, 1, 1, 0, ang), { type: 'box', T: 3 }, wPlain);
      for (let k = 1; k < 9; k++) { const t = k / 9; inst('crocket', Mx(mix(a.x, b.x, t), mix(a.y, b.y, t) + 0.35, zf, 0, 1.4, 1.4, 1.4)); }
    }
    inst('pinnacle', Mx(0, KR + 0.6, KZ1 + 0.2, Math.PI / 4, 1.3, 1.5, 1.3));
    inst('pinnacle', Mx(0, KR + 0.5, KZ0 - 0.2, Math.PI / 4, 0.9, 0.95, 0.9));
    // buttresses with pinnacles, both sides
    const bz = [-1.6, -5.0, -8.4, KZ0 + 0.55];
    const bsec = [V2(0, -2.5), V2(2.3, -2.5), V2(2.3, 8.0), V2(1.55, 8.9), V2(1.55, 15.0), V2(0.95, 15.7), V2(0.95, 21.0), V2(-0.1, 21.0)].map(p => V2(p.x, p.y + P));
    for (const s of [1, -1]) for (const z of bz) {
      const g2 = new T.ExtrudeGeometry(new T.Shape(densify(bsec, 1.1)), { depth: 1.15, steps: 1, bevelEnabled: false });
      const m = new T.Matrix4().makeBasis(V3(s, 0, 0), V3(0, 1, 0), V3(0, 0, s)).setPosition(s * KX, 0, z - s * 0.575);
      add('stone', g2, m, { type: 'box', T: 4 });
      inst('pinnacle', Mx(s * (KX + 0.45), P + 21.0, z, 0, 1.25, 1.5 + 0.25 * Math.sin(z * 3), 1.25));
    }
    // corner pinnacles on the back
    // windows on the nave sides: lower lancets + clerestory
    const bays = [-3.3, -6.7, -9.7];
    for (const s of [1, -1]) for (const z of bays) {
      addWindow(s * KX, P + 2.2, z, s * Math.PI / 2, 1.3, 5.0, { lit: 0 });
      addWindow(s * KX, P + 10.8, z, s * Math.PI / 2, 1.7, 7.0, { lit: 0, mullion: true });
    }
    // façade: portal, gallery of niches, rose window
    portal(0, P, KZ1, 3.4, 6.6);
    for (let k = -4; k <= 4; k++) {
      const x = k * 1.15; const pts = archPts(0.7, 1.9, 6);
      add('dark', new T.ShapeGeometry(new T.Shape(pts), 6), Mx(x, P + 9.0, KZ1 + 0.03), { type: 'box', T: 2 }, wWhite);
      const fr = new T.Shape(archPts(0.98, 2.1, 6).map(p => V2(p.x, p.y - 0.1))); fr.holes.push(new T.Path(pts));
      add('stone', new T.ExtrudeGeometry(fr, { depth: 0.25, bevelEnabled: false, curveSegments: 6 }), Mx(x, P + 9.0, KZ1 - 0.05), { type: 'box', T: 2 }, wPlain);
    }
    addBox('stone', 10.6, 0.35, 0.7, 0, P + 8.6, KZ1 + 0.2, 0, { type: 'box', T: 3 }, wPlain);
    addBox('stone', 10.6, 0.3, 0.6, 0, P + 11.2, KZ1 + 0.15, 0, { type: 'box', T: 3 }, wPlain);
    rose(0, P + 15.6, KZ1, 2.7);
    // small lancet triplet in the gable above the rose
    for (const [x, h] of [[-1.1, 2.4], [0, 3.0], [1.1, 2.4]]) addWindow(x, P + 19.6, KZ1, 0, 0.6, h, { lit: 0, frame: 0.18 });
    // back gable windows
    addWindow(0, P + 12, KZ0, Math.PI, 2.4, 8.5, { lit: 0, mullion: true });
  }
  // façade towers
  function facadeTower(cx, cz, spireTop, sideDir) {
    const stages = [[P - 2.5, P + 8, 5.6], [P + 8, P + 16, 5.2], [P + 16, P + 24.2, 4.9]];
    for (const [y0, y1, w] of stages) { addBox('stone', w, y1 - y0, w, cx, y0, cz); addBox('stone', w + 0.36, 0.32, w + 0.36, cx, y1 - 0.16, cz, 0, { type: 'box', T: 3 }, wPlain); }
    // clasping corner buttresses
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const g = new T.ExtrudeGeometry(new T.Shape(densify([V2(-0.55, -2.5), V2(0.55, -2.5), V2(0.55, 14), V2(0.3, 14.6), V2(0.3, 23.6), V2(-0.55, 23.6)], 1.1).map(p => V2(p.x, p.y + P))), { depth: 0.9, bevelEnabled: false });
      add('stone', g, Mx(cx + sx * 2.75, 0, cz + sz * 2.75 - 0.45), { type: 'box', T: 4 });
      inst('pinnacle', Mx(cx + sx * 2.55, P + 24.2, cz + sz * 2.55, 0, 0.95, 1.05 + 0.1 * sx * sz, 0.95));
    }
    // windows: stage 2 lancet (front + outer side), belfry pairs on all faces
    const faces = [[0, 1], [1, 0], [-1, 0], [0, -1]];
    for (const [fx, fz] of faces) {
      const ry = Math.atan2(fx, fz); const w = 5.2 / 2, bw = 4.9 / 2;
      if (fx === -sideDir) continue;
      if (fz === 1 || fx === sideDir) addWindow(cx + fx * w, P + 10, cz + fz * w, ry, 1.1, 4.4, { lit: 0 });
      for (const o of [-0.8, 0.8]) { const ox = Math.cos(ry) * o, oz = -Math.sin(ry) * o; belfry(cx + fx * bw + ox, P + 17.3, cz + fz * bw + oz, ry, 0.95, 5.0); }
    }
    // parapet band + octagonal crocketed spire
    addBox('stone', 5.3, 0.9, 5.3, cx, P + 24.2, cz, 0, { type: 'box', T: 3 }, wPlain);
    spire(cx, P + 25.1, cz, 2.15, spireTop - (P + 25.1));
  }
  function spire(cx, yb, cz, R, H, { mat = 'stone', crockets = true, bands = 3 } = {}) {
    const g = new T.ConeGeometry(R, H, 8, Math.max(2, Math.round(H / 1.2)), true); g.rotateY(Math.PI / 8); g.translate(0, H / 2, 0);
    add(mat, g, Mx(cx, yb, cz), { type: 'localbox', T: 3, flat: true }, (x, y, z) => { const t = 0.7 + 0.3 * (fbm3(x * 0.3, y * 0.3, z * 0.3, 3) + 0.5) - 0.12 * clamp((y - yb) / H); return [t, t, t]; });
    // bands
    for (let k = 1; k <= bands; k++) { const t = k / (bands + 1) * 0.8, rr = R * (1 - t) + 0.12; const bg = new T.CylinderGeometry(rr - 0.03, rr, 0.22, 8); bg.rotateY(Math.PI / 8); add(mat, bg, Mx(cx, yb + H * t, cz), { type: 'localbox', T: 3, flat: true }, wPlain); }
    if (crockets) for (let e = 0; e < 8; e++) { const a = e / 8 * Math.PI * 2 + Math.PI / 8 + Math.PI / 8; const n = Math.round(H / 1.05);
      // edges of the octagon lie at angles (i+0.5)*45deg after rotateY(pi/8) -> vertex angles
      for (let k = 1; k < n; k++) { const t = k / n * 0.92, rr = R * (1 - t) + 0.05; const va = e / 8 * Math.PI * 2 + Math.PI / 8;
        inst('crocket', Mx(cx + rr * Math.sin(va), yb + H * t, cz + rr * Math.cos(va), va, 1, 1, 1)); } }
    // base gablets (lucarnes) on cardinal faces
    for (let e = 0; e < 4; e++) { const a = e * Math.PI / 2; inst('gablet', Mx(cx + (R * 0.86) * Math.sin(a), yb, cz + (R * 0.86) * Math.cos(a), a, R * 0.45, 1.0, 1)); }
    // finial: ball + cross
    add('iron', new T.SphereGeometry(0.22, 10, 8), Mx(cx, yb + H + 0.05, cz), { type: 'box', T: 1 }, wWhite);
    add('iron', new T.BoxGeometry(0.09, 1.7, 0.09), Mx(cx, yb + H + 0.9, cz), { type: 'box', T: 1 }, wWhite);
    add('iron', new T.BoxGeometry(0.75, 0.09, 0.09), Mx(cx, yb + H + 1.25, cz), { type: 'box', T: 1 }, wWhite);
  }
  facadeTower(-KX - 0.7, KZ1 - 0.2, 44.2, -1);
  facadeTower(KX + 0.7, KZ1 - 0.2, 41.8, 1);
  // crossing flèche (lead-clad) — tallest point
  {
    const cx = 0, cz = -4.6, yb = KR - 1.2;
    const lan = new T.CylinderGeometry(1.15, 1.3, 3.8, 8, 3); lan.rotateY(Math.PI / 8); lan.translate(0, 1.9, 0);
    add('lead', lan, Mx(cx, yb, cz), { type: 'localbox', T: 2, flat: true }, wPlain);
    for (let e = 0; e < 8; e++) { const a = e / 8 * Math.PI * 2; const pts = archPts(0.42, 1.6, 5); add('dark', new T.ShapeGeometry(new T.Shape(pts), 5), Mx(cx + 1.17 * Math.sin(a), yb + 1.4, cz + 1.17 * Math.cos(a), a), { type: 'box', T: 1 }, wWhite); }
    for (let e = 0; e < 8; e++) { const a = e / 8 * Math.PI * 2; inst('pinnacleS', Mx(cx + 1.3 * Math.sin(a), yb + 3.8, cz + 1.3 * Math.cos(a), a, 0.45, 0.5, 0.45)); }
    spire(cx, yb + 3.8, cz, 1.05, 46.2 - (yb + 3.8), { mat: 'lead', crockets: true, bands: 2 });
  }
  // small bell-turret on the ridge, toward the back
  { const cx = 0, cz = -9.4, yb = KR - 0.6;
    const lan = new T.CylinderGeometry(0.7, 0.8, 2.6, 8, 2); lan.rotateY(Math.PI / 8); lan.translate(0, 1.3, 0); add('lead', lan, Mx(cx, yb, cz), { type: 'localbox', T: 2, flat: true }, wPlain);
    for (let e = 0; e < 8; e++) { const a = e / 8 * Math.PI * 2; add('dark', new T.ShapeGeometry(new T.Shape(archPts(0.3, 1.2, 5)), 5), Mx(cx + 0.72 * Math.sin(a), yb + 0.9, cz + 0.72 * Math.cos(a), a), { type: 'box', T: 1 }, wWhite); }
    spire(cx, yb + 2.6, cz, 0.72, 41.5 - (yb + 2.6), { mat: 'lead', crockets: false, bands: 1 }); }
  // rear turrets
  for (const s of [-1, 1]) { const cx = s * (KX - 0.2), cz = KZ0 - 0.2, r = 1.8, top = P + 24.5;
    const body = [[r + 0.2, -2.5]]; for (let y = 0; y < top - P; y += 1.1) body.push([r, y]); body.push([r, top - P]);
    addLathe('stone', [body.map(([a, b]) => [a, b + P])], cx, 0, cz, 28, { type: 'lathe', rep: 3, T: 4 });
    addLathe('stone', [[[r, top], [r + 0.25, top]], [[r + 0.25, top], [r + 0.25, top + 0.4]]], cx, 0, cz, 28, { type: 'lathe', rep: 3, T: 4 });
    addCone(cx, top + 0.4, cz, r + 0.55, s < 0 ? 8.2 : 7.0);
    for (let k = 0; k < 3; k++) inst('slit', Mx(cx + (r + 0.02) * Math.sin(Math.PI + k), P + 14 + k * 3, cz + (r + 0.02) * Math.cos(Math.PI + k), Math.PI + k));
  }

  // ---------------------------------------------------------------- windows
  function addWindow(x, y, z, ry, w, h, { lit = 0, mullion = false, frame = 0.24 } = {}) {
    const m = Mx(x, y, z, ry);
    const fr = new T.Shape(archPts(w + 2 * frame, h + frame, 9).map(p => V2(p.x, p.y - frame * 0.5))); fr.holes.push(new T.Path(archPts(w, h, 9)));
    const fg = new T.ExtrudeGeometry(fr, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1, curveSegments: 9 });
    fg.translate(0, 0, -0.12); add('stone', fg, m, { type: 'box', T: 2.5, ox: 0.3 }, wPlain);
    const sill = new T.BoxGeometry(w + 2 * frame + 0.2, 0.16, 0.5); sill.translate(0, -frame * 0.5 - 0.08, 0.12); add('stone', sill, m, { type: 'box', T: 2.5 }, wPlain);
    // hood mould
    if (mullion) {
      const hs = Math.max(0, h - w * 0.866);
      const mg = new T.BoxGeometry(0.13, hs + 0.15, 0.14); mg.translate(0, hs / 2, 0.08); add('stone', mg, m, { type: 'box', T: 2 }, wPlain);
      for (const sx of [-1, 1]) { const sp = new T.Shape(archPts(w / 2 + 0.06, w / 2 * 0.866 + 0.06, 6)); sp.holes.push(new T.Path(archPts(w / 2 - 0.1, w / 2 * 0.866 - 0.07, 6)));
        const sg = new T.ExtrudeGeometry(sp, { depth: 0.12, bevelEnabled: false, curveSegments: 6 }); sg.translate(sx * w / 4, hs, 0.02); add('stone', sg, m, { type: 'box', T: 2 }, wPlain); }
      const tg = new T.TorusGeometry(w * 0.2, 0.06, 6, 16); tg.translate(0, hs + w * 0.55, 0.08); add('stone', tg, m, { type: 'box', T: 2 }, wPlain);
    }
    const gg = new T.ShapeGeometry(new T.Shape(archPts(w, h, 9)), 9); gg.translate(0, 0, 0.025);
    const uv = gg.attributes.uv, pp = gg.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, pp.getX(i) / 0.62, pp.getY(i) / 0.62);
    const mesh = new T.Mesh(gg, glassBase.clone()); mesh.applyMatrix4(m); mesh.name = 'window' + windows.length;
    mesh.userData.lit = lit; mesh.userData.phase = windows.length * 1.7; root.add(mesh); windows.push(mesh);
    return mesh;
  }
  function belfry(x, y, z, ry, w, h) {
    const m = Mx(x, y, z, ry); const pts = archPts(w, h, 7);
    add('dark', new T.ShapeGeometry(new T.Shape(pts), 7), m.clone().multiply(Mx(0, 0, 0.02)), { type: 'box', T: 1 }, wWhite);
    for (let k = 0; k < 6; k++) { const lg = new T.BoxGeometry(w - 0.05, 0.06, 0.32); lg.rotateX(0.6); lg.translate(0, 0.6 + k * 0.62, 0.02); add('wood', lg, m, { type: 'box', T: 1 }, () => [0.4, 0.4, 0.4]); }
    const fr = new T.Shape(archPts(w + 0.36, h + 0.2, 7).map(p => V2(p.x, p.y - 0.1))); fr.holes.push(new T.Path(pts));
    const fg = new T.ExtrudeGeometry(fr, { depth: 0.28, bevelEnabled: false, curveSegments: 7 }); fg.translate(0, 0, -0.1); add('stone', fg, m, { type: 'box', T: 2.5 }, wPlain);
  }
  function portal(x, y, z, w, h) {
    const m = Mx(x, y, z, 0);
    for (let k = 3; k >= 1; k--) {
      const ow = w + k * 0.55, oh = h + k * 0.4; const sh = new T.Shape(archPts(ow, oh, 10)); sh.holes.push(new T.Path(archPts(ow - 0.5, oh - 0.38, 10)));
      const g = new T.ExtrudeGeometry(sh, { depth: 0.3 + (3 - k) * 0.0 + k * 0.22, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1, curveSegments: 10 });
      g.translate(0, 0, -0.1); add('stone', g, m, { type: 'box', T: 2.5, ox: k * 0.17 }, wPlain);
    }
    const dg = new T.ExtrudeGeometry(new T.Shape(archPts(w + 0.1, h + 0.1, 10)), { depth: 0.12, bevelEnabled: false, curveSegments: 10 }); dg.translate(0, 0, -0.05);
    add('wood', dg, m, { type: 'localbox', T: 2 }, () => [0.7, 0.7, 0.7]);
    const mg = new T.BoxGeometry(0.16, h - w * 0.866, 0.2); mg.translate(0, (h - w * 0.866) / 2, 0.1); add('iron', mg, m, { type: 'box', T: 1 }, wWhite);
    for (const yy of [1.2, 3.0, 4.6]) { const sg = new T.BoxGeometry(w - 0.3, 0.12, 0.05); sg.translate(0, yy, 0.1); add('iron', sg, m, { type: 'box', T: 1 }, wWhite); }
    // trumeau statue niche pinnacles
    inst('pinnacleS', Mx(x - w / 2 - 1.2, y + h + 0.9, z + 0.4, 0, 0.6, 0.7, 0.6)); inst('pinnacleS', Mx(x + w / 2 + 1.2, y + h + 0.9, z + 0.4, 0, 0.6, 0.7, 0.6));
  }
  function rose(x, y, z, R) {
    const m = Mx(x, y, z, 0);
    const tor = (r, tube, seg) => { const g = new T.TorusGeometry(r, tube, 8, seg); g.translate(0, 0, 0.12); add('stone', g, m, { type: 'box', T: 2 }, wPlain); };
    tor(R + 0.18, 0.28, 64); tor(R + 0.62, 0.16, 64); tor(R * 0.24, 0.09, 24); tor(R * 0.66, 0.07, 48);
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; const g = new T.BoxGeometry(0.11, R * 0.76, 0.14); g.translate(0, R * 0.24 + R * 0.38, 0.1); g.rotateZ(a); add('stone', g, m, { type: 'box', T: 2 }, wPlain);
      const c = new T.TorusGeometry(R * 0.13, 0.05, 6, 16); c.translate(Math.sin(a + Math.PI / 12) * R * 0.83, Math.cos(a + Math.PI / 12) * R * 0.83, 0.1); add('stone', c, m, { type: 'box', T: 2 }, wPlain); }
    const g = new T.CircleGeometry(R, 64); g.translate(0, 0, 0.03);
    const mat = glassBase.clone(); mat.emissiveMap = texRose;
    const mesh = new T.Mesh(g, mat); mesh.applyMatrix4(m); mesh.name = 'roseWindow'; mesh.userData.lit = 0.55; mesh.userData.phase = 0.3; mesh.userData.rose = true; root.add(mesh); windows.push(mesh);
  }
  // windows on halls / towers facing the courtyard + front
  addWindow(-WX + 7.6, P + 4.5, -2, Math.PI / 2, 1.0, 2.8, { lit: 1 });
  addWindow(-WX + 7.6, P + 4.5, 2.5, Math.PI / 2, 1.0, 2.8, { lit: 0 });
  addWindow(-WX + 4.5, P + 9.2, 8.0, 0, 0.9, 2.6, { lit: 1 });
  addWindow(WX - 7.4, P + 4.5, -6, -Math.PI / 2, 1.0, 2.8, { lit: 1 });
  addWindow(WX - 4.4, P + 8.6, 2.5, 0, 0.9, 2.6, { lit: 0 });
  addWindow(WX - 4.2, P + 10.5, 7.42, 0, 0.8, 2.2, { lit: 1 });
  addWindow(-GW / 2 - 0.9 + 0, P + 8.6, GZ1 + 1.7, 0, 0.55, 1.5, { lit: 1, frame: 0.16 });
  addWindow(GW / 2 + 0.9, P + 8.6, GZ1 + 1.7, 0, 0.55, 1.5, { lit: 0, frame: 0.16 });
  addWindow(-WX + 0.9, P + 11.5, WZf + 3.6, 0.25, 0.6, 1.6, { lit: 1, frame: 0.16 });
  // default lit pattern on keep: a handful, like the reference (sparse warm lights)
  const keepLit = new Set(['window1', 'window4', 'window9', 'window12', 'window15', 'window17']);
  for (const w of windows) if (keepLit.has(w.name)) w.userData.lit = 1;

  // ---------------------------------------------------------------- instanced unit geometries
  function unitMerlon() { const s = new T.Shape([V2(-0.52, 0), V2(0.52, 0), V2(0.52, 1.1), V2(0, 1.16), V2(-0.52, 1.1)]); const g = new T.ExtrudeGeometry(s, { depth: 0.56, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 }); g.translate(0, 0, -0.28); return g; }
  function unitMerlonS() { const g = new T.BoxGeometry(0.75, 0.75, 0.75, 1, 1, 1); g.translate(0, 0.375, 0); return g; }
  function unitCorbel() { const a = new T.BoxGeometry(0.34, 0.35, 0.5); a.translate(0, 0.82, 0.25); const b = new T.BoxGeometry(0.3, 0.35, 0.34); b.translate(0, 0.47, 0.17); const c = new T.BoxGeometry(0.26, 0.3, 0.18); c.translate(0, 0.15, 0.09); return mergeGeometries([a, b, c]); }
  function unitSlit() { return new T.BoxGeometry(0.15, 1.45, 0.1); }
  function unitCrocket() { const g = new T.OctahedronGeometry(0.16, 0); g.scale(1, 0.8, 1.6); g.translate(0, 0, 0.08); return g; }
  function unitGablet() { const s = new T.Shape([V2(-1, 0), V2(1, 0), V2(1, 1.1), V2(0, 2.1), V2(-1, 1.1)]); const g = new T.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: false }); g.translate(0, 0, -0.6); return g; }
  function unitFleuron() { const a = new T.CylinderGeometry(0.03, 0.03, 0.7, 5); a.translate(0, 0.35, 0); const b = new T.OctahedronGeometry(0.13, 0); b.scale(1, 1.6, 0.4); b.translate(0, 0.72, 0); return mergeGeometries([a.toNonIndexed(), b]); }
  function unitPinnacle() {
    const parts = [];
    const shaft = new T.BoxGeometry(0.62, 1.7, 0.62); shaft.translate(0, 0.85, 0); parts.push(shaft.toNonIndexed());
    for (let e = 0; e < 4; e++) { const s = new T.Shape([V2(-0.36, 0), V2(0.36, 0), V2(0, 0.62)]); const g = new T.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false }); g.translate(0, 1.5, 0.28); g.rotateY(e * Math.PI / 2); parts.push(g.toNonIndexed()); }
    const sp = new T.ConeGeometry(0.44, 2.6, 4, 1); sp.rotateY(Math.PI / 4); sp.translate(0, 1.7 + 1.3, 0); parts.push(sp.toNonIndexed());
    for (let e = 0; e < 4; e++) for (let k = 1; k <= 4; k++) { const t = k / 5; const c = new T.OctahedronGeometry(0.075, 0); c.scale(1, 0.8, 1.5); const rr = 0.44 * (1 - t) + 0.03; const a = e * Math.PI / 2 + Math.PI / 4; c.translate(0, 0, 0.03); c.rotateY(a); c.translate(rr * Math.sin(a) * 1.0, 1.7 + 2.6 * t, rr * Math.cos(a)); parts.push(c.toNonIndexed()); }
    const ball = new T.SphereGeometry(0.09, 6, 4); ball.translate(0, 4.35, 0); parts.push(ball.toNonIndexed());
    for (const p of parts) { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'uv'].includes(k)) p.deleteAttribute(k); }
    const g = mergeGeometries(parts); g.computeVertexNormals(); return g;
  }
  function coniferGeo(seed) {
    const rng = mulberry32(seed); const parts = [];
    const trunk = new T.CylinderGeometry(0.025, 0.05, 0.3, 5); trunk.translate(0, 0.15, 0); parts.push(trunk.toNonIndexed());
    const tiers = 10; for (let k = 0; k < tiers; k++) { const f = k / tiers; const r = 0.3 * Math.pow(1 - f, 0.9) * (0.8 + rng() * 0.4) + 0.02, h = 0.2 - f * 0.06; const c = new T.ConeGeometry(r, h, 16, 1, true); const yb = 0.12 + f * 0.84; c.translate(0, yb + h / 2, 0);
      const p = c.attributes.position; const ph = rng() * 6;
      for (let i = 0; i < p.count; i++) { if (p.getY(i) < yb + h * 0.4) { const a = Math.atan2(p.getZ(i), p.getX(i)); const j = 0.55 + 0.6 * Math.pow(Math.abs(Math.sin(a * 3.5 + ph)), 0.6) + 0.15 * rng(); p.setXYZ(i, p.getX(i) * j + (rng() - 0.5) * 0.03, p.getY(i) - rng() * 0.07 - 0.04 * j, p.getZ(i) * j + (rng() - 0.5) * 0.03); } }
      parts.push(c.toNonIndexed()); }
    const tip = new T.ConeGeometry(0.02, 0.12, 5); tip.translate(0, 1.02, 0); parts.push(tip.toNonIndexed());
    for (const p of parts) for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'uv'].includes(k)) p.deleteAttribute(k);
    const g = mergeGeometries(parts); g.computeVertexNormals(); return g;
  }
  function shrubGeo(seed) { const rng = mulberry32(seed); const g = mergeVerts(new T.IcosahedronGeometry(1, 3)); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 0.7 + 0.45 * (perlin(p.getX(i) * 2.3, p.getY(i) * 2.3, p.getZ(i) * 2.3 + seed) + 0.5) + rng() * 0.12; p.setXYZ(i, p.getX(i) * k, Math.max(-0.2, p.getY(i)) * k * 0.7, p.getZ(i) * k); } g.computeVertexNormals(); return g; }

  // trees around the cliff base, on ledges and on the plateau rim
  {
    const rng = mulberry32(808);
    for (let i = 0; i < 95; i++) {
      const th = rng() * Math.PI * 2; const rb = cliffR(th, 0); const rr = rb + 0.5 + Math.pow(rng(), 1.6) * 22;
      const x = rr * Math.cos(th), z = CZ + rr * Math.sin(th); if (z > 20 && Math.abs(x) < 16) continue; const h = 5 + rng() * 8; const gy = apronY(x, z, th, rr, cliffR(th, -1.2) - 1.5) - 0.25;
      inst('tree' + (i % 3), Mx(x, gy, z, rng() * 6, h * (0.45 + rng() * 0.2), h, h * (0.45 + rng() * 0.2)));
    }
    for (let i = 0; i < 70; i++) {
      const th = rng() * Math.PI * 2; const L = ledges[(rng() * 3) | 0]; const y = L.h + 0.9 * perlin(Math.cos(th) * 2.6, Math.sin(th) * 2.6, L.k * 7.7) - 0.3;
      const rr = cliffR(th, y - 0.15) - 0.4; const x = rr * Math.cos(th), z = CZ + rr * Math.sin(th); const s = 0.6 + rng() * 1.1;
      if (rng() < 0.3) inst('tree' + (i % 3), Mx(x, y - 0.2, z, rng() * 6, s * 1.6, s * 4, s * 1.6)); else inst('shrub', Mx(x, y, z, rng() * 6, s, s, s));
    }
    for (let i = 0; i < 22; i++) {
      const th = rng() * Math.PI * 2; const rr = rimR(th) - 1.0 - rng() * 1.5; const x = rr * Math.cos(th), z = CZ + rr * Math.sin(th);
      if (Math.abs(x) < 23 && z > -18) continue;
      const s = 0.6 + rng() * 0.8; inst(rng() < 0.4 ? 'tree' + (i % 3) : 'shrub', Mx(x, P - 0.1, z, rng() * 6, s * 1.5, s * (rng() < 0.4 ? 5 : 1.4), s * 1.5));
    }
  }

  // boulders at the cliff foot and on the plateau rim
  { const rng = mulberry32(919);
    for (let i = 0; i < 46; i++) { const th = rng() * Math.PI * 2; let x, y, z, s;
      if (i < 30) { const rr = cliffR(th, 0) + rng() * 6; x = rr * Math.cos(th); z = CZ + rr * Math.sin(th); y = apronY(x, z, th, rr, cliffR(th, -1.2) - 1.5) - 0.3; s = 0.6 + Math.pow(rng(), 2) * 2.6; }
      else { const rr = rimR(th) - 0.6 - rng() * 2; x = rr * Math.cos(th); z = CZ + rr * Math.sin(th); if (Math.abs(x) < 21 && z > -17 && z < 25) continue; y = P - 0.25; s = 0.4 + rng() * 1.0; }
      inst('boulder', Mx(x, y, z, rng() * 6, s * (0.8 + rng() * 0.6), s * (0.5 + rng() * 0.4), s * (0.8 + rng() * 0.5), rng() * 0.3, rng() * 0.3)); } }
  function boulderGeo() { const g = mergeVerts(new T.IcosahedronGeometry(1, 2)); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = V3(p.getX(i), p.getY(i), p.getZ(i)); const k = 0.75 + 0.5 * (fbm3(v.x * 1.3 + 4, v.y * 1.3, v.z * 1.3, 3) + 0.5); v.multiplyScalar(k); if (v.y < -0.3) v.y = -0.3; p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; }

  // build instanced meshes
  const unitGeos = {
    merlon: ['stone', unitMerlon(), { type: 'localbox', T: 2.2 }], merlonS: ['stone', unitMerlonS(), { type: 'localbox', T: 2.2 }],
    corbel: ['stone', unitCorbel(), { type: 'localbox', T: 2 }], slit: ['dark', unitSlit(), { type: 'localbox', T: 1 }],
    crocket: ['stone', unitCrocket(), { type: 'localbox', T: 1, flat: true }], gablet: ['stone', unitGablet(), { type: 'localbox', T: 2 }],
    fleuron: ['iron', unitFleuron(), { type: 'localbox', T: 1 }], pinnacle: ['stone', unitPinnacle(), { type: 'localbox', T: 2.5 }],
    pinnacleS: ['stone', unitPinnacle(), { type: 'localbox', T: 2.5 }],
    tree0: ['tree', coniferGeo(1), { type: 'localbox', T: 1 }], tree1: ['tree', coniferGeo(2), { type: 'localbox', T: 1 }], tree2: ['tree', coniferGeo(3), { type: 'localbox', T: 1 }],
    shrub: ['tree', shrubGeo(4), { type: 'localbox', T: 1 }], boulder: ['rock', boulderGeo(), { type: 'localbox', T: 3 }],
  };
  const tmpP = new T.Vector3(), tmpQ = new T.Quaternion(), tmpS = new T.Vector3();
  for (const [name, list] of Object.entries(instGroups)) {
    const [cat, g0, map] = unitGeos[name]; const g = prep(g0, null, map, wWhite);
    const im = new T.InstancedMesh(g, mats[cat], list.length); im.name = name;
    list.forEach((m, i) => {
      im.setMatrixAt(i, m); m.decompose(tmpP, tmpQ, tmpS);
      const c = cat === 'rock' ? wRock(tmpP.x, tmpP.y, tmpP.z, 0, 0.3, 0) : cat === 'tree' ? (() => { const t = 0.7 + 0.6 * (perlin(tmpP.x * 0.2, i * 0.37, tmpP.z * 0.2) + 0.5); return [t * 0.9, t, t * 0.9]; })() : (cat === 'stone' ? wStone(tmpP.x, tmpP.y, tmpP.z, 0, 0, 1) : [1, 1, 1]);
      im.setColorAt(i, new T.Color(c[0], c[1], c[2]));
    });
    im.renderOrder = cat === 'tree' ? 0 : (cat === 'rock' ? 4 : 2);
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox?.();
    root.add(im);
  }
  // merged static meshes
  let tris = 0;
  for (const [cat, list] of Object.entries(buckets)) {
    const g = mergeGeometries(list); g.computeBoundingSphere(); const mesh = new T.Mesh(g, mats[cat]); mesh.name = 'castle_' + cat; root.add(mesh);
    mesh.renderOrder = { stone: 1, slate: 2, lead: 2, iron: 2, wood: 2, dark: 2, rock: 4, terrain: 6 }[cat] ?? 3;
    tris += g.attributes.position.count / 3;
  }

  // =============================================================== TORCHES, FIRE, SKY
  const texFlame = genFlame(), texGlowW = genGlow(256, [255, 190, 120], 2.6), texSmoke = genSmoke();
  const flameMat = new T.SpriteMaterial({ map: texFlame, blending: T.AdditiveBlending, depthWrite: false, transparent: true, fog: false, color: 0xffffff });
  const glowMat = new T.SpriteMaterial({ map: texGlowW, blending: T.AdditiveBlending, depthWrite: false, transparent: true, fog: false, color: 0xff9a50, opacity: 0.5 });
  const flames = []; // {sprite, base:[x,y,z], w, h, ph, kind}
  function flameCluster(group, x, y, z, size, n, seed, kind) {
    const rng = mulberry32(seed);
    for (let i = 0; i < n; i++) { const s = new T.Sprite(flameMat.clone()); s.center.set(0.5, 0.05); group.add(s);
      flames.push({ s, x: x + (rng() - 0.5) * size * 0.6, y, z: z + (rng() - 0.5) * size * 0.4, w: size * (0.5 + rng() * 0.4), h: size * (1.1 + rng() * 0.9), ph: rng() * 20, kind }); }
    const gl = new T.Sprite(glowMat.clone()); gl.position.set(x, y + size * 0.6, z); gl.scale.setScalar(size * 4.5); group.add(gl); flames.push({ s: gl, glow: true, x, y: y + size * 0.6, z, w: size * 4.5, h: size * 4.5, ph: rng() * 20, kind });
  }
  // torches flanking the gate
  const torches = new T.Group(); torches.name = 'torches'; root.add(torches);
  const torchLights = [];
  for (const s of [-1, 1]) {
    const x = s * 2.75, y = P + 3.3, z = GZ1 + 0.42;
    add('iron', new T.CylinderGeometry(0.11, 0.05, 0.45, 8), Mx(x, y - 0.1, z), { type: 'box', T: 1 }, wWhite);
    add('iron', new T.BoxGeometry(0.05, 0.05, 0.5), Mx(x, y - 0.35, z - 0.25, 0, 1, 1, 1, 0.5), { type: 'box', T: 1 }, wWhite);
    add('wood', new T.CylinderGeometry(0.05, 0.04, 0.6, 6), Mx(x, y - 0.25, z), { type: 'box', T: 1 }, () => [0.4, 0.4, 0.4]);
    flameCluster(torches, x, y + 0.08, z, 0.42, 3, 50 + s, 'torch');
  }
  { const L = new T.PointLight(0xff8a3a, 60, 35, 2); L.position.set(0, P + 3.8, GZ1 + 1.4); L.castShadow = false; torches.add(L); torchLights.push(L); }

  // fires for 'burning'
  const fires = new T.Group(); fires.name = 'fires'; fires.visible = false; root.add(fires); fires.userData.level = 1;
  const fireSpots = [[-4.2, KW + 3.6, 0.6, 6.5], [3.2, KR - 3.2, -3.0, 6.0], [-WX + 4.5, P + 12.6, 4.5, 5.5], [WX - 4.5, P + 11.4, -2.0, 5.0], [-WX, P + 16.8, WZf, 4.0], [KX + 0.9, P + 18.0, 5.5, 3.0], [2.0, P + GH + 0.4, 14.0, 3.2]];
  fireSpots.forEach(([x, y, z, s], i) => flameCluster(fires, x, y, z, s, 7, 300 + i, 'fire'));
  const smoke = [];
  const smokeMat = new T.SpriteMaterial({ map: texSmoke, depthWrite: false, transparent: true, color: 0x3e3631, opacity: 0.5 });
  fireSpots.slice(0, 5).forEach(([x, y, z, s], i) => { for (let k = 0; k < 6; k++) { const sp = new T.Sprite(smokeMat.clone()); fires.add(sp); smoke.push({ s: sp, x, y: y + s * 0.8, z, ph: k / 6 + i * 0.13, size: s * 0.8 }); } });
  const fireLights = [new T.PointLight(0xff6a22, 0, 90, 2)];
  fireLights[0].position.set(-3, KR + 1, 2); fireLights.forEach(l => { l.castShadow = false; root.add(l); });

  // sky: moon + glow + clouds, aimed for the hero camera
  const sky = new T.Group(); sky.name = 'sky'; root.add(sky);
  const moon = new T.Group(); moon.name = 'moon'; sky.add(moon);
  const moonDisc = new T.Sprite(new T.SpriteMaterial({ map: genMoon(), transparent: true, depthWrite: false, fog: false, color: new T.Color(1.6, 1.65, 1.7) }));
  const moonGlow = new T.Sprite(new T.SpriteMaterial({ map: genGlow(256, [150, 200, 225], 3.6), transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending, opacity: 0.85 }));
  const moonHalo = new T.Sprite(new T.SpriteMaterial({ map: genGlow(256, [70, 120, 150], 1.6), transparent: true, depthWrite: false, fog: false, blending: T.AdditiveBlending, opacity: 0.55 }));
  moon.add(moonHalo, moonGlow, moonDisc);
  const clouds = new T.Group(); clouds.name = 'clouds'; sky.add(clouds);
  const cloudTex = [genCloud(3), genCloud(8), genCloud(13)];
  const cloudDefs = []; { const rng = mulberry32(2024);
    for (let i = 0; i < 9; i++) { const x = (rng() * 2 - 1) * 340, y = -50 + rng() * 240, d = 560 + rng() * 160; cloudDefs.push([x, y, d, 200 + rng() * 260, i % 3, rng()]); }
    cloudDefs.push([-40, -30, 600, 260, 1, 0.5], [70, 20, 610, 200, 2, 0.3], [-90, 60, 620, 220, 0, 0.7]); // a few drifting across the moon
  }
  const cloudSprites = cloudDefs.map(([x, y, d, s, ti, r]) => { const sp = new T.Sprite(new T.SpriteMaterial({ map: cloudTex[ti], transparent: true, depthWrite: false, fog: false, opacity: 0.85 })); sp.position.set(x, y, -d); sp.scale.set(s * 1.6, s * 0.85, 1); sp.material.rotation = (r - 0.5) * 0.3; clouds.add(sp); sp.userData.bx = x; return sp; });
  const MOON_D = 650;
  moonDisc.position.set(0, 0, -MOON_D); moonGlow.position.set(0, 0, -MOON_D - 5); moonHalo.position.set(0, 0, -MOON_D - 10);
  function setMoonSize(diamDeg) { const s = 2 * MOON_D * Math.tan(diamDeg * Math.PI / 360); moonDisc.scale.setScalar(s); moonGlow.scale.setScalar(s * 3.2); moonHalo.scale.setScalar(s * 8); }
  for (const sp of cloudSprites) { const dx = sp.position.x, dy = sp.position.y; const near = Math.exp(-Math.hypot(dx, dy) / 140); sp.material.color.setRGB(0.45 + 1.4 * near, 0.5 + 1.4 * near, 0.55 + 1.4 * near); if (Math.hypot(dx, dy) < 90) sp.material.opacity = 0.5; }
  // aim: place the moon (sky frame) so it sits left of / behind `look` as seen from `camPos`
  function aimMoon(camPos, look, { left = 3.0, up = -1.0, diameterDeg = 6.5 } = {}) {
    const C = V3(...camPos), L = V3(...look); const f = L.clone().sub(C).normalize();
    const r = f.clone().cross(V3(0, 1, 0)).normalize(), u = r.clone().cross(f).normalize();
    const dir = f.clone().addScaledVector(r, -Math.tan(left * Math.PI / 180)).addScaledVector(u, Math.tan(up * Math.PI / 180)).normalize();
    sky.position.copy(C); sky.quaternion.setFromUnitVectors(V3(0, 0, -1), dir); setMoonSize(diameterDeg);
    sky.updateMatrixWorld(true);
    // keep sprite "up" consistent: sprites always face camera, fine
  }
  const frame = { target: [0, 18, 2], dist: 112 };
  const heroYaw = 16, heroPitch = 6;
  const heroCam = (() => { const y = heroYaw * Math.PI / 180, p = heroPitch * Math.PI / 180, d = frame.dist; return [frame.target[0] + d * Math.sin(y) * Math.cos(p), frame.target[1] + d * Math.sin(p), frame.target[2] + d * Math.cos(y) * Math.cos(p)]; })();
  aimMoon(heroCam, [0, 46.2, -4.6], { left: 2.4, up: -1.2, diameterDeg: 6.5 });

  // knight spot markers
  const knightSpot = new T.Object3D(); knightSpot.name = 'knightSpot'; knightSpot.position.set(0, P, 20.5); root.add(knightSpot);
  const rampartSpot = new T.Object3D(); rampartSpot.name = 'rampartSpot'; rampartSpot.position.set(0, P + GH + 0.05, (GZ0 + GZ1) / 2); root.add(rampartSpot);


  // ---------------------------------------------------------------- update
  const warm = new T.Color(1.0, 0.72, 0.42), burn = new T.Color(1.0, 0.42, 0.13), roseWhite = new T.Color(1, 1, 1);
  const flick = (t, ph, sp = 1) => 0.78 + 0.1 * Math.sin(t * 7.3 * sp + ph) + 0.07 * Math.sin(t * 13.1 * sp + ph * 2.1) + 0.05 * Math.sin(t * 23.7 * sp + ph * 0.7);
  const noRecv = []; root.traverse(o => { if (o.name === 'castle_terrain' || o.name === 'castle_rock' || /^tree|shrub|boulder/.test(o.name)) noRecv.push(o); });
  function update(t = 0, action = 'idle') {
    for (const o of noRecv) o.receiveShadow = false;
    const burning = action === 'burning'; const lv = fires.userData.level ?? 1;
    for (const w of windows) {
      const lit = w.userData.lit ?? 0, ph = w.userData.phase || 0; let I;
      if (burning) { I = (0.55 + 0.45 * lit) * lv * 3.2 * flick(t, ph, 1.5) + lit * (1 - lv) * 1.2; w.material.emissive.copy(w.userData.rose ? roseWhite : burn); }
      else { I = lit * 1.25 * (0.93 + 0.05 * Math.sin(t * 2.7 + ph) + 0.03 * Math.sin(t * 6.1 + ph * 1.3)); w.material.emissive.copy(w.userData.rose ? roseWhite : warm); }
      if (w.userData.rose) I *= 1.4;
      w.material.emissiveIntensity = I;
    }
    fires.visible = burning && lv > 0.001;
    for (const f of flames) {
      const active = f.kind === 'torch' || burning; if (!active) continue; const k = f.kind === 'fire' ? lv : 1;
      const a = flick(t, f.ph, f.kind === 'fire' ? 1.2 : 1.6);
      if (f.glow) { f.s.scale.setScalar(f.w * (0.85 + 0.25 * a) * (0.4 + 0.6 * k)); f.s.material.opacity = (f.kind === 'fire' ? 0.55 : 0.45) * a * k; f.s.position.set(f.x, f.y, f.z); continue; }
      const sway = Math.sin(t * 2.3 + f.ph) * 0.06 + Math.sin(t * 5.1 + f.ph * 1.7) * 0.03;
      f.s.scale.set(f.w * (0.9 + 0.15 * Math.sin(t * 11 + f.ph)) * k, f.h * a * 1.15 * k, 1);
      f.s.position.set(f.x + sway * f.w, f.y, f.z); f.s.material.rotation = sway * 0.6; f.s.material.opacity = Math.min(1, 0.75 + 0.25 * a);
    }
    for (const s of smoke) {
      const L = 5.0; const age = ((t / L + s.ph) % 1 + 1) % 1;
      s.s.position.set(s.x + age * 6 + Math.sin(t * 0.7 + s.ph * 9) * 0.6, s.y + age * 14, s.z - age * 2);
      s.s.scale.setScalar(s.size * (1.5 + age * 5)); s.s.material.opacity = 0.42 * Math.sin(Math.PI * age) * lv; s.s.material.rotation = s.ph * 6 + age * 0.8;
    }
    for (let i = 0; i < torchLights.length; i++) torchLights[i].intensity = 60 * flick(t, i * 3.1, 1.6);
    fireLights[0].intensity = burning ? 5200 * lv * flick(t, 0.5, 1.1) : 0;
    // gate
    const op = clamp(gate.userData.open ?? 0);
    gateParts.portcullis.position.y = P + 0.25 + sstep(0, 0.6, op) * (AH + 0.3);
    const dOpen = sstep(0.45, 1, op) * 1.35; gateParts.doorL.rotation.y = dOpen; gateParts.doorR.rotation.y = -dOpen;
  }
  update(0, 'idle');

  // final: merge any geometry pushed into buckets after the first merge (torch hardware)
  {
    for (const cat of ['iron', 'wood']) {
      const list = buckets[cat]; const mesh = root.getObjectByName('castle_' + cat);
      if (mesh) { const g = mergeGeometries(list); mesh.geometry.dispose(); mesh.geometry = g; g.computeBoundingSphere(); }
    }
  }

  let total = 0; root.traverse(o => { if (o.isMesh) { const g = o.geometry; const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3; total += o.isInstancedMesh ? n * o.count : n; } });
  if (typeof location !== 'undefined' && location.search.includes('debug')) { console.error('[castle] triangles', Math.round(total)); window.__castle = root; }
  root.userData.triangles = Math.round(total);
  if (typeof location !== 'undefined') { const hm = location.search.match(/hide=([^&]*)/); if (hm) for (const n of hm[1].split(',')) root.traverse(o => { if (o.name === n || (n === 'ALL' && o !== root && o.parent === root)) o.visible = false; }); }

  return {
    object: root, height: 46.5, frame, actions: ['idle', 'burning'], update,
    parts: {
      windows, gate, portcullis: gateParts.portcullis, doorL: gateParts.doorL, doorR: gateParts.doorR,
      knightSpot, knightSpotPos: [0, P, 20.5], rampartSpot, moon, clouds, sky, aimMoon, fires, torches, torchLights, fireLights,
      heroCamera: { position: heroCam, target: frame.target, fov: 35, yaw: heroYaw, pitch: heroPitch }, plateauY: P,
      spireTips: { fleche: [0, 46.2, -4.6], leftTower: [-KX - 0.7, 44.2, KZ1 - 0.2], rightTower: [KX + 0.7, 41.8, KZ1 - 0.2] },
    },
  };
}
