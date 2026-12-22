// Generates the project images: one card per project for the README, the social preview GitHub shows
// when a repo link is shared (1280×640, uploaded by hand in the repo's Settings) and the README banners
// of Memcard and Visor. Every one is the same scene: the screenshot bends over the edge of a black
// hole and the text sits in its shadow. The header has its own script, make_hero.mjs.
//
//   cd scripts && pnpm install && pnpm make
//
// Stars come from the GitHub API at build time (GITHUB_TOKEN raises the rate limit). Nothing here is
// random between runs, so a rebuild only changes the files when a number changed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'assets');
const SHOTS = path.join(HERE, 'shots');

const C = { shadow: '#030407', text: '#F2F0EC', soft: '#A6ACB8', dim: '#7C8391', ember: '#FF9A4D' };

// `card` and `wide` say which part of the screenshot is shown: [left, top, width] for the card and
// [left, top, height] for the social preview, in the screenshot's own pixels.
const PROJECTS = [
  { id: 'lineup', name: 'Lineup', repo: 'lineup', shot: 'lineup.png', card: [22, 62, 640], wide: [40, 20, 520], lang: 'C · React', desc: 'Arrange your PS5 home screen with the controller' },
  { id: 'othervisor', name: 'Othervisor', repo: 'othervisor', wip: true, card: [0, 0, 1280], wide: [262, -50, 960], lang: 'C', desc: 'PS VR2 games on the PS5 with the headset you already have' },
  { id: 'glint', name: 'Glint', repo: 'glint', shot: 'glint.png', card: [250, 12, 820], wide: [262, 8, 640], lang: 'Rust', desc: 'Game clips for Windows, shared to Discord in one click' },
  { id: 'beatloom', name: 'Beatloom', repo: 'beatloom', shot: 'beatloom.jpg', card: [392, 84, 860], wide: [400, 80, 700], lang: 'Python', desc: 'Any song in, a playable Beat Saber map out' },
  { id: 'memcard', name: 'Memcard', repo: 'memcard', shot: 'memcard.png', card: [50, 96, 860], wide: [66, 60, 900], lang: 'Python', desc: 'Versioned PS5 save backups on your server' },
  { id: 'visor', name: 'Visor', repo: 'visor-ps5', shot: 'visor.png', card: [300, 36, 700], wide: [338, -30, 600], lang: 'C', desc: 'Your Quest 2 on the TV, straight from the PS5' },
];

/* ------------------------------------------------------------------ text */

const fontFile = (w) => {
  const b = fs.readFileSync(path.join(HERE, 'node_modules', '@fontsource', 'outfit', 'files', `outfit-latin-${w}-normal.woff`));
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const F = { regular: fontFile(400), medium: fontFile(500), semi: fontFile(600), bold: fontFile(700) };

const width = (f, s, size) => f.getAdvanceWidth(s, size);
const text = (f, s, x, y, size, fill, anchor = 'start') =>
  `<path fill="${fill}" d="${f.getPath(s, anchor === 'end' ? x - width(f, s, size) : x, y, size).toPathData(1)}"/>`;
// Wrap by measured width into as few lines as fit, then evened out so no word is left alone.
function wrap(f, s, size, max) {
  const n = greedy(f, s, size, max).length;
  let w = max;
  while (n > 1 && greedy(f, s, size, w - 4).length === n) w -= 4;
  return greedy(f, s, size, w);
}
function greedy(f, s, size, max) {
  const lines = [];
  let line = '';
  for (const word of s.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && width(f, next, size) > max) { lines.push(line); line = word; } else line = next;
  }
  return [...lines, line];
}
// The tag of a project that isn't finished.
function wip(x, y, size) {
  const w = width(F.semi, 'WIP', size), px = size * 0.6, h = size * 1.6;
  return `<rect x="${x}" y="${y - size * 1.16}" width="${w + 2 * px}" height="${h}" rx="${h / 2}" fill="none" stroke="${C.ember}" stroke-width="${size / 9}"/>${text(F.semi, 'WIP', x + px, y, size, C.ember)}`;
}

/* ------------------------------------------------------------------ scene */

