// Renders the header: a black hole drifting in front of the name and bending it. The light paths are
// real Schwarzschild geodesics, so the ring, the far side of the disk folded over the top and the
// smeared letters all come out of the physics; only the brightness is chosen by eye.
//
//   cd scripts && pnpm install && pnpm hero
//
// Lengths are in M, the hole's mass: horizon at 2, shadow edge at 3√3, disk from 6 outwards.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import opentype from 'opentype.js';
import sharp from 'sharp';

const FILE = fileURLToPath(import.meta.url);
const HERE = path.dirname(FILE);
const OUT = path.join(HERE, '..', 'assets');

const W = 1280, H = 520, SS = 2;
const SECONDS = 10, FPS = 16, FRAMES = SECONDS * FPS;
const M = 14;              // pixels per M
const BEHIND = 34;         // how far behind the hole the name hangs; more bends it more
const TILT = 1.43, ROLL = -0.2;
const R_IN = 6, R_OUT = 17;

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The hole rests at the right, then crosses the name and comes back.
function hole(t) {
  const a = t * Math.PI * 2, go = (0.5 - 0.5 * Math.cos(a)) ** 1.7;
  return [980 - 640 * go, 252 + 26 * Math.sin(a)];
}

/* ------------------------------------------------------------------ tables */

// One light ray per impact parameter b, followed backwards from the camera: 1/r at each angle, and
// where it lands on the plane behind the hole (NaN when it never gets there).
const NB = 24000, BMAX = 130, DPSI = 0.02, NPSI = 480;
function rays() {
  const u = new Float32Array(new SharedArrayBuffer(NB * NPSI * 4)).fill(1);
  const land = new Float32Array(new SharedArrayBuffer(NB * 4)).fill(NaN);
  const f = (x) => -x + 3 * x * x;
  for (let i = 0; i < NB; i++) {
    const b = ((i + 0.5) / NB) ** 2 * BMAX;
    let x = 0, v = 1 / b, px = 0;
    for (let j = 0; j < NPSI; j++) {
      u[i * NPSI + j] = x;
      const psi = j * DPSI;
      if (Number.isNaN(land[i]) && psi > Math.PI / 2) {
        // r·cos(psi) = -BEHIND, tested as cos(psi) + BEHIND·u crossing zero going down.
        const g0 = Math.cos(psi - DPSI) + BEHIND * px, g1 = Math.cos(psi) + BEHIND * x;
        if (g0 > 0 && g1 <= 0) {
          const k = g0 / (g0 - g1), p = psi - DPSI + k * DPSI;
          land[i] = Math.sin(p) / (px + k * (x - px));
        }
      }
      px = x;
      const h = DPSI, k1 = v, l1 = f(x), k2 = v + h / 2 * l1, l2 = f(x + h / 2 * k1), k3 = v + h / 2 * l2, l3 = f(x + h / 2 * k2), k4 = v + h * l3, l4 = f(x + h * k3);
      x += h / 6 * (k1 + 2 * k2 + 2 * k3 + k4); v += h / 6 * (l1 + 2 * l2 + 2 * l3 + l4);
      if (x > 0.5) break;            // through the horizon
      if (x < 0) break;              // back out to infinity
    }
    for (let j = 1; j < NPSI; j++) if (u[i * NPSI + j] === 1) { u.fill(px > 0.4 ? 1 : 0, i * NPSI + j, (i + 1) * NPSI); break; }
  }
  return { u, land };
}

