// Draws one mushaf page on a canvas: paper, a quiet frame, the page labels, and the official page artwork.
import { girih, star } from './scene.js';

export const ASPECT = 1.56;              // page height / width
const TEXT_W = 0.86, TOP = 0.0925;       // text column width, and its top, in page widths
const css = c => `rgba(${c >>> 24},${c >>> 16 & 255},${c >>> 8 & 255},${(c & 255) / 255})`;

/** A tajweed colour (0xRRGGBBAA) made lighter for dark paper. */
export const lift = c => '#' + [c >>> 24, c >>> 16 & 255, c >>> 8 & 255].map(v => Math.round(v + (255 - v) * 0.42).toString(16).padStart(2, '0')).join('');

export const THEMES = {
  light: { room: '#0d2a23', light: 1.05, field: '#17493c', paper: '#fcf7ea', ink: '#1c1a17', gold: '#a8843a', label: '#6d5a33', mark: '#8a6a22', edge: '#e6dcc2', hiMul: '#f8ecc8', hiAdd: '#000000', woMul: '#efd083', woAdd: '#000000' },
  sepia: { room: '#2b1c10', light: 0.95, field: '#6b3f1f', paper: '#f1e3c6', ink: '#2b2115', gold: '#94702c', label: '#6b532a', mark: '#7c5a1c', edge: '#d9c69e', hiMul: '#f2dcaa', hiAdd: '#000000', woMul: '#dfb052', woAdd: '#000000' },
  night: { dark: true, room: '#070d0b', light: 0.5, field: '#11251f', paper: '#1b1e1d', ink: '#e4ddcc', gold: '#8c7440', label: '#a99a77', mark: '#c9a95c', edge: '#2b2f2d', hiMul: '#ffffff', hiAdd: '#1d3029', woMul: '#ffffff', woAdd: '#3a5a48' },
};