// Othervisor has no screenshot yet: its own mark, a headset with the sun coming up under it.
const othervisorArt = () => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800"><defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0A1D25"/><stop offset=".6" stop-color="#1C4048"/><stop offset="1" stop-color="#8A4B3A"/></linearGradient>
  <radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="640" cy="560" r="620"><stop offset="0" stop-color="#FFB07F" stop-opacity=".85"/><stop offset=".35" stop-color="#F1784A" stop-opacity=".34"/><stop offset="1" stop-color="#F1784A" stop-opacity="0"/></radialGradient>
  <linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F4FAFA"/><stop offset=".6" stop-color="#DCE8EA"/><stop offset="1" stop-color="#FFC9A6"/></linearGradient>
  <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#FFD0A8"/><stop offset="1" stop-color="#F1784A"/></linearGradient></defs>
  <rect width="1280" height="800" fill="url(#sky)"/><rect width="1280" height="800" fill="url(#glow)"/>
  <g transform="translate(640 330) scale(13) translate(-32 -33)"><path d="M10 25C3 24-6 22-20 21v17c14-1 23-2 30-3zM54 25c7-1 16-3 30-4v17c-14-1-23-2-30-3z" fill="#16323A"/><path d="M10 25C3 24-6 22-20 21v1.200c14 1 23 3 30 4zM54 25c7-1 16-3 30-4v1.200c-14 1-23 3-30 4z" fill="#3E6A73"/><path d="M18 19h28a9 9 0 0 1 9 9v8a9 9 0 0 1-9 9h-2.2A12.500 12.500 0 0 0 20.200 45H18a9 9 0 0 1-9-9v-8a9 9 0 0 1 9-9z" fill="url(#body)"/><g fill="#12262D"><circle cx="15.500" cy="24.500" r="1.500"/><circle cx="48.500" cy="24.500" r="1.500"/><circle cx="14.500" cy="38.500" r="1.500"/><circle cx="49.500" cy="38.500" r="1.500"/></g><circle cx="32" cy="48.500" r="7.500" fill="url(#sun)"/></g></svg>`);

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const noise = (x) => { const i = Math.floor(x); return hash(i) + (hash(i + 1) - hash(i)) * smooth(0, 1, x - i); };

// The picture around a hole of radius R centred on (cx, cy): close to the edge it is squeezed and
// curves along it, then comes the ring of gas, then nothing. `heat` goes from 0 (ember) to 1 (white
// hot) along the ring, as in the header. `k` scales the ring.
async function scene(p, W, H, { pic: [px, py, scale], cx, cy, R, k, heat }) {
  const S = 2, w = W * S, h = H * S;
  const { data, info } = await sharp(p.shot ? path.join(SHOTS, p.shot) : othervisorArt()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  // Sampled from a copy already at the final scale, so small text doesn't alias.
  const f = scale * S, sw = Math.round(info.width * f), sh = Math.round(info.height * f);
  const src = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).resize(sw, sh, { fit: 'fill' }).raw().toBuffer();
  const out = Buffer.alloc(w * h * 3), shadow = [3, 4, 7];
  const squeeze = 46 * k, reach = 13 * k;
  for (let Y = 0; Y < h; Y++) for (let X = 0; X < w; X++) {
    const x = (X + 0.5) / S, y = (Y + 0.5) / S, dx = x - cx, dy = y - cy, b = Math.hypot(dx, dy), d = (b - R) / k;
    const hot = heat(x), o = (Y * w + X) * 3;
    const inside = smooth(-0.8, 0.8, d);
    let c = [0, 0, 0];
    if (inside > 0) {
      const m = (b - squeeze * Math.exp(-Math.max(0, b - R) / reach)) / b;
      const u = Math.min(sw - 1.001, Math.max(0, (cx + dx * m - px) * S)), v = Math.min(sh - 1.001, Math.max(0, (cy + dy * m - py) * S));
      const i = u | 0, j = v | 0, a = u - i, e = v - j, q = (j * sw + i) * 3, n = q + sw * 3;
      const shade = inside * (0.25 + 0.75 * smooth(2, 34, d));
      for (let t = 0; t < 3; t++) c[t] = shade * (((src[q + t] * (1 - a) + src[q + 3 + t] * a) * (1 - e) + (src[n + t] * (1 - a) + src[n + 3 + t] * a) * e) / 255) ** 2.2;
    }
    // Fine lines of gas just outside the edge, the bright edge itself, and the light it spills.
    const along = Math.atan2(dy, dx) * R / (90 * k);
    const lines = 0.35 + 1.1 * noise(d * 1.5 + 40) * noise(d * 0.55 + along * 0.35 + 9);
    const gas = smooth(0, 2, d) * (1 - smooth(3, 15, d)) * lines;
    const rim = Math.exp(-((d - 0.6) ** 2) / 1.1);
    const spill = d > 0 ? 0.2 * Math.exp(-d / 13) + 0.04 * Math.exp(-d / 48) : 0.05 * Math.exp(d / 9);
    const power = 0.4 + 1.5 * hot;
    const light = (1.5 * gas + 1.6 * rim + spill) * power;
    const tint = [1, 0.3 + 0.55 * hot, 0.06 + 0.72 * hot ** 1.3];
    for (let t = 0; t < 3; t++) out[o + t] = Math.min(255, Math.max(shadow[t], 255 * (1 - (1 - Math.min(1, c[t])) * Math.exp(-light * tint[t])) ** (1 / 2.2)));
  }
  return sharp(out, { raw: { width: w, height: h, channels: 3 } });
}

/* ------------------------------------------------------------------ cards */

async function stars(repo) {
  const headers = { 'User-Agent': 'bps2414-profile', ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) };
  try {
    const r = await fetch(`https://api.github.com/repos/bps2414/${repo}`, { headers });
    return r.ok ? (await r.json()).stargazers_count : null;
  } catch { return null; }
}
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : `${n}`);

