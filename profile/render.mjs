// Dessine chaque carte du profil en SVG animé (clair et sombre) dans profile/cards/,
// puis écrit README.md et une page d'aperçu locale (profile/preview.html).
// Seul fichier à modifier pour changer le contenu : profile/config.json.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as si from 'simple-icons';

const require = createRequire(import.meta.url);
const ROOT = new URL('../', import.meta.url);
const config = JSON.parse(await readFile(new URL('profile/config.json', ROOT), 'utf8'));

// ---------- Données : réelles si fetch.mjs les a récupérées, sinon exemple étiqueté ----------
let data;
let sample = false;
try {
  await access(new URL('profile/data/github.json', ROOT));
  data = JSON.parse(await readFile(new URL('profile/data/github.json', ROOT), 'utf8'));
} catch {
  sample = true;
  data = sampleData();
}

// ---------- Couleurs de la marque (nuit #000319, bleu #0090ff, gris #a9b3c9) ----------
const THEMES = {
  light: {
    card: '#f6f9fd', border: '#d5e0ef', text: '#000319', sec: '#4a5670', accent: '#0072d6',
    sq: ['#e4ecf6', '#b5d6fa', '#62b2ff', '#0090ff', '#0059b3'],
    face: ['#dbe9f9', '#b3d3f6', '#7fb6f0', '#3d92e8', '#0a6fd6', '#0050a3', '#002b5e'],
    faceEmpty: '#eaf0f8', glow: '#000319',
    langs: ['#0090ff', '#004f9e', '#62b2ff', '#002b5e', '#3a5bd9', '#8b96ad'],
  },
  dark: {
    card: '#0b1022', border: '#1c2647', text: '#f2f5fb', sec: '#a9b3c9', accent: '#3aa8ff',
    sq: ['#141d3a', '#0a2d5e', '#0757a8', '#0090ff', '#5cc2ff'],
    face: ['#0b2147', '#0d3570', '#0b4f9e', '#0a6fd6', '#2f97f2', '#7cc0ff', '#cfe8ff'],
    faceEmpty: '#10182f', glow: '#e8f4ff',
    langs: ['#0090ff', '#5cc2ff', '#0757a8', '#9ad7ff', '#5b7cf0', '#a9b3c9'],
  },
};
const T = 12; // durée d'une boucle (s) : construire, tenir, effacer, reconstruire