// Gas streaks, wrapped around the angle: long along the orbit, fine across it.
const NA = 2048, NR = 384;
function gas() {
  const r = rng(77), out = new Float32Array(new SharedArrayBuffer(NA * NR * 4));
  for (const [ca, cr, amp] of [[5, 9, 0.5], [11, 26, 0.45], [26, 60, 0.35], [64, 130, 0.25]]) {
    const g = Float32Array.from({ length: ca * (cr + 2) }, r);
    for (let y = 0; y < NR; y++) for (let x = 0; x < NA; x++) {
      const fx = x / NA * ca, fy = y / NR * cr, x0 = Math.floor(fx), y0 = Math.floor(fy);
      const sx = smooth(0, 1, fx - x0), sy = smooth(0, 1, fy - y0), at = (a, b) => g[(b * ca) + (a % ca)];
      out[y * NA + x] += amp * ((at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy);
    }
  }
  return out;
}

// Blackbody color, linear, brightest channel at 1.
function blackbody(T) {
  const t = T / 100, c = (v) => (Math.min(255, Math.max(0, v)) / 255) ** 2.2;
  return [
    c(t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332),
    c(t <= 66 ? 99.47 * Math.log(t) - 161.1 : 288.1 * (t - 60) ** -0.0755),
    c(t >= 66 ? 255 : t <= 19 ? 0 : 138.5 * Math.log(t - 10) - 305),
  ].map((v) => v ** 1.35);   // a little more saturated than the real thing
}

const font = (w) => {
  const b = fs.readFileSync(path.join(HERE, 'node_modules', '@fontsource', 'outfit', 'files', `outfit-latin-${w}-normal.woff`));
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

// What hangs behind the hole: the name and the line under it, at twice the size, plus a half-size
// copy for where the lens squeezes it.
async function sign() {
  const name = font(700).getPath('bps', 64, 322, 380).toPathData(2);
  const line = font(400).getPath('I make the things I wanted to exist.', 78, 470, 27).toPathData(2);
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}"><rect width="100%" height="100%"/><path fill="#fff" d="${name}"/><path fill="#b4b4b4" d="${line}"/></svg>`);
  const share = async (s) => { const b = await s.greyscale().raw().toBuffer(); const o = new Uint8Array(new SharedArrayBuffer(b.length)); o.set(b); return o; };
  return { fine: await share(sharp(svg)), soft: await share(sharp(svg).resize(W / 2, H / 2)) };
}

function stars() {
  const r = rng(2414), out = new Float32Array(new SharedArrayBuffer(W * H * 3 * 4));
  for (let i = 0; i < 230; i++) {
    const x = r() * W, y = r() * H, p = 0.05 + 0.75 * r() ** 7, s = 0.55 + 0.5 * p, c = blackbody(3200 + 8000 * r());
    for (let j = -4; j <= 4; j++) for (let k = -4; k <= 4; k++) {
      const X = Math.floor(x) + k, Y = Math.floor(y) + j, g = p * Math.exp(-((X - x) ** 2 + (Y - y) ** 2) / (2 * s * s));
      const o = (((Y + H) % H) * W + ((X + W) % W)) * 3;
      for (let q = 0; q < 3; q++) out[o + q] += g * c[q];
    }
  }
  return out;
}

/* ------------------------------------------------------------------ frame */

function renderer({ u, land, noise, fine, soft, sky }) {
  const N = [Math.sin(TILT) * Math.sin(ROLL), Math.sin(TILT) * Math.cos(ROLL), Math.cos(TILT)];
  const A = [Math.cos(ROLL), -Math.sin(ROLL), 0];
  const B = [N[1] * A[2] - N[2] * A[1], N[2] * A[0] - N[0] * A[2], N[0] * A[1] - N[1] * A[0]];
  const colors = Array.from({ length: 256 }, (_, i) => blackbody(1200 + i * 60));
  const pick = (tex, w, h, x, y) => {
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 0;
    const i = x | 0, j = y | 0, a = x - i, b = y - j, o = j * w + i;
    return ((tex[o] * (1 - a) + tex[o + 1] * a) * (1 - b) + (tex[o + w] * (1 - a) + tex[o + w + 1] * a) * b) / 255;
  };
  const streak = (r, phi, turn) => {
    const y = (r - R_IN) / (R_OUT - R_IN) * (NR - 1.01), j = Math.max(0, y | 0), b = y - j;
    const x = ((phi - turn) / (Math.PI * 2) % 1 + 1) % 1 * NA, i = x | 0, a = x - i, i1 = (i + 1) % NA;
    return (noise[j * NA + i] * (1 - a) + noise[j * NA + i1] * a) * (1 - b) + (noise[(j + 1) * NA + i] * (1 - a) + noise[(j + 1) * NA + i1] * a) * b;
  };

  return (frame) => {
    const t = frame / FRAMES, [hx, hy] = hole(t);
    // The gas shears, so it never comes back to where it was: two copies, each restarting while the
    // other one is showing, close the loop.
    const P = SECONDS / 2, s1 = (t * SECONDS) % P, s2 = (s1 + P / 2) % P, w1 = 1 - Math.abs(2 * s1 / P - 1), w2 = 1 - w1, norm = 1 / Math.hypot(w1, w2);
    const img = new Float32Array(W * H * 3);
    const sub = 1 / (SS * SS);
    for (let Y = 0; Y < H * SS; Y++) for (let X = 0; X < W * SS; X++) {
      const sx = (X + 0.5) / SS, sy = (Y + 0.5) / SS;
      const x = (sx - hx) / M, y = -(sy - hy) / M, b = Math.hypot(x, y), ex = x / b, ey = y / b;
      const bi = Math.min(NB - 2, Math.sqrt(b / BMAX) * NB - 0.5), i = Math.max(0, bi | 0), fi = Math.max(0, bi - i);
      let R = 0, G = 0, Bl = 0, clear = 1;
      const en = ex * N[0] + ey * N[1], psi0 = Math.atan2(N[2], -en);
      for (let k = 0; k < 3 && clear > 0.02; k++) {
        const pj = (psi0 + k * Math.PI) / DPSI, j = pj | 0, fj = pj - j;
        if (j >= NPSI - 1) break;
        const o = i * NPSI + j;
        const ur = (u[o] * (1 - fj) + u[o + 1] * fj) * (1 - fi) + (u[o + NPSI] * (1 - fj) + u[o + NPSI + 1] * fj) * fi;
        if (ur > 0.45) break;
        if (ur < 1 / R_OUT || ur > 1 / R_IN) continue;
        const r = 1 / ur, psi = psi0 + k * Math.PI, c = Math.cos(psi), s = Math.sin(psi);
        const px = s * ex, py = s * ey, pz = c;
        const phi = Math.atan2(px * B[0] + py * B[1] + pz * B[2], px * A[0] + py * A[1]);
        const om = r ** -1.5, turn = om * 17;
        const n = 0.5 + ((streak(r, phi, turn * s1) - 0.775) * w1 + (streak(r, phi + 2, turn * s2) - 0.775) * w2) * norm * 1.5;
        const edge = smooth(R_IN, R_IN + 0.7, r) * (1 - smooth(R_OUT * 0.5, R_OUT, r));
        const dens = edge * Math.max(0, 0.12 + 1.15 * smooth(0.1, 0.95, n));
        // Doppler and gravity: the side coming at us is hotter and brighter.
        const g = Math.sqrt(1 - 3 / r) / (1 + om * b * (ey * N[0] - ex * N[1]));
        const T = 6400 * (r / R_IN) ** -0.72 * g ** 1.25, col = colors[Math.max(0, Math.min(255, (T - 1200) / 60 | 0))];
        const I = 5.2 * dens * (r / R_IN) ** -1.5 * g ** 3 * clear;
        R += I * col[0]; G += I * col[1]; Bl += I * col[2];
        clear *= 1 - Math.min(0.94, dens * 0.95);
      }
      const l0 = land[i], l1 = land[i + 1];
      if (clear > 0.02 && l0 === l0 && l1 === l1) {
        const rho = (l0 + (l1 - l0) * fi) * M, bx = hx + rho * ex, by = hy - rho * ey;
        const db = (((i + 1.5) / NB) ** 2 - ((i + 0.5) / NB) ** 2) * BMAX * M, squeeze = Math.abs(l1 - l0) * M / db;
        const q = smooth(1.5, 5, squeeze);
        let m = q < 1 ? pick(fine, W * 2, H * 2, bx * 2, by * 2) * (1 - q) : 0;
        if (q > 0) m += pick(soft, W / 2, H / 2, bx / 2, by / 2) * q;
        // The disk is the only lamp: letters near it are bright and warm, far ones dim and cool.
        const lit = 1 / (1 + (b * M / 330) ** 2);
        m *= clear * (0.3 + 1.15 * lit) / (1 + Math.max(0, squeeze - 4) * 0.08);
        R += m * (0.88 + 0.3 * lit); G += m * 0.98; Bl += m * (1.16 - 0.3 * lit);
        const fade = clear / Math.max(1, squeeze * 0.6);
        const xi = (Math.floor(bx) % W + W) % W, yi = (Math.floor(by) % H + H) % H, so = (yi * W + xi) * 3;
        R += sky[so] * fade; G += sky[so + 1] * fade; Bl += sky[so + 2] * fade;
      }
      const o = ((Y / SS | 0) * W + (X / SS | 0)) * 3;
      // Compressed before averaging, so a bright edge stays smooth.
      img[o] += sub * (1 - Math.exp(-R)); img[o + 1] += sub * (1 - Math.exp(-G)); img[o + 2] += sub * (1 - Math.exp(-Bl));
    }
    return finish(img, hx, hy);
  };
}

function blur(src, w, h, rad) {
  let a = src, b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) for (const [n, m, sn, sm] of [[h, w, w * 3, 3], [w, h, 3, w * 3]]) {
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
      const at = i * sn + c; let sum = 0;
      for (let j = 0; j <= rad && j < m; j++) sum += a[at + j * sm];
      for (let j = 0; j < m; j++) {
        b[at + j * sm] = sum / (2 * rad + 1);
        if (j + rad + 1 < m) sum += a[at + (j + rad + 1) * sm];
        if (j - rad >= 0) sum -= a[at + (j - rad) * sm];
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

// Glow from the disk only: the letters are as bright, so the glow is gathered near the hole.
function finish(img, hx, hy) {
  const w = W / 4, h = H / 4, small = new Float32Array(w * h * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const near = 1 - smooth(120, 260, Math.hypot(x - hx, (y - hy) * 1.6)), o = (y * W + x) * 3, q = ((y >> 2) * w + (x >> 2)) * 3;
    if (near > 0) for (let c = 0; c < 3; c++) small[q + c] += near * img[o + c] ** 2 / 16;
  }
  const g1 = blur(small.slice(), w, h, 3), g2 = blur(small, w, h, 14);
  const out = Buffer.alloc(W * H * 3);
  const base = [0.0006, 0.0008, 0.0014];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(w - 1.001, Math.max(0, (x + 0.5) / 4 - 0.5)), fy = Math.min(h - 1.001, Math.max(0, (y + 0.5) / 4 - 0.5)), i = fx | 0, j = fy | 0, a = fx - i, b = fy - j;
    for (let c = 0; c < 3; c++) {
      const o = (j * w + i) * 3 + c, mix = (g) => (g[o] * (1 - a) + g[o + 3] * a) * (1 - b) + (g[o + w * 3] * (1 - a) + g[o + w * 3 + 3] * a) * b;
      const v = base[c] + img[(y * W + x) * 3 + c] + 0.16 * mix(g1) + 0.2 * mix(g2);
      out[(y * W + x) * 3 + c] = Math.round(255 * Math.min(1, v) ** (1 / 2.2));
    }
  }
  return out;
}

// Puts whole WebP frames in one looping file. The library's own animation encoder keeps pixels that
// look close enough to the last frame, and in the dark sky those leftovers pile up as blocks.
function animate(stills, ms) {
  const chunk = (id, ...parts) => { const b = Buffer.concat(parts), n = Buffer.alloc(8); n.write(id, 'latin1'); n.writeUInt32LE(b.length, 4); return Buffer.concat([n, b, Buffer.alloc(b.length % 2)]); };
  const u24 = (...v) => { const b = Buffer.alloc(v.length * 3); v.forEach((x, i) => b.writeUIntLE(x, i * 3, 3)); return b; };
  const frames = stills.map((f) => {
    let o = 12;
    while (f.toString('latin1', o, o + 4) !== 'VP8 ') o += 8 + f.readUInt32LE(o + 4) + (f.readUInt32LE(o + 4) % 2);
    return chunk('ANMF', u24(0, 0, W - 1, H - 1, ms), Buffer.from([2]), chunk('VP8 ', f.subarray(o + 8, o + 8 + f.readUInt32LE(o + 4))));
  });
  return chunk('RIFF', Buffer.from('WEBP'), chunk('VP8X', Buffer.from([2, 0, 0, 0]), u24(W - 1, H - 1)), chunk('ANIM', Buffer.alloc(6)), ...frames);
}

/* ------------------------------------------------------------------ run */

if (!isMainThread) {
  const render = renderer(workerData);
  parentPort.on('message', (f) => { const b = render(f); parentPort.postMessage([f, b]); });
} else {
  const { fine, soft } = await sign();
  const data = { ...rays(), noise: gas(), fine, soft, sky: stars() };
  const only = process.argv.slice(2).map(Number);   // `node make_hero.mjs 0 40` writes just those frames, as PNG
  const todo = only.length ? only : Array.from({ length: FRAMES }, (_, i) => i);
  const done = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(todo.length, os.availableParallelism() - 1) }, () => new Promise((ok, no) => {
    const w = new Worker(FILE, { workerData: data });
    const feed = () => (next < todo.length ? w.postMessage(todo[next++]) : w.terminate().then(ok));
    w.on('message', ([f, b]) => { done.set(f, Buffer.from(b)); feed(); });
    w.on('error', no);
    feed();
  })));
  const raw = { width: W, height: H, channels: 3 };
  if (only.length) {
    for (const f of only) await sharp(done.get(f), { raw }).png().toFile(path.join(os.tmpdir(), `hero-${f}.png`));
    console.log(`frames in ${os.tmpdir()}`);
  } else {
    const stills = await Promise.all(todo.map((f) => sharp(done.get(f), { raw }).webp({ quality: 76, effort: 6, smartSubsample: true }).toBuffer()));
    fs.writeFileSync(path.join(OUT, 'hero.webp'), animate(stills, Math.round(1000 / FPS)));
    await sharp(done.get(0), { raw }).webp({ quality: 90 }).toFile(path.join(OUT, 'hero-still.webp'));
    for (const f of ['hero.webp', 'hero-still.webp']) console.log(f, `${(fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0)} KB`);
  }
}