// Two cards share one hole: the edge rises across the left card and falls across the right one.
async function card(p, right, count) {
  const W = 412, H = 312, GAP = 5, TOP = 168, SAG = 42, half = W + GAP / 2;
  const R = (half ** 2 + SAG ** 2) / (2 * SAG), cx = right ? -GAP / 2 : W + GAP / 2;
  const scale = W / p.card[2];
  const img = await scene(p, W, H, { pic: [-p.card[0] * scale, -p.card[1] * scale, scale], cx, cy: TOP + R, R, k: 1, heat: (x) => 0.12 + 0.88 * smooth(0, 1, (x - cx + half) / (2 * half)) });
  const uri = `data:image/jpeg;base64,${(await img.jpeg({ quality: 84, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer()).toString('base64')}`;
  const pad = 22, y = 250, shown = count !== null && count >= 10;
  let meta = text(F.medium, p.lang, W - pad, y, 14, C.dim, 'end');
  if (shown) {
    // The font has no star, so it is drawn: five points, left of the count.
    const x = W - pad - width(F.medium, p.lang, 14) - 16 - width(F.medium, fmt(count), 14), sx = x - 11;
    const pts = Array.from({ length: 10 }, (_, i) => { const a = (Math.PI / 5) * i - Math.PI / 2, r = i % 2 ? 2.7 : 6.4; return `${(sx + r * Math.cos(a)).toFixed(1)} ${(y - 5 + r * Math.sin(a)).toFixed(1)}`; });
    meta += `<path fill="${C.ember}" d="M${pts.join('L')}z"/>${text(F.medium, fmt(count), x, y, 14, C.text)}`;
  }
  const name = text(F.semi, p.name, pad, y, 25, C.text) + (p.wip ? wip(pad + width(F.semi, p.name, 25) + 12, y - 3, 11) : '');
  const desc = wrap(F.regular, p.desc, 15.5, W - 2 * pad).map((l, i) => text(F.regular, l, pad, y + 25 + i * 20, 15.5, C.soft)).join('');
  const label = `${p.name}${p.wip ? ' (work in progress)' : ''}: ${p.desc}.${shown ? ` ${count} stars.` : ''}`;
  fs.writeFileSync(path.join(OUT, `card-${p.id}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}"><defs><clipPath id="c"><rect width="${W}" height="${H}" rx="14"/></clipPath></defs><g clip-path="url(#c)"><image width="${W}" height="${H}" href="${uri}"/>${name}${meta}${desc}</g></svg>`);
}

/* ------------------------------------------------------------------ social previews and banners */

// The hole at the left with the text inside, the screenshot curving around it at the right.
async function poster(p, H, file) {
  const W = 1280, big = H === 640;
  const R = big ? 600 : 520, cx = big ? 40 : 110, cy = H / 2, k = big ? 2.2 : 1.6;
  const left = big ? 680 : 668, scale = big ? H / p.wide[2] : (W - left) / p.card[2];
  const crop = big ? p.wide : p.card;
  const img = await scene(p, W, H, { pic: [left - crop[0] * scale, -crop[1] * scale, scale], cx, cy, R, k, heat: (x) => 0.25 + 0.7 * smooth(cx + R * 0.82, cx + R, x) });
  const pad = big ? 72 : 48, max = big ? 470 : 500;
  const size = Math.min(big ? 92 : 62, max / width(F.bold, p.name, 1)), ds = big ? 33 : 23, us = big ? 21 : 16;
  const lines = wrap(F.regular, p.desc, ds, max);
  const y = cy - (lines.length * ds * 1.3 + ds * 0.7) / 2 + size * 0.3;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}">${p.wip ? wip(pad, y - size * 1.2, big ? 21 : 15) : ''}${text(F.bold, p.name, pad - size * 0.05, y, size, C.text)}${lines.map((l, i) => text(F.regular, l, pad, y + ds * (1.65 + i * 1.3), ds, C.soft)).join('')}${text(F.medium, `github.com/bps2414/${p.repo}`, pad, y + ds * (1.65 + lines.length * 1.3) + us * 0.9, us, C.dim)}</svg>`;
  const full = await sharp(await img.composite([{ input: Buffer.from(svg) }]).png().toBuffer()).resize(W, H).png({ compressionLevel: 9 }).toBuffer();
  fs.mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  fs.writeFileSync(path.join(OUT, file), full);
}

for (const [i, p] of PROJECTS.entries()) {
  await card(p, i % 2 === 1, await stars(p.repo));
  await poster(p, 640, `social/${p.id}.png`);
  if (['memcard', 'visor'].includes(p.id)) await poster(p, 320, `banner/${p.id}.png`);
}
for (const f of fs.readdirSync(OUT, { recursive: true }).filter((n) => /\.\w+$/.test(n))) console.log(f.padEnd(24), `${(fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0)} KB`);