/** With `pause`, which says how long to work at a time and waits for the next picture, the drawing is spread out so that nothing stutters. */
export async function drawPage(canvas, page, theme, labels, scheme, pause) {
  const W = canvas.width, H = canvas.height, c = canvas.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = theme.paper; c.fillRect(0, 0, W, H);
  frame(c, W, H, theme);
  c.fillStyle = theme.label; c.textBaseline = 'middle'; c.direction = 'rtl';
  c.font = `600 ${W * 0.0235}px "IBM Plex Sans Arabic"`;
  c.textAlign = 'right'; c.fillText(labels.surah, W * 0.945, W * 0.035);
  c.textAlign = 'left'; c.fillText(labels.juz, W * 0.055, W * 0.035);
  c.textAlign = 'center'; c.fillText(labels.page, W / 2, H - W * 0.034);

  let w = W * TEXT_W, x = (W - w) / 2, y = W * TOP;
  if (page.page <= 2) {
    // The opening spread: the text sits larger, inside an illuminated border.
    const t = page.surahHeaders()[0], ws = page.words, x0 = Math.min(...ws.map(q => q.x0)), x1 = Math.max(...ws.map(q => q.x1)), y0 = Math.min(t?.titleY0 ?? 1e9, ...ws.map(q => q.y0)), y1 = Math.max(...ws.map(q => q.y1));
    const u = Math.min(W * 0.6 / (x1 - x0), W * 0.98 / (y1 - y0));
    w = u * page.width; x = W / 2 - u * (x0 + x1) / 2; y = H / 2 - u * (y0 + y1) / 2;
    illumination(c, W, H, theme);
  }
  const h = w * page.height / page.width;
  const L = page.layout({ viewportW: w, viewportH: h * 1.02 });
  const k = L.fitScale, ox = x + L.fitX, oy = y + L.fitY;
  page.theme({ ink: theme.ink, ayahMark: theme.mark });
  if (scheme && page._letters) {
    // On dark paper the printed colours are lifted so they stay readable.
    if (theme.dark) for (const k of scheme.classes) page.styleTajweed(scheme, { classIndex: k.index, color: lift(k.rgba) }); else page.styleTajweed(scheme);
  }
  page.tick(performance.now() + 1e5);
  await pause?.();
  const paths = page.buildPaths(), colors = page.colors();
  const list = page.layoutDrawList(-1000, L.contentH + 1000), at = page.layoutPlacements();
  if (page.page > 2) for (const b of page.surahHeaders()) banner(c, theme, W, ox + k * (L.offsetX + b.x0 * L.scale), oy + k * (L.offsetY + b.y0 * L.scale), k * L.scale * (b.x1 - b.x0), k * L.scale * (b.y1 - b.y0), k * L.scale * (b.titleX1 - b.titleX0));
  let cur = -1, fill = -1, until = await pause?.();
  for (let i = 0; i < list.length; i += 2) {
    if (until && performance.now() > until) until = await pause();
    const p = list[i], g = list[i + 1];
    if (g !== cur) {
      const s = k * L.scale;
      c.setTransform(s * at[g * 4 + 2], 0, 0, s * at[g * 4 + 3], ox + k * (L.offsetX + at[g * 4] * L.scale), oy + k * (L.offsetY + at[g * 4 + 1] * L.scale));
      cur = g;
    }
    if (colors[p] !== fill) { fill = colors[p]; c.fillStyle = css(fill >>> 0); }
    c.fill(paths[p], page.pathEvenOdd(p) ? 'evenodd' : 'nonzero');
  }
  c.setTransform(1, 0, 0, 1, 0, 0);

  // Word and line boxes in page fractions (0..1, y down), for touch and highlights.
  const X = v => (ox + k * (L.offsetX + v * L.scale)) / W, Y = v => (oy + k * (L.offsetY + v * L.scale)) / H;
  const lines = page.lines.map(l => ({ y0: Y(l.bandY0), y1: Y(l.bandY1), words: [] }));
  for (const wd of page.words) lines[wd.lineIndex].words.push({ s: wd.surah, a: wd.ayah, w: wd.word, x0: X(wd.x0), x1: X(wd.x1), y0: Y(wd.y0), y1: Y(wd.y1) });
  // The medallion belongs to its ayah: stretch the ayah's last word over it.
  for (const m of page.ayahMarks()) {
    const last = lines[m.line - page.lines[0].lineNumber]?.words.filter(q => q.s === m.surah && q.a === m.ayah).at(-1);
    if (last) last.end = Math.min(last.x0, X(m.cx - m.r));
  }
  return { n: page.page, lines };
}

function frame(c, W, H, t) {
  const line = (inset, width) => { c.lineWidth = W * width; c.strokeRect(W * inset, W * (inset + 0.033), W * (1 - 2 * inset), H - W * (2 * inset + 0.066)); };
  c.strokeStyle = t.gold;
  line(0.031, 0.0032); line(0.0385, 0.001);
  // Eight-point stars at the corners.
  for (const [x, y] of [[0.031, 0.064], [0.969, 0.064], [0.031, H / W - 0.064], [0.969, H / W - 0.064]]) {
    c.save(); c.translate(x * W, y * W); c.fillStyle = t.paper; const r = W * 0.0125;
    for (let i = 0; i < 2; i++) { c.fillRect(-r, -r, 2 * r, 2 * r); c.rotate(Math.PI / 4); }
    c.rotate(-Math.PI / 2); c.lineWidth = W * 0.0016;
    for (let i = 0; i < 2; i++) { c.strokeRect(-r * 0.8, -r * 0.8, 1.6 * r, 1.6 * r); c.rotate(Math.PI / 4); }
    c.restore();
  }
}