// ---------- Outils ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (n) => Math.round(n * 10) / 10;
function rng(seed) {
  let a = [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function wrap(text, max) {
  const lines = []; let line = '';
  for (const w of text.split(' ')) {
    if ((line + ' ' + w).trim().length > max && line) { lines.push(line); line = w; } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}
const fmtNum = (n) => n.toLocaleString('fr-FR').replace(/\u202f/g, ' ');
const fmtDay = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const FONT400 = await readFile(require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'));
const FONT700 = await readFile(require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'));
async function fontCss(text) {
  const chars = [...new Set(text + ' 0123456789')].join('');
  const [a, b] = await Promise.all([
    subsetFont(FONT400, chars, { targetFormat: 'woff2' }),
    subsetFont(FONT700, chars, { targetFormat: 'woff2' }),
  ]);
  return `@font-face{font-family:JB;font-weight:400;src:url(data:font/woff2;base64,${a.toString('base64')}) format('woff2')}` +
    `@font-face{font-family:JB;font-weight:700;src:url(data:font/woff2;base64,${b.toString('base64')}) format('woff2')}`;
}

// Classes de délai partagées : .d0 … .dN (pas de 0,05 s)
function delayCss(max) {
  let css = '';
  for (let i = 0; i <= max; i++) css += `.d${i}{animation-delay:${r1(i * 0.05)}s}`;
  return css;
}
const dl = (seconds) => `d${Math.max(0, Math.round(seconds / 0.05))}`;

const BASE_CSS = (th) => `
text{font-family:JB,ui-monospace,monospace;fill:${th.text}}
.s{fill:${th.sec}}.a{fill:${th.accent}}.b{font-weight:700}
.p,.f,.fl,.dr{transform-box:fill-box;transform-origin:center;animation-duration:${T}s;animation-timing-function:ease-out;animation-iteration-count:infinite;animation-fill-mode:both}
.p{animation-name:pop}.f{animation-name:fade}.fl{animation-name:flip}.dr{animation-name:drop}
@keyframes pop{0%{opacity:0;transform:scale(.2)}4%{opacity:1;transform:scale(1)}88%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(.2)}}
@keyframes fade{0%{opacity:0}5%{opacity:1}88%{opacity:1}93%,100%{opacity:0}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}5%{opacity:1;transform:scaleX(1)}88%{opacity:1;transform:scaleX(1)}93%,100%{opacity:0;transform:scaleX(0)}}
@keyframes drop{0%{opacity:0;transform:translateY(-90px)}5%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(0)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;

async function svg(w, h, th, body, text, css = '', maxDelay = 160) {
  const label = sample ? `<text x="${w - 24}" y="30" text-anchor="end" font-size="13" class="s">Données d'exemple</text>` : '';
  const fonts = await fontCss(text + (sample ? "Données d'exemple" : ''));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<style>${fonts}${BASE_CSS(th)}${delayCss(maxDelay)}${css}</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="14" fill="${th.card}" stroke="${th.border}" stroke-width="2"/>
${body}${label}</svg>`;
}
function title(name, note, th) {
  return `<rect x="32" y="27" width="12" height="12" rx="3" fill="${th.sq[3]}"/>` +
    `<text x="54" y="39" font-size="18" class="b">${esc(name)}</text>` +
    (note ? `<text x="${54 + name.length * 10.8 + 14}" y="39" font-size="15" class="s">${esc(note)}</text>` : '');
}

// ---------- Police 5x7 pour le nom ----------
const GLYPHS = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01111 10000 10000 10000 10000 10000 01111', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01111 10000 10000 10011 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '11111 00100 00100 00100 00100 00100 11111', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  ' ': '00000 00000 00000 00000 00000 00000 00000',
};

// ---------- Photo en 40x40 carrés ----------
async function facePixels() {
  const { left, top, size } = config.photoCrop;
  const N = 40;
  const raw = await sharp(fileURLToPath(new URL(config.photo, ROOT)))
    .extract({ left, top, width: size, height: size }).resize(N, N, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
  const px = [];
  for (let i = 0; i < N * N; i++) {
    const [r, g, b] = [raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]];
    px.push({ lum: 0.2126 * r + 0.7152 * g + 0.0722 * b, sat: Math.max(r, g, b) - Math.min(r, g, b) });
  }
  // Fond : pixels clairs et peu saturés reliés au bord de l'image
  const bg = new Array(N * N).fill(false);
  const isBg = (i) => px[i].lum > 140 && px[i].sat < 30;
  const stack = [];
  for (let i = 0; i < N; i++) for (const j of [i, (N - 1) * N + i, i * N, i * N + N - 1]) if (isBg(j) && !bg[j]) { bg[j] = true; stack.push(j); }
  while (stack.length) {
    const j = stack.pop(); const x = j % N, y = (j / N) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const k = ny * N + nx; if (!bg[k] && isBg(k)) { bg[k] = true; stack.push(k); }
    }
  }
  // Halo : pixels clairs au contact du fond, rattachés au fond (deux passes)
  for (let pass = 0; pass < 2; pass++) {
    const add = [];
    for (let k = 0; k < N * N; k++) {
      if (bg[k] || !(px[k].lum > 135 && px[k].sat < 40)) continue;
      const x = k % N, y = (k / N) | 0;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const nx = x + dx, ny = y + dy; return nx >= 0 && ny >= 0 && nx < N && ny < N && bg[ny * N + nx]; })) add.push(k);
    }
    add.forEach((k) => { bg[k] = true; });
  }
  const lums = px.filter((_, i) => !bg[i]).map((p) => p.lum).sort((a, b) => a - b);
  const lo = lums[Math.floor(lums.length * 0.03)], hi = lums[Math.floor(lums.length * 0.97)];
  return px.map((p, i) => (bg[i] ? -1 : Math.round((1 - Math.min(1, Math.max(0, (p.lum - lo) / (hi - lo)))) * 6)));
}

// ---------- Cartes ----------
async function header(th, mode, face) {
  const W = 1280, H = 420, N = 40, cell = 9, ox = 36, oy = 30;
  let body = '';
  face.forEach((dark, i) => {
    const x = i % N, y = (i / N) | 0;
    const fill = dark < 0 ? th.faceEmpty : th.face[mode === 'light' ? dark : 6 - dark];
    body += `<rect class="p ${dl((x + y) * 0.035)}" x="${ox + x * cell}" y="${oy + y * cell}" width="7.4" height="7.4" rx="1.6" fill="${fill}"/>`;
  });
  // Nom en carrés
  const name = config.headerName.toUpperCase().slice(0, 8);
  const cols = name.length * 6 - 1 + 8, rows = 11;
  const gx = 470, gw = W - gx - 40, c = Math.min(19, Math.floor(gw / cols)), gy = 46;
  const on = new Set();
  [...name].forEach((ch, li) => (GLYPHS[ch] ?? GLYPHS[' ']).split(' ').forEach((row, ry) =>
    [...row].forEach((bit, rx) => { if (bit === '1') on.add(`${4 + li * 6 + rx},${2 + ry}`); })));
  const rand = rng(config.username);
  let noise = '';
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    const lit = on.has(`${x},${y}`);
    const X = gx + x * c, Y = gy + y * c, s = c - 4;
    body += `<rect class="${lit ? `n ${dl(x * 0.04)}` : ''}" x="${X}" y="${Y}" width="${s}" height="${s}" rx="3" fill="${lit ? th.sq[4] : th.sq[0]}"/>`;
    const lvl = Math.floor(rand() * 5);
    if (!lit && lvl > 0) noise += `<rect class="g ${dl(x * 0.02)}" x="${X}" y="${Y}" width="${s}" height="${s}" rx="3" fill="${th.sq[lvl]}"/>`;
  }
  body += noise;
  body += `<defs><linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="${th.glow}" stop-opacity="0"/><stop offset=".5" stop-color="${th.glow}" stop-opacity=".35"/><stop offset="1" stop-color="${th.glow}" stop-opacity="0"/></linearGradient>` +
    `<clipPath id="gc"><rect x="${gx}" y="${gy}" width="${cols * c}" height="${rows * c}"/></clipPath></defs>` +
    `<g clip-path="url(#gc)"><rect class="sweep" x="${gx - 160}" y="${gy}" width="160" height="${rows * c}" fill="url(#sw)"/></g>`;
  const roleLines = wrap(config.role, Math.floor(gw / (19 * 0.6)));
  let ty = gy + rows * c + 48;
  for (const l of roleLines) { body += `<text class="f d30" x="${gx}" y="${ty}" font-size="19">${esc(l)}</text>`; ty += 30; }
  body += `<rect class="p d34" x="${gx}" y="${ty - 4}" width="11" height="11" rx="2.5" fill="${th.sq[3]}"/>` +
    `<text class="f d34 s" x="${gx + 22}" y="${ty + 6}" font-size="16">${esc(config.location)}</text>`;
  const css = `.n{animation:on ${T}s linear infinite both}.g{opacity:0;animation:noise ${T}s linear infinite both}
.sweep{opacity:0;animation:sweep ${T}s ease-in-out infinite both}
@keyframes on{0%,26%{fill:${th.sq[0]}}31%,90%{fill:${th.sq[4]}}95%,100%{fill:${th.sq[0]}}}
@keyframes noise{0%,22%{opacity:1}30%,93%{opacity:0}98%,100%{opacity:1}}
@keyframes sweep{0%,34%{opacity:0;transform:translateX(0)}36%{opacity:1}50%{opacity:1;transform:translateX(${cols * c + 160}px)}52%,100%{opacity:0;transform:translateX(${cols * c + 160}px)}}`;
  return svg(W, H, th, body, config.role + config.location, css);
}

async function about(th) {
  const W = 1280, rows = config.about, H = 96 + rows.length * 54;
  let body = title('about', 'git log --graph', th);
  const x0 = 58, y0 = 100, step = 54, size = 17, cw = size * 0.6;
  const len = (rows.length - 1) * step;
  body += `<line class="branch" x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 + len}" stroke="${th.sq[3]}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${len}" />`;
  let text = 'aboutgit log --graph(HEAD -> main)';
  rows.forEach((r, i) => {
    const y = y0 + i * step, d = dl(0.4 + i * 0.5);
    const hash = createHash('sha1').update(r.message).digest('hex').slice(0, 7);
    text += hash + r.message + r.date;
    body += `<circle class="p ${d}" cx="${x0}" cy="${y}" r="8" fill="${th.card}" stroke="${th.sq[3]}" stroke-width="3"/>`;
    let x = 92;
    body += `<g class="f ${d}"><text x="${x}" y="${y + 6}" font-size="${size}" class="a">${hash}</text>`;
    x += 8 * cw;
    if (i === 0) { body += `<text x="${x}" y="${y + 6}" font-size="${size}" class="a b">(HEAD -&gt; main)</text>`; x += 15 * cw; }
    body += `<text x="${x}" y="${y + 6}" font-size="${size}">${esc(r.message)}</text>` +
      `<text x="${W - 36}" y="${y + 6}" font-size="15" text-anchor="end" class="s">${esc(r.date)}</text></g>`;
  });
  const css = `.branch{animation:draw ${T}s ease-out infinite both}
@keyframes draw{0%,3%{stroke-dashoffset:${len}}${Math.round(((rows.length - 1) * 0.5 + 0.4) / T * 100)}%,90%{stroke-dashoffset:0}95%,100%{stroke-dashoffset:${len}}}`;
  return svg(W, H, th, body, text, css);
}

const ICONS = {
  Vue: 'siVuedotjs', TypeScript: 'siTypescript', JavaScript: 'siJavascript', 'Tailwind CSS': 'siTailwindcss', GSAP: 'siGsap',
  'Three.js': 'siThreedotjs', Astro: 'siAstro', Vite: 'siVite', Flutter: 'siFlutter', Dart: 'siDart', Laravel: 'siLaravel',
  PHP: 'siPhp', Python: 'siPython', 'Node.js': 'siNodedotjs', Git: 'siGit', Figma: 'siFigma', React: 'siReact',
};
function lineIcon(th) {
  return `<rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="${th.text}" stroke-width="2"/><path d="M8 12h8M12 8v8" stroke="${th.text}" stroke-width="2"/>`;
}
async function stack(th) {
  const W = 1280, per = 8, gap = 12, tw = (W - 72 - gap * (per - 1)) / per, thh = 128;
  const rowsN = Math.ceil(config.stack.length / per), H = 70 + rowsN * (thh + gap) + 22;
  let body = title('stack', `${config.stack.length} outils`, th);
  config.stack.forEach((name, i) => {
    const x = 36 + (i % per) * (tw + gap), y = 68 + Math.floor(i / per) * (thh + gap);
    const ic = si[ICONS[name]];
    const icon = ic ? `<path d="${ic.path}" fill="${th.text}"/>` : lineIcon(th);
    body += `<g class="fl ${dl(i * 0.18)}"><rect x="${r1(x)}" y="${y}" width="${r1(tw)}" height="${thh}" rx="12" fill="${th.sq[0]}" stroke="${th.border}"/>` +
      `<g transform="translate(${r1(x + tw / 2 - 22)} ${y + 22}) scale(1.8333)">${icon}</g>` +
      `<text x="${r1(x + tw / 2)}" y="${y + 104}" font-size="14" text-anchor="middle">${esc(name)}</text></g>`;
  });
  return svg(W, H, th, body, 'stack outils' + config.stack.join(''));
}

async function stats(th) {
  const W = 630, H = 360, s = data.stats;
  const items = [['commits', s.commits], ['PR', s.pullRequests], ['issues', s.issues], ['étoiles', s.stars], ['dépôts', s.repos]];
  let body = title('stats', '12 derniers mois', th), text = 'stats12 derniers mois';
  const colW = (W - 60) / items.length, base = 300, bh = 13, bg = 4;
  items.forEach(([label, v], c) => {
    const n = v > 0 ? Math.min(12, Math.max(1, Math.round(Math.log10(v + 1) * 4))) : 0;
    const cx = 30 + c * colW + colW / 2, bw = 58;
    for (let b = 0; b < Math.max(n, 1); b++) {
      const y = base - (b + 1) * (bh + bg);
      const fill = n === 0 ? 'none' : th.sq[1 + Math.min(3, Math.floor((b / Math.max(n - 1, 1)) * 3))];
      body += `<rect class="${n ? 'dr' : 'f'} ${dl(c * 0.35 + b * 0.09)}" x="${r1(cx - bw / 2)}" y="${y}" width="${bw}" height="${bh}" rx="3" fill="${fill}" ${n ? '' : `stroke="${th.border}" stroke-width="2"`}/>`;
    }
    const top = base - Math.max(n, 1) * (bh + bg) - 14;
    body += `<text class="f ${dl(c * 0.35 + n * 0.09 + 0.2)} b" x="${r1(cx)}" y="${top}" font-size="22" text-anchor="middle">${fmtNum(v)}</text>` +
      `<text x="${r1(cx)}" y="${base + 30}" font-size="14" text-anchor="middle" class="s">${label}</text>`;
    text += label + fmtNum(v);
  });
  return svg(W, H, th, body, text);
}

async function languages(th) {
  const W = 630, H = 360;
  const entries = Object.entries(data.languages).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
  const top = entries.slice(0, 5).map(([n, v]) => [n, (v / total) * 100]);
  const rest = 100 - top.reduce((s, [, p]) => s + p, 0);
  if (rest > 0.5) top.push(['Autres', rest]);
  // Répartit 100 carrés au plus fort reste
  const floors = top.map(([, p]) => Math.floor(p));
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  top.map(([, p], i) => [p - floors[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { floors[i]++; left--; } });
  let body = title('langages', 'dépôts publics', th), text = 'langagesdépôts publics';
  const cell = 22, gap = 5, ox = 36, oy = 70;
  let k = 0;
  floors.forEach((count, li) => {
    for (let j = 0; j < count; j++, k++) {
      const x = ox + (k % 10) * (cell + gap), y = oy + Math.floor(k / 10) * (cell + gap);
      body += `<rect class="p ${dl(k * 0.03)}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="4" fill="${th.langs[li]}"/>`;
    }
  });
  top.forEach(([n, p], li) => {
    const y = 92 + li * 40, pct = `${floors[li]} %`;
    body += `<g class="f ${dl(0.5 + li * 0.25)}"><rect x="340" y="${y - 14}" width="16" height="16" rx="4" fill="${th.langs[li]}"/>` +
      `<text x="368" y="${y}" font-size="16">${esc(n)}</text><text x="${W - 32}" y="${y}" font-size="16" text-anchor="end" class="s">${pct}</text></g>`;
    text += n + pct;
  });
  return svg(W, H, th, body, text);
}

function streaks(days) {
  let longest = { len: 0, start: null, end: null }, run = 0, start = null;
  days.forEach((d) => {
    if (d.count > 0) { if (run === 0) start = d.date; run++; if (run > longest.len) longest = { len: run, start, end: d.date }; } else run = 0;
  });
  let i = days.length - 1, current = 0;
  if (i >= 0 && days[i].count === 0) i--; // aujourd'hui n'est peut-être pas fini
  let curStart = null;
  for (; i >= 0 && days[i].count > 0; i--) { current++; curStart = days[i].date; }
  return { longest, current, curStart };
}
async function streak(th) {
  const W = 1280, H = 300, days = data.calendar.days;
  const { longest, current, curStart } = streaks(days);
  let body = title('contributions', '12 derniers mois', th);
  const cell = 13, pitch = 16, ox = 36, oy = 70;
  const firstDow = new Date(days[0].date + 'T12:00:00Z').getUTCDay();
  const inLongest = (d) => longest.len > 0 && d.date >= longest.start && d.date <= longest.end;
  let glow = '', gi = 0;
  const step = longest.len ? Math.min(0.15, 5 / longest.len) : 0;
  days.forEach((d, idx) => {
    const pos = idx + firstDow, col = Math.floor(pos / 7), row = pos % 7;
    const x = ox + col * pitch, y = oy + row * pitch;
    body += `<rect class="p ${dl(col * 0.025)}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${th.sq[d.level]}"/>`;
    if (inLongest(d)) glow += `<rect class="p ${dl(1.6 + gi++ * step)}" x="${x - 1.5}" y="${y - 1.5}" width="${cell + 3}" height="${cell + 3}" rx="4" fill="none" stroke="${th.glow}" stroke-width="2.5"/>`;
  });
  body += glow;
  const px = 920;
  const longTxt = longest.len ? `${longest.len} jour${longest.len > 1 ? 's' : ''}` : '0 jour';
  const longDates = longest.len ? (longest.start === longest.end ? fmtDay(longest.start) : `${fmtDay(longest.start)} – ${fmtDay(longest.end)}`) : '';
  const curTxt = `${current} jour${current > 1 ? 's' : ''}`;
  const curDates = current ? `depuis le ${fmtDay(curStart)}` : 'reprend demain';
  const blocks = [
    ['contributions', fmtNum(data.calendar.total), 'sur 12 mois'],
    ['série en cours', curTxt, curDates],
    ['plus longue série', longTxt, longDates],
  ];
  let text = 'contributions12 derniers mois';
  blocks.forEach(([l, v, sub], i) => {
    const y = 96 + i * 66;
    body += `<g class="f ${dl(1 + i * 0.3)}"><text x="${px}" y="${y}" font-size="14" class="s">${l}</text>` +
      `<text x="${px}" y="${y + 28}" font-size="24" class="b">${esc(v)}</text>` +
      `<text x="${px + 10 + String(v).length * 14.4 + 6}" y="${y + 27}" font-size="14" class="s">${esc(sub)}</text></g>`;
    text += l + v + sub;
  });
  return svg(W, H, th, body, text, '', 200);
}

async function projectsHead(th) {
  const body = title('projets', `${config.projects.length} dépôts à voir`, th);
  return svg(1280, 66, th, body.replace(/y="27"/, 'y="22"').replace(/y="39"/g, 'y="34"'), `projets${config.projects.length} dépôts à voir`);
}
const LANG_COLORS = { TypeScript: '#3178c6', JavaScript: '#f1e05a', Python: '#3572A5', Dart: '#00B4AB', Vue: '#41b883', PHP: '#4F5D95', HTML: '#e34c26' };
async function project(th, p, i) {
  const W = 630, H = 200;
  let body = `<g class="f ${dl(i * 0.2)}">`;
  body += `<rect x="30" y="34" width="14" height="14" rx="3.5" fill="${th.sq[3]}"/><text x="56" y="47" font-size="22" class="b">${esc(p.name)}</text>`;
  wrap(p.description, 52).slice(0, 2).forEach((l, k) => { body += `<text x="30" y="${88 + k * 26}" font-size="16" class="s">${esc(l)}</text>`; });
  body += `<circle cx="38" cy="157" r="7" fill="${LANG_COLORS[p.language] ?? th.sq[3]}"/><text x="52" y="162" font-size="14">${esc(p.language)}</text>`;
  let tx = 52 + p.language.length * 8.4 + 22;
  for (const t of p.tags) {
    const w = t.length * 7.8 + 20;
    body += `<rect x="${r1(tx)}" y="143" width="${r1(w)}" height="26" rx="13" fill="${th.sq[0]}" stroke="${th.border}"/><text x="${r1(tx + w / 2)}" y="161" font-size="13" text-anchor="middle">${esc(t)}</text>`;
    tx += w + 8;
  }
  body += '</g>';
  return svg(W, H, th, body, p.name + p.description + p.language + p.tags.join(''));
}
function linkIcon(kind, th) {
  if (kind === 'globe') return `<circle cx="12" cy="12" r="9.5" fill="none" stroke="${th.text}" stroke-width="2"/><ellipse cx="12" cy="12" rx="4" ry="9.5" fill="none" stroke="${th.text}" stroke-width="1.8"/><path d="M2.5 12h19" stroke="${th.text}" stroke-width="1.8"/>`;
  if (kind === 'linkedin') return `<rect x="1" y="1" width="22" height="22" rx="4" fill="${th.text}"/><text x="12" y="17.5" font-size="14" text-anchor="middle" class="b" style="fill:${th.card}">in</text>`;
  const ic = si[kind === 'instagram' ? 'siInstagram' : 'siGithub'];
  return `<path d="${ic.path}" fill="${th.text}"/>`;
}
async function link(th, l, i) {
  const W = 300, H = 76;
  const body = `<g class="p ${dl(i * 0.2)}"><g transform="translate(26 26)">${linkIcon(l.icon, th)}</g>` +
    `<text x="68" y="44" font-size="17" class="b">${esc(l.label)}</text></g>`;
  return svg(W, H, th, body, l.label + 'in');
}
async function footer(th) {
  const W = 1280, H = 170, cmd = '$ git push origin main', cw = 18 * 0.6;
  let body = '';
  [...cmd].forEach((ch, i) => { if (ch !== ' ') body += `<text class="f ${dl(i * 0.05)} ${i < 2 ? 'a' : ''}" x="${36 + i * cw}" y="52" font-size="18">${esc(ch)}</text>`; });
  const n = 48, sw = (W - 72 - (n - 1) * 4) / n;
  for (let i = 0; i < n; i++) body += `<rect class="p ${dl(1.3 + i * 0.05)}" x="${r1(36 + i * (sw + 4))}" y="76" width="${r1(sw)}" height="20" rx="3" fill="${th.sq[1 + Math.floor((i / n) * 4)]}"/>`;
  body += `<text class="f ${dl(4)} s" x="36" y="134" font-size="16">Everything up-to-date</text>`;
  return svg(W, H, th, body, cmd + 'Everything up-to-date');
}

// ---------- Écriture ----------
const cardsDir = new URL('profile/cards/', ROOT);
await mkdir(cardsDir, { recursive: true });
const face = await facePixels();
const files = [];
async function both(name, make) {
  for (const mode of ['light', 'dark']) {
    const out = await make(THEMES[mode], mode);
    await writeFile(new URL(`${name}-${mode}.svg`, cardsDir), out.replace(/ class=""/g, ''));
  }
  files.push(name);
}
await both('header', (th, m) => header(th, m, face));
await both('about', about);
await both('stack', stack);
await both('stats', stats);
await both('languages', languages);
await both('streak', streak);
await both('projects', projectsHead);
for (const [i, p] of config.projects.entries()) await both(`project-${i + 1}`, (th) => project(th, p, i));
for (const [i, l] of config.links.entries()) await both(`link-${i + 1}`, (th) => link(th, l, i));
await both('footer', footer);

const pic = (name, alt, width) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
const s = data.stats;
const repoUrl = (r) => `https://github.com/${config.username}/${r}`;
const readme = `<!-- Généré par profile/render.mjs. Pour changer le contenu, modifier profile/config.json. -->
<p align="center">
${pic('header', `${config.headerName} : ${config.role}. ${config.location}.`, '100%')}
</p>
<p align="center">
${pic('about', 'À propos : ' + config.about.map((a) => `${a.message} (${a.date})`).join(' ; '), '100%')}
</p>
<p align="center">
${pic('stack', 'Outils : ' + config.stack.join(', '), '100%')}
</p>
<p align="center">
${pic('stats', `Statistiques : ${s.commits} commits sur 12 mois, ${s.pullRequests} pull requests, ${s.issues} issues, ${s.stars} étoiles, ${s.repos} dépôts publics`, '49%')}
${pic('languages', 'Langages les plus utilisés dans les dépôts publics', '49%')}
</p>
<p align="center">
${pic('streak', `${data.calendar.total} contributions sur les 12 derniers mois`, '100%')}
</p>
<p align="center">
${pic('projects', 'Projets', '100%')}
</p>
<p align="center">
${config.projects.map((p, i) => `<a href="${repoUrl(p.repo)}">${pic(`project-${i + 1}`, `${p.name} : ${p.description}`, '49%')}</a>`).join('\n')}
</p>
<p align="center">
${config.links.map((l, i) => `<a href="${l.url}">${pic(`link-${i + 1}`, l.label, '23%')}</a>`).join('\n')}
</p>
<p align="center">
${pic('footer', 'git push origin main : Everything up-to-date', '100%')}
</p>
`;
await writeFile(new URL('README.md', ROOT), readme);

// Aperçu local, à la largeur d'un README GitHub (830 px)
const col = (mode, bg) => `<section style="background:${bg};padding:24px;width:830px">` +
  readme.replace(/<!--.*?-->/, '').replace(/<source[^>]+>/g, '').replace(/-light\.svg/g, `-${mode}.svg`).replace(/profile\/cards\//g, 'cards/') + '</section>';
await writeFile(new URL('profile/preview.html', ROOT), `<!doctype html><meta charset="utf-8"><title>Aperçu du profil</title>
<style>body{margin:0;display:flex;gap:24px;font-family:sans-serif}p{margin:0 0 8px}img{vertical-align:top}</style>
${col('light', '#ffffff')}${col('dark', '#0d1117')}`);
console.log(`${files.length * 2} cartes écrites${sample ? ' (données d\'exemple)' : ''}, README.md et profile/preview.html.`);