/** Frame around a printed surah name. The name itself is never touched. */
function banner(c, t, W, x, y, w, h, title) {
  const m = h * 0.05, cx = x + w / 2, half = title / 2 + W * 0.045, end = h * 0.5;
  c.save(); c.strokeStyle = t.gold; c.fillStyle = t.field;
  y += m; h -= 2 * m; c.fillRect(x, y, w, h);
  c.save(); c.globalAlpha = 0.6; c.lineWidth = W * 0.0011; girih(c, x, y, w, h, h / 2); c.restore();
  c.lineWidth = W * 0.0026; c.strokeRect(x, y, w, h);
  c.beginPath(); c.moveTo(cx - half, y + h * 0.07); c.lineTo(cx + half, y + h * 0.07); c.quadraticCurveTo(cx + half + end * 0.25, y + h * 0.36, cx + half + end, y + h / 2); c.quadraticCurveTo(cx + half + end * 0.25, y + h * 0.64, cx + half, y + h * 0.93);
  c.lineTo(cx - half, y + h * 0.93); c.quadraticCurveTo(cx - half - end * 0.25, y + h * 0.64, cx - half - end, y + h / 2); c.quadraticCurveTo(cx - half - end * 0.25, y + h * 0.36, cx - half, y + h * 0.07); c.closePath();
  c.fillStyle = t.paper; c.fill(); c.lineWidth = W * 0.0018; c.stroke(); c.restore();
}
function illumination(c, W, H, t) {
  const x = W * 0.05, y = W * 0.083, w = W - 2 * x, h = H - 2 * y, px = W * 0.155, py = W * 0.205;
  const box = (i, lw) => { c.lineWidth = W * lw; c.strokeRect(px - W * i, py - W * i, W - 2 * (px - W * i), H - 2 * (py - W * i)); };
  c.save(); c.fillStyle = t.field; c.fillRect(x, y, w, h); c.strokeStyle = t.gold; c.lineWidth = W * 0.0014; girih(c, x, y, w, h, W * 0.075);
  c.lineWidth = W * 0.004; c.strokeRect(x, y, w, h);
  c.fillStyle = t.gold; c.fillRect(px - W * 0.022, py - W * 0.022, W - 2 * px + W * 0.044, H - 2 * py + W * 0.044);
  c.fillStyle = t.paper; c.fillRect(px - W * 0.016, py - W * 0.016, W - 2 * px + W * 0.032, H - 2 * py + W * 0.032); box(0.006, 0.0014);
  for (const [sx, sy] of [[W / 2, (y + py) / 2 - W * 0.01], [W / 2, H - (y + py) / 2 + W * 0.01]]) {
    star(c, sx, sy, W * 0.056, 16, 0.88); c.fillStyle = t.gold; c.fill(); star(c, sx, sy, W * 0.049, 16, 0.88); c.fillStyle = t.field; c.fill();
    star(c, sx, sy, W * 0.034); c.fillStyle = t.gold; c.fill(); star(c, sx, sy, W * 0.018, 8, 0.7654, Math.PI / 8); c.fillStyle = t.paper; c.fill();
  }
  c.restore();
}

/** The word under a point, or null when the point is outside the text. */
export function wordAt(art, x, y) {
  const line = art.lines.find(l => l.words.length && y >= l.y0 && y < l.y1);
  if (!line) return null;
  let best = null, d = 0.05;
  for (const w of line.words) {
    const gap = Math.max((w.end ?? w.x0) - x, x - w.x1, 0);
    if (gap < d) { d = gap; best = w; }
  }
  return best;
}
/** Boxes [x0, y0, x1, y1], one per printed line, around the words that match. */
export function boxes(art, match, pad = 0.004) {
  const out = [];
  for (const l of art.lines) {
    const ws = l.words.filter(match);
    if (ws.length) out.push([Math.min(...ws.map(w => w.end ?? w.x0)) - pad, l.y0, Math.max(...ws.map(w => w.x1)) + pad, l.y1]);
  }
  return out;
}
/** Boxes that hide the ink of the matching words and leave the ayah numbers in view. */
export function covers(art, match) {
  const out = [];
  for (const l of art.lines) {
    let run = null;
    for (const w of l.words) {
      if (!match(w)) { run = null; continue; }
      if (!run || run.s !== w.s || run.a !== w.a) out.push(run = { s: w.s, a: w.a, b: [w.x0, w.y0, w.x1, w.y1] });
      else run.b = [Math.min(run.b[0], w.x0), Math.min(run.b[1], w.y0), Math.max(run.b[2], w.x1), Math.max(run.b[3], w.y1)];
    }
  }
  return out.map(({ b }) => [b[0] - 0.002, b[1] - 0.001, b[2] + 0.002, b[3] + 0.001]);
}
