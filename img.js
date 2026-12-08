// Bildebehandling: kantdeteksjon, perspektiv med riktig sideforhold, tekstanalyse og forbedring.
export const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const g2d = c => c.getContext('2d', { willReadFrequently: true });
export const toBlob = (c, t = 'image/jpeg', q = .9) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('blob')), t, q));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export function loadImg(blob) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('bilde')); i.src = URL.createObjectURL(blob); });
}
// Skarphet: variansen av Laplace-filteret i et 256×256-utsnitt i full oppløsning (høyere = skarpere).
const SHC = { c: null };
export function sharpness(src, cx, cy) {
  if (!SHC.c) SHC.c = mk(256, 256);
  const x = g2d(SHC.c); x.drawImage(src, Math.round(cx - 128), Math.round(cy - 128), 256, 256, 0, 0, 256, 256);
  const d = x.getImageData(0, 0, 256, 256).data, g = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) g[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < 255; y++) for (let x2 = 1; x2 < 255; x2++) { const i = y * 256 + x2, l = g[i - 1] + g[i + 1] + g[i - 256] + g[i + 256] - 4 * g[i]; s += l; s2 += l * l; n++; }
  return s2 / n - (s / n) ** 2;
}
export async function toCanvas(blob, max = 4000) {
  const img = await loadImg(blob), k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = mk(img.naturalWidth * k, img.naturalHeight * k);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src); return c;
}

/* ---------- geometri ---------- */
export const area = q => { let s = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
export function order(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const s = [...q].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let k = 0; s.forEach((p, i) => { if (p[0] + p[1] < s[k][0] + s[k][1]) k = i; });
  return [...s.slice(k), ...s.slice(0, k)];
}
export function convex(q) {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (!z) return false; if (s && Math.sign(z) !== s) return false; s = Math.sign(z);
  }
  return true;
}
function anglesOk(q) {
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4], v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1), ang = Math.acos(clamp(cos, -1, 1)) * 180 / Math.PI;
    if (ang < 40 || ang > 140) return false;
  }
  return true;
}
function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function fitQuad(H) {
  const n = H.length; if (n < 4) return null;
  const pick = f => { let b = 0; for (let i = 1; i < n; i++) if (f(H[i]) > f(H[b])) b = i; return b; };
  const id = [pick(p => -p[0] - p[1]), pick(p => p[0] - p[1]), pick(p => p[0] + p[1]), pick(p => p[1] - p[0])];
  if (new Set(id).size < 4) return null; id.sort((a, b) => a - b);
  for (let it = 0; it < 6; it++) for (let c = 0; c < 4; c++) {
    const lo = id[(c + 3) % 4], hi = id[(c + 1) % 4]; let best = id[c], ba = area(id.map(i => H[i]));
    for (let j = (lo + 1) % n; j !== hi; j = (j + 1) % n) { const t = [...id]; t[c] = j; const a = area(t.map(i => H[i])); if (a > ba) { ba = a; best = j; } }
    id[c] = best;
  }
  return id.map(i => H[i]);
}

/* ---------- filtre på tallrekker ---------- */
function boxBlur(g, w, h, r) {
  const t = new Float32Array(g.length), o = new Float32Array(g.length), d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w; let s = 0;
    for (let x = -r; x <= r; x++) s += g[row + clamp(x, 0, w - 1)];
    for (let x = 0; x < w; x++) { t[row + x] = s / d; s += g[row + Math.min(w - 1, x + r + 1)] - g[row + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += t[clamp(y, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) { o[y * w + x] = s / d; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; }
  }
  return o;
}
function components(m, w, h, bbox = false) {
  const n = w * h, lab = new Int32Array(n), st = new Int32Array(n), stats = [null]; let L = 0;
  for (let i = 0; i < n; i++) {
    if (!m[i] || lab[i]) continue;
    L++; let sp = 0, cnt = 0, bd = false, x0 = w, x1 = 0, y0 = h, y1 = 0; st[sp++] = i; lab[i] = L;
    while (sp) {
      const p = st[--sp], x = p % w, y = (p / w) | 0; cnt++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) bd = true;
      if (bbox) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x > 0 && m[p - 1] && !lab[p - 1]) { lab[p - 1] = L; st[sp++] = p - 1; }
      if (x < w - 1 && m[p + 1] && !lab[p + 1]) { lab[p + 1] = L; st[sp++] = p + 1; }
      if (y > 0 && m[p - w] && !lab[p - w]) { lab[p - w] = L; st[sp++] = p - w; }
      if (y < h - 1 && m[p + w] && !lab[p + w]) { lab[p + w] = L; st[sp++] = p + w; }
    }
    stats.push(bbox ? { count: cnt, border: bd, x0, x1, y0, y1 } : { count: cnt, border: bd });
  }
  return { lab, stats };
}

/* ---------- kantdeteksjon ---------- */
function candidate(m, w, h, noBorder, minFill) {
  const { lab, stats } = components(m, w, h), n = w * h; let bl = 0, bc = 0;
  for (let L = 1; L < stats.length; L++) { const s = stats[L]; if (noBorder && s.border) continue; if (s.count > bc) { bc = s.count; bl = L; } }
  const touches = bl && stats[bl].border;
  if (!bl || bc < n * .06 || bc > n * .97) return null;
  const pts = [];
  for (let y = 0; y < h; y++) { let a = -1, b = -1; const r = y * w; for (let x = 0; x < w; x++) if (lab[r + x] === bl) { if (a < 0) a = x; b = x; } if (a >= 0) pts.push([a, y + .5], [b + 1, y + .5]); }
  const H = hull(pts); if (H.length < 4) return null;
  const hA = area(H), q0 = fitQuad(H); if (!q0) return null;
  const q = order(q0), qA = area(q);
  if (qA / hA < .88 || bc / qA < minFill || !anglesOk(q) || (touches && qA > n * .9)) return null;
  return { q, score: (qA / n) * (qA / hA) };
}
function expand(q, px) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  return q.map(([x, y]) => { const d = Math.hypot(x - cx, y - cy) || 1; return [x + (x - cx) / d * px, y + (y - cy) / d * px]; });
}
// Finner arket i bildet. Returnerer hjørner [TL,TR,BR,BL] i kildens koordinater, eller null.
function otsu(hist, n) {
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sB = 0, wB = 0, bv = 0, th = 128;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += t * hist[t]; const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > bv) { bv = v; th = t; } }
  return th;
}
export function detectQuad(src, maxSide = 360) {
  const W0 = src.width, H0 = src.height, k = Math.min(1, maxSide / Math.max(W0, H0));
  const w = Math.max(8, Math.round(W0 * k)), h = Math.max(8, Math.round(H0 * k)), n = w * h;
  const c = mk(w, h), x = g2d(c); x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const raw = new Float32Array(n); for (let i = 0; i < n; i++) raw[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
  const g = boxBlur(raw, w, h, 2), ge = boxBlur(raw, w, h, 1);
  // Otsu-terskel: lyst ark mot mørkere underlag (eller omvendt)
  const hist = new Array(256).fill(0); for (let i = 0; i < n; i++) hist[Math.min(255, g[i] | 0)]++;
  const th = otsu(hist, n), cands = [];
  for (const pol of [1, 0]) {
    const m = new Uint8Array(n); for (let i = 0; i < n; i++) m[i] = (g[i] > th) === !!pol ? 1 : 0;
    const cd = candidate(m, w, h, false, .72); if (cd) { if (pol) cd.score *= 1.1; cands.push(cd); }
  }
  // Kantbasert: området innenfor sterke kanter (hjelper når ark og bord har lik lysstyrke)
  const mag = new Float32Array(n), eh = new Array(1024).fill(0);
  for (let y = 1; y < h - 1; y++) for (let x2 = 1; x2 < w - 1; x2++) {
    const i = y * w + x2;
    const gx = ge[i - w + 1] + 2 * ge[i + 1] + ge[i + w + 1] - ge[i - w - 1] - 2 * ge[i - 1] - ge[i + w - 1];
    const gy = ge[i + w - 1] + 2 * ge[i + w] + ge[i + w + 1] - ge[i - w - 1] - 2 * ge[i - w] - ge[i - w + 1];
    const v = Math.hypot(gx, gy); mag[i] = v; eh[Math.min(1023, v | 0)]++;
  }
  let acc = 0, p85 = 0; for (let t = 0; t < 1024; t++) { acc += eh[t]; if (acc >= n * .85) { p85 = t; break; } }
  // Hysterese (som i Canny): svake kanter teller når de henger sammen med sterke, slik at omrisset blir helt
  const et = Math.max(18, p85), lo = Math.max(7, et * .4), strong = new Uint8Array(n), st = new Int32Array(n); let sp = 0;
  for (let i = 0; i < n; i++) if (mag[i] > et) { strong[i] = 1; st[sp++] = i; }
  while (sp) {
    const p = st[--sp], px = p % w;
    for (const q of [p - 1, p + 1, p - w, p + w, p - w - 1, p - w + 1, p + w - 1, p + w + 1]) {
      if (q < 0 || q >= n || strong[q] || mag[q] <= lo || Math.abs((q % w) - px) > 1) continue; strong[q] = 1; st[sp++] = q;
    }
  }
  const e = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x2 = 1; x2 < w - 1; x2++) { const i = y * w + x2; if (strong[i]) e[i - w - 1] = e[i - w] = e[i - w + 1] = e[i - 1] = e[i] = e[i + 1] = e[i + w - 1] = e[i + w] = e[i + w + 1] = 1; }
  const inner = new Uint8Array(n); for (let i = 0; i < n; i++) inner[i] = e[i] ? 0 : 1;
  const ce = candidate(inner, w, h, true, .4); if (ce) { ce.q = expand(ce.q, 1.5); ce.score *= 1.05; cands.push(ce); }
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  return cands[0].q.map(([a, b]) => [clamp(a / k, 0, W0), clamp(b / k, 0, H0)]);
}
export const fallbackQuad =(W, H) => [[W * .06, H * .06], [W * .94, H * .06], [W * .94, H * .94], [W * .06, H * .94]];
export const detect = src => detectQuad(src) || fallbackQuad(src.width, src.height);

/* ---------- perspektiv og ekte sideforhold ---------- */
function solve(A, b) {
  const n = b.length; A.forEach((r, i) => r.push(b[i]));
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}
export function homog(from, to) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) { const [u, v] = from[i], [x, y] = to[i]; A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x); A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y); }
  return solve(A, b);
}
// Anslår arkets virkelige bredde/høyde fra hjørnene (Zhang & He): bruker kameraets brennvidde, som regnes ut fra perspektivet.
export function aspect(q, W, H) {
  const u0 = W / 2, v0 = H / 2;
  const m1 = [q[0][0], q[0][1], 1], m2 = [q[1][0], q[1][1], 1], m3 = [q[3][0], q[3][1], 1], m4 = [q[2][0], q[2][1], 1];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const c14 = cross(m1, m4);
  const k2 = dot(c14, m3) / dot(cross(m2, m4), m3), k3 = dot(c14, m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
  // Når to kanter er parallelle i bildet kan brennvidden ikke regnes ut; da brukes en typisk mobilkamera-verdi (ca. 26 mm).
  const M = Math.max(W, H), fDef = .6 * Math.hypot(W, H);
  let f2 = NaN;
  if (Math.abs(n2[2]) > 1e-12 && Math.abs(n3[2]) > 1e-12)
    f2 = -((n2[0] * n3[0] - (n2[0] * n3[2] + n2[2] * n3[0]) * u0 + n2[2] * n3[2] * u0 * u0) + (n2[1] * n3[1] - (n2[1] * n3[2] + n2[2] * n3[1]) * v0 + n2[2] * n3[2] * v0 * v0)) / (n2[2] * n3[2]);
  if (!(f2 > 0) || Math.sqrt(f2) < .35 * M || Math.sqrt(f2) > 8 * M) f2 = fDef * fDef;
  const nrm = n => ((n[0] - u0 * n[2]) ** 2 + (n[1] - v0 * n[2]) ** 2) / f2 + n[2] ** 2;
  return Math.sqrt(nrm(n2) / nrm(n3));
}
const STD = [1 / Math.SQRT2, Math.SQRT2, 8.5 / 11, 11 / 8.5, 1];
export function rectSize(q, W, H) {
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = Math.max(D(q[0], q[1]), D(q[3], q[2])), h = Math.max(D(q[0], q[3]), D(q[1], q[2]));
  let r = aspect(q, W, H);
  if (isFinite(r) && r > .15 && r < 7) {
    for (const s of STD) if (Math.abs(r - s) / s < .03) { r = s; break; }
    if (w / h > r) h = w / r; else w = h * r;
  }
  return [w, h];
}
export function warp(src, q, max = 3000) {
  let [W, H] = rectSize(q, src.width, src.height);
  const k = Math.min(1, max / Math.max(W, H)); W = Math.max(16, Math.round(W * k)); H = Math.max(16, Math.round(H * k));
  const m = homog([[0, 0], [W, 0], [W, H], [0, H]], q), sw = src.width, sh = src.height, sd = g2d(src).getImageData(0, 0, sw, sh).data;
  const out = mk(W, H), ox = out.getContext('2d'), od = ox.createImageData(W, H), o = od.data;
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
    const uu = u + .5, vv = v + .5, z = m[6] * uu + m[7] * vv + 1;
    let x = (m[0] * uu + m[1] * vv + m[2]) / z - .5, y = (m[3] * uu + m[4] * vv + m[5]) / z - .5;
    x = x < 0 ? 0 : x > sw - 1.001 ? sw - 1.001 : x; y = y < 0 ? 0 : y > sh - 1.001 ? sh - 1.001 : y;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * sw + x0) * 4, j = i + sw * 4, p = (v * W + u) * 4;
    for (let c = 0; c < 3; c++) { const a = sd[i + c] + (sd[i + 4 + c] - sd[i + c]) * fx, b = sd[j + c] + (sd[j + 4 + c] - sd[j + c]) * fx; o[p + c] = a + (b - a) * fy; }
    o[p + 3] = 255;
  }
  ox.putImageData(od, 0, 0); return out;
}

/* ---------- lys, tekstanalyse og filtre ---------- */
function maxF(im) {
  const { width: w, height: h, data: s } = im, o = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) { let m = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = s[(clamp(y + dy, 0, h - 1) * w + clamp(x + dx, 0, w - 1)) * 4 + c]; if (v > m) m = v; } o.data[p + c] = m; }
    o.data[p + 3] = 255;
  }
  return o;
}
// Fjerner skygger og ujevnt lys: deler hver piksel på et anslag av papirets lysstyrke der.
function normalize(src) {
  const W = src.width, H = src.height, s = mk(Math.max(4, W / 16), Math.max(4, H / 16)), sx = g2d(s);
  sx.imageSmoothingQuality = 'high'; sx.drawImage(src, 0, 0, s.width, s.height);
  let sd = sx.getImageData(0, 0, s.width, s.height); sd = maxF(maxF(maxF(sd))); sx.putImageData(sd, 0, 0);
  const b = mk(W, H), bx = g2d(b); bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = 'high'; bx.drawImage(s, 0, 0, W, H);
  const bg = bx.getImageData(0, 0, W, H).data, id = g2d(src).getImageData(0, 0, W, H), d = id.data;
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * 255 / Math.max(bg[i + c] * .94, 24);
  return id;
}
// Måler teksten: typisk bokstavhøyde og hvor skjev linjene står.
export function analyze(src) {
  const W = src.width, H = src.height, k = Math.min(1, 1400 / Math.max(W, H)), s = mk(W * k, H * k);
  s.getContext('2d').drawImage(src, 0, 0, s.width, s.height);
  const w = s.width, h = s.height, n = w * h, raw = g2d(s).getImageData(0, 0, w, h).data, trim = edgeTrim(raw, w, h);
  const d = normalize(s).data, m = new Uint8Array(n), Lm = new Uint8Array(n), hist = new Array(256).fill(0); let dark = 0;
  for (let i = 0; i < n; i++) { const l = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]; Lm[i] = l; hist[Lm[i]]++; }
  // Terskel fra bildet selv (Otsu): uskarpe bokstaver er lysere og ville ellers falle fra hverandre
  const thr = clamp(otsu(hist, n), 110, 210);
  for (let i = 0; i < n; i++) if (Lm[i] < thr) { m[i] = 1; dark++; }
  if (dark < 50 || dark > n * .4) return { charH: 0, angle: 0, words: 0, model: null, trim };
  const { stats } = components(m, w, h, true), glyphs = [];
  for (let L = 1; L < stats.length; L++) {
    const s2 = stats[L], bw = s2.x1 - s2.x0 + 1, bh = s2.y1 - s2.y0 + 1;
    if (s2.count >= 4 && bh >= 3 && bh < h / 8 && bw < w / 4 && bw / bh < 5 && s2.count / (bw * bh) > .08) glyphs.push(s2);
  }
  if (glyphs.length < 12) return { charH: 0, angle: 0, words: glyphs.length, model: null, trim };
  const hs = glyphs.map(g => g.y1 - g.y0 + 1).sort((a, b) => a - b), ch = hs[hs.length >> 1];
  // Skjevhet: vinkelen der bunnen av bokstavene samler seg i flest mulig smale rader
  const pts = glyphs.map(g => [(g.x0 + g.x1) / 2, g.y1]), bin = Math.max(1, ch / 4), off = w * .16 + 2, nb = Math.ceil((h + 2 * off) / bin);
  const score = a => {
    const sn = Math.sin(a), cs = Math.cos(a), acc = new Float32Array(nb);
    for (const [x, y] of pts) { const j = ((y * cs - x * sn + off) / bin) | 0; if (j >= 0 && j < nb) acc[j]++; }
    let s3 = 0; for (let j = 0; j < nb; j++) s3 += acc[j] * acc[j]; return s3;
  };
  const R = Math.PI / 180; let best = 0, bs = score(0);
  for (let a = -8; a <= 8; a += .25) { const v = score(a * R); if (v > bs) { bs = v; best = a; } }
  for (let a = best - .25; a <= best + .25; a += .05) { const v = score(a * R); if (v > bs) { bs = v; best = a; } }
  const angle = bs > score(0) * 1.08 ? Math.round(best * 100) / 100 : 0;
  // Tekstlinjer: bokstaver og ord som henger etter hverandre i samme høyde
  const blobs = [];
  for (let L = 1; L < stats.length; L++) {
    const s2 = stats[L], bw = s2.x1 - s2.x0 + 1, bh = s2.y1 - s2.y0 + 1;
    if (s2.count >= 4 && !s2.border && bh >= ch * .55 && bh <= ch * 2.6 && bw < w / 3) blobs.push(s2);
  }
  const lines = mergeLines(textLines(blobs, ch), ch), model = fitField(lines, ch, w, h);
  const B = textBox(lines, glyphs, ch, w, h), cut = B ? dirtyCut(raw, w, h, B, ch) : null;
  const box = B && { x0: B.x0 / w, y0: B.y0 / h, x1: (B.x1 + 1) / w, y1: (B.y1 + 1) / h };
  return { charH: ch / k, angle, words: glyphs.length, model, trim, cut, box, lines: lines.length, blur: B ? blurCheck(raw, w, h, B, ch) : null };
}
// Sammenligner skarpheten i ulike deler av teksten (kantstyrke delt på kontrast, målt i forhold til bokstavstørrelsen).
// Uskarphet kan ikke rettes i ettertid, så appen sier fra når en del av siden er tydelig uskarpere enn resten.
function blurCheck(raw, w, h, B, ch) {
  const st = Math.max(1, Math.round(ch / 12)), C = 3, Rn = 6, bw = (B.x1 - B.x0) / C, bh = (B.y1 - B.y0) / Rn, R = [];
  const L = i => .299 * raw[i * 4] + .587 * raw[i * 4 + 1] + .114 * raw[i * 4 + 2];
  for (let r = 0; r < Rn; r++) for (let c = 0; c < C; c++) {
    const x0 = Math.max(st, Math.round(B.x0 + c * bw)), x1 = Math.min(w - st, Math.round(B.x0 + (c + 1) * bw)), y0 = Math.max(st, Math.round(B.y0 + r * bh)), y1 = Math.min(h - st, Math.round(B.y0 + (r + 1) * bh));
    let s = 0, s2 = 0, g = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = y * w + x, v = L(i); s += v; s2 += v * v; g += Math.abs(L(i + st) - L(i - st)) + Math.abs(L(i + st * w) - L(i - st * w)); n++; }
    if (n < 100) continue; const sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)); if (sd < 20) continue;
    R.push({ v: g / n / 2 / sd, r, c });
  }
  if (R.length < 6) return null;
  const vs = R.map(q => q.v).sort((a, b) => a - b), med = vs[vs.length >> 1], worst = R.reduce((a, b) => b.v < a.v ? b : a);
  // Minst to felt må være uskarpe (ekte uskarphet rammer et område, ikke én rute med annen skrift)
  const soft = R.filter(q => q.v < .75 * med).length;
  return { ratio: Math.round(worst.v / med * 100) / 100, bad: worst.v < .7 * med && soft >= 2, where: worst.r <= 1 ? 'top' : worst.r >= Rn - 2 ? 'bottom' : 'mid' };
}
// Slår sammen biter av samme tekstlinje (kjeden brytes lett ved store ordmellomrom eller uskarpe bokstaver).
function mergeLines(lines, ch) {
  const trend = (c, tail) => {
    const s = tail ? c.slice(-8) : c.slice(0, 8), X = s.map(b => (b.x0 + b.x1) / 2), Y = s.map(b => b.cy), x0 = X[0];
    const p = X.length >= 3 && X[X.length - 1] - x0 > ch ? polyFit(X.map(x => x - x0), Y, 1) : null, m = Y.reduce((a, b) => a + b, 0) / Y.length;
    return x => p ? p[0] + p[1] * (x - x0) : m;
  };
  let L = lines;
  for (let round = 0; round < 6; round++) {
    const E = L.map(c => ({ c, x0: c[0].x0, x1: c[c.length - 1].x1, fe: trend(c, true), fs: trend(c, false) })), pairs = [];
    for (const a of E) for (const b of E) {
      if (a === b) continue; const gap = b.x0 - a.x1; if (gap < -.5 * ch || gap > 4 * ch) continue;
      const xm = (a.x1 + b.x0) / 2, dy = Math.abs(a.fe(xm) - b.fs(xm)); if (dy > .4 * ch) continue;
      pairs.push([gap + 4 * dy, a, b]);
    }
    if (!pairs.length) break;
    pairs.sort((p, q) => p[0] - q[0]); const usedB = new Set(), next = new Map();
    for (const [, a, b] of pairs) { if (next.has(a) || usedB.has(b)) continue; usedB.add(b); next.set(a, b); }
    const hasPrev = new Set(next.values()), out = [];
    for (const a of E) { if (hasPrev.has(a)) continue; let c = [], e = a; while (e) { c = c.concat(e.c); e = next.get(e); } out.push(c); }
    L = out;
  }
  return L;
}
// Robust, lokal kurve for én tekstlinje: høyden (y) ved hver gitterkolonne, NaN der linjen ikke når.
function lineCurve(L, K, cw, ch) {
  const P = L.map(b => [(b.x0 + b.x1) / 2, b.cy]).sort((a, b) => a[0] - b[0]), lo = P[0][0], hi = P[P.length - 1][0], hw = Math.max(2.5 * ch, cw * 1.25);
  const Y = new Float32Array(K).fill(NaN);
  for (let k = 0; k < K; k++) {
    const xk = (k + .5) * cw; if (xk < lo - cw * .5 || xk > hi + cw * .5) continue;
    const pts = []; for (const p of P) { const d = Math.abs(p[0] - xk); if (d < hw) pts.push([p[0] - xk, p[1], (1 - (d / hw) ** 3) ** 3]); }
    if (pts.length < 3) continue;
    let a = 0, b = 0;
    for (let it = 0; it < 2; it++) {
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const [x, y, wt] of pts) { sw += wt; sx += wt * x; sy += wt * y; sxx += wt * x * x; sxy += wt * x * y; }
      if (sw < 1e-6) break; const den = sw * sxx - sx * sx; b = Math.abs(den) > 1e-9 ? (sw * sxy - sx * sy) / den : 0; a = (sy - b * sx) / sw;
      const r = pts.map(([x, y]) => Math.abs(y - a - b * x)).sort((p, q) => p - q), s = Math.max(.3 * ch, 4 * r[r.length >> 1]);
      for (const p of pts) { const e = Math.abs(p[1] - a - b * p[0]); p[2] *= e < s ? (1 - (e / s) ** 2) ** 2 : 0; }
    }
    Y[k] = a;
  }
  // Hele linjen må passe til kurven, ellers er den feil satt sammen
  let rr = 0, rn = 0;
  for (const [x, y] of P) { const g = clamp(x / cw - .5, 0, K - 1), k0 = Math.min(K - 2, g | 0), t = g - k0, y0 = Y[k0], y1 = Y[k0 + 1], v = isNaN(y0) ? y1 : isNaN(y1) ? y0 : y0 + (y1 - y0) * t; if (isNaN(v)) continue; rr += (Math.min(Math.abs(v - y), ch)) ** 2; rn++; }
  return rn >= 5 && Math.sqrt(rr / rn) < .32 * ch ? Y : null;
}
const atCol = (Y, g) => { const K = Y.length; g = clamp(g, 0, K - 1); const k0 = Math.min(K - 2, g | 0), t = g - k0, a = Y[k0], b = Y[k0 + 1]; return isNaN(a) || isNaN(b) ? (t < .5 ? a : b) : a + (b - a) * t; };
// Gitter med hvor mye hver kolonne må flyttes opp/ned (D) som funksjon av rett høyde (v), bygget fra punktene i S[k] = [[v, D], …].
function buildGrid(S, K, R, h, cw) {
  const G = new Float32Array(K * R), has = new Uint8Array(K), med = a => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
  for (let k = 0; k < K; k++) {
    const s = S[k]; if (s.length < 3) continue; s.sort((a, b) => a[0] - b[0]);
    const V = s.map(p => p[0]), D = s.map((p, i) => med(s.slice(Math.max(0, i - 2), i + 3).map(q => q[1]))), n = V.length;
    const f = polyFit(V.map(v => v / h), D, 1), sl = f ? clamp(f[1] / h, -.25, .25) : 0;
    let i = 0;
    for (let j = 0; j < R; j++) {
      const v = (j + .5) * h / R; let d;
      if (v <= V[0]) d = D[0] + sl * (v - V[0]); else if (v >= V[n - 1]) d = D[n - 1] + sl * (v - V[n - 1]);
      else { while (i < n - 2 && V[i + 1] < v) i++; const t = (v - V[i]) / ((V[i + 1] - V[i]) || 1); d = D[i] + (D[i + 1] - D[i]) * t; }
      G[j * K + k] = d;
    }
    has[k] = 1;
  }
  const ks = []; for (let k = 0; k < K; k++) if (has[k]) ks.push(k);
  if (ks.length < K * .3) return null;
  // Kolonner uten tekst (margene): fylles inn mellom tekstkolonner, og fortsetter med kantens helning utenfor (høyst 45°)
  for (let k = 0; k < K; k++) {
    if (has[k]) continue; let a = -1, b = -1; for (const q of ks) { if (q < k) a = q; else if (b < 0) b = q; }
    for (let j = 0; j < R; j++) {
      const r = j * K;
      if (a >= 0 && b >= 0) G[r + k] = G[r + a] + (G[r + b] - G[r + a]) * (k - a) / (b - a);
      else { const e = a >= 0 ? a : b, e2 = a >= 0 ? ks[Math.max(0, ks.length - 4)] : ks[Math.min(ks.length - 1, 3)], d = e === e2 ? 0 : (G[r + e] - G[r + e2]) / (e - e2); G[r + k] = G[r + e] + clamp(d, -cw, cw) * (k - e); }
    }
  }
  // Utjevning
  for (let it = 0; it < 2; it++) {
    const T = new Float32Array(G);
    for (let j = 0; j < R; j++) for (let k = 0; k < K; k++) { const r = j * K; G[r + k] = (2 * T[r + k] + T[r + Math.max(0, k - 1)] + T[r + Math.min(K - 1, k + 1)]) / 4; }
    T.set(G);
    for (let j = 0; j < R; j++) for (let k = 0; k < K; k++) G[j * K + k] = (2 * T[j * K + k] + T[Math.max(0, j - 1) * K + k] + T[Math.min(R - 1, j + 1) * K + k]) / 4;
  }
  return G;
}
const gridRow = (G, K, R, k, v, h) => { const g = clamp(v / h * R - .5, 0, R - 1), j0 = Math.min(R - 2, g | 0), t = g - j0; return G[j0 * K + k] * (1 - t) + G[(j0 + 1) * K + k] * t; };
// Følger hver tekstlinje og lager et jevnt forskyvningsfelt som gjør dem rette (klarer også skarp bøy inn mot bokryggen).
function fitField(lines, ch, w, h) {
  const K = 40, R = 56, cw = w / K, gc = w / 2 / cw - .5, S = Array.from({ length: K }, () => []), frag = [];
  let used = 0;
  for (const L of lines) {
    if (L.length < 6 || L[L.length - 1].x1 - L[0].x0 < w * .12) continue;
    const Y = lineCurve(L, K, cw, ch); if (!Y) continue;
    const vc = atCol(Y, gc);
    if (isNaN(vc)) { frag.push(Y); continue; }
    for (let k = 0; k < K; k++) if (!isNaN(Y[k])) S[k].push([vc, Y[k] - vc]);
    used++;
  }
  if (used < 4) return null;
  let G = buildGrid(S, K, R, h, cw); if (!G) return null;
  // Linjebiter som ikke når midten: finner hvilken rett linje de hører til ut fra feltet
  if (frag.length) {
    for (const Y of frag) {
      let v = 0, n = 0; for (let k = 0; k < K; k++) if (!isNaN(Y[k])) { v += Y[k]; n++; } v /= n;
      for (let it = 0; it < 4; it++) { let s = 0; for (let k = 0; k < K; k++) if (!isNaN(Y[k])) s += Y[k] - gridRow(G, K, R, k, v, h); v = s / n; }
      for (let k = 0; k < K; k++) if (!isNaN(Y[k])) S[k].push([v, Y[k] - v]);
    }
    G = buildGrid(S, K, R, h, cw); if (!G) return null;
  }
  let rr = 0, rn = 0, maxD = 0, vmin = h, vmax = 0;
  for (let k = 0; k < K; k++) for (const [v, d] of S[k]) { rr += Math.min(ch, Math.abs(gridRow(G, K, R, k, v, h) - d)) ** 2; rn++; maxD = Math.max(maxD, Math.abs(d)); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); }
  if (!rn || Math.sqrt(rr / rn) > .45 * ch || maxD > h * .15 || vmax - vmin < h * .2) return null;
  for (let i = 0; i < G.length; i++) G[i] /= h;
  return { G, K, R, bend: maxD / ch, lines: used + frag.length }; // bend: hvor mye linjene bøyde seg, målt i bokstavhøyder
}
// Tekstområdet: alle sikre tekstlinjer, pluss små tegn like ved (sidetall, fotnotetegn).
function textBox(lines, glyphs, ch, w, h) {
  const good = lines.filter(L => L.length >= 5 && L[L.length - 1].x1 - L[0].x0 >= 5 * ch);
  if (good.length < 5) return null;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (const L of good) for (const b of L) { x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1); }
  // Vokser med bokstavstore tegn i nærheten (topptekst, sidetall), men ikke med noe som når bildekanten
  const c0 = glyphs.filter(g => !g.border && g.y1 - g.y0 >= .4 * ch && g.y1 - g.y0 <= 2.5 * ch && g.x1 - g.x0 <= 8 * ch), cy = g => (g.y0 + g.y1) / 2;
  c0.sort((a, b) => cy(a) - cy(b));
  // Bare tegn med minst to naboer på samme linje (ord), ikke enkeltprikker i skygger og bokkanter
  const sm = c0.filter((g, i) => {
    let nb = 0;
    for (let j = i - 1; j >= 0 && cy(g) - cy(c0[j]) < .6 * ch; j--) if (c0[j].x0 - g.x1 < 1.5 * ch && g.x0 - c0[j].x1 < 1.5 * ch) nb++;
    for (let j = i + 1; j < c0.length && cy(c0[j]) - cy(g) < .6 * ch; j++) if (c0[j].x0 - g.x1 < 1.5 * ch && g.x0 - c0[j].x1 < 1.5 * ch) nb++;
    return nb >= 2;
  });
  for (let it = 0; it < 3; it++) {
    const m = 8 * ch, X0 = x0 - m, X1 = x1 + m, Y0 = y0 - m, Y1 = y1 + m; let grew = false;
    for (const g of sm) if (g.x1 >= X0 && g.x0 <= X1 && g.y1 >= Y0 && g.y0 <= Y1 && (g.x0 < x0 || g.x1 > x1 || g.y0 < y0 || g.y1 > y1)) { x0 = Math.min(x0, g.x0); x1 = Math.max(x1, g.x1); y0 = Math.min(y0, g.y0); y1 = Math.max(y1, g.y1); grew = true; }
    if (!grew) break;
  }
  if ((x1 - x0) * (y1 - y0) < w * h * .08) return null;
  return { x0, y0, x1, y1 };
}
// Skjærer bort grå/mørke felt utenfor tekstområdet (skygge, bokkant, nabosiden, bordet). Rene, hvite marger beholdes.
function dirtyCut(raw, w, h, B, ch) {
  const L = (x, y) => { const i = (y * w + x) * 4; return .299 * raw[i] + .587 * raw[i + 1] + .114 * raw[i + 2]; }, vals = [];
  for (let y = B.y0; y <= B.y1; y += 3) for (let x = B.x0; x <= B.x1; x += 3) vals.push(L(x, y));
  vals.sort((a, b) => a - b);
  const thr = vals[Math.floor(vals.length * .9)] * .86, M = Math.max(5 * ch, .035 * Math.max(w, h)), out = { l: 0, r: 0, t: 0, b: 0 };
  const colDark = x => { let s = 0, n = 0; for (let y = B.y0; y <= B.y1; y += 2) { s += L(x, y); n++; } return s / n < thr; };
  const rowDark = y => { let s = 0, n = 0; for (let x = B.x0; x <= B.x1; x += 2) { s += L(x, y); n++; } return s / n < thr; };
  let e = Math.floor(B.x0 - M); for (let x = 0; x < e; x++) if (colDark(x)) { out.l = e / w; break; }
  e = Math.ceil(B.x1 + M); for (let x = w - 1; x > e; x--) if (colDark(x)) { out.r = (w - e) / w; break; }
  e = Math.floor(B.y0 - M); for (let y = 0; y < e; y++) if (rowDark(y)) { out.t = e / h; break; }
  e = Math.ceil(B.y1 + M); for (let y = h - 1; y > e; y--) if (rowDark(y)) { out.b = (h - e) / h; break; }
  return out;
}
function textLines(blobs, ch) {
  const G = blobs.map((b, i) => ({ i, x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, cy: (b.y0 + b.y1) / 2, h: b.y1 - b.y0 + 1 }));
  const bs = Math.max(2, ch), buckets = new Map();
  for (const g of G) { const b = Math.floor(g.cy / bs); if (!buckets.has(b)) buckets.set(b, []); buckets.get(b).push(g); }
  const next = new Int32Array(G.length).fill(-1), cost = new Float32Array(G.length).fill(Infinity), prev = new Int32Array(G.length).fill(-1);
  for (const g of G) {
    let best = -1, bd = Infinity; const b = Math.floor(g.cy / bs);
    for (let bb = b - 1; bb <= b + 1; bb++) for (const o of buckets.get(bb) || []) {
      if (o === g || o.x0 <= g.x0) continue;
      const gap = o.x0 - g.x1; if (gap < -.3 * ch || gap > 1.8 * ch) continue;
      const dy = Math.abs(o.cy - g.cy); if (dy > .45 * Math.max(g.h, o.h) || o.h > 2.6 * g.h || g.h > 2.6 * o.h) continue;
      const c = gap + 2.5 * dy; if (c < bd) { bd = c; best = o.i; }
    }
    if (best >= 0 && bd < cost[best]) { if (prev[best] >= 0) next[prev[best]] = -1; prev[best] = g.i; cost[best] = bd; next[g.i] = best; }
  }
  const lines = [];
  for (const g of G) {
    if (prev[g.i] >= 0) continue;
    const chain = []; let c = g.i; while (c >= 0) { chain.push(G[c]); c = next[c]; }
    if (chain.length >= 5) lines.push(chain);
  }
  return lines;
}
function polyFit(X, Y, deg) {
  const m = deg + 1, A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
  for (let i = 0; i < X.length; i++) { const p = []; for (let j = 0; j < m; j++) p.push(X[i] ** j); for (let r = 0; r < m; r++) { b[r] += p[r] * Y[i]; for (let c = 0; c < m; c++) A[r][c] += p[r] * p[c]; } }
  const s = solve(A, b); return s.every(Number.isFinite) ? s : null;
}
// Flytter hver kolonne opp/ned etter forskyvningsfeltet slik at tekstlinjene blir rette. Flere felt (runde 1, runde 2) settes sammen til én omsampling.
function fieldAt(M, fx, fy) {
  const K = M.K, R = M.R, G = M.G, gx = clamp(fx * K - .5, 0, K - 1), gy = clamp(fy * R - .5, 0, R - 1);
  const x0 = Math.min(K - 2, gx | 0), y0 = Math.min(R - 2, gy | 0), tx = gx - x0, ty = gy - y0, i = y0 * K + x0;
  return (G[i] * (1 - tx) + G[i + 1] * tx) * (1 - ty) + (G[i + K] * (1 - tx) + G[i + K + 1] * tx) * ty;
}
function dewarp(src, models) {
  const W = src.width, H = src.height, sd = g2d(src).getImageData(0, 0, W, H).data, out = mk(W, H), ox = out.getContext('2d'), od = ox.createImageData(W, H), o = od.data;
  // Ferdig interpolert per bildekolonne (R verdier hver), så hver piksel bare trenger én interpolasjon i høyden
  const ms = [...models].reverse().map(M => {
    const C = new Float32Array(W * M.R);
    for (let u = 0; u < W; u++) for (let j = 0; j < M.R; j++) C[u * M.R + j] = fieldAt(M, (u + .5) / W, (j + .5) / M.R) * H;
    return { C, R: M.R };
  });
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
    let y = v + .5;
    for (const { C, R } of ms) { let g = y / H * R - .5; g = g < 0 ? 0 : g > R - 1 ? R - 1 : g; const j0 = g < R - 1 ? g | 0 : R - 2, t = g - j0, q = u * R + j0; y += C[q] + (C[q + 1] - C[q]) * t; }
    y -= .5; y = y < 0 ? 0 : y > H - 1.001 ? H - 1.001 : y;
    const y0 = y | 0, f = y - y0, i = (y0 * W + u) * 4, j = i + W * 4, p = (v * W + u) * 4;
    o[p] = sd[i] + (sd[j] - sd[i]) * f; o[p + 1] = sd[i + 1] + (sd[j + 1] - sd[i + 1]) * f; o[p + 2] = sd[i + 2] + (sd[j + 2] - sd[i + 2]) * f; o[p + 3] = 255;
  }
  ox.putImageData(od, 0, 0); return out;
}
// Finner mørke bånd langs kantene (nabosiden, bordet, skygge fra boka) som skal skjæres bort.
function edgeTrim(d, w, h) {
  const col = new Float32Array(w), row = new Float32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, l = .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]; col[x] += l / h; row[y] += l / w; }
  const sc = [...col].sort((a, b) => a - b), sr = [...row].sort((a, b) => a - b), med = sc[w >> 1], thr = med * .62;
  const pc = sc[Math.floor(w * .9)], pr = sr[Math.floor(h * .9)];
  // Mørkt underlag helt ut til kanten, eller en grå skyggestripe (sidekanter i en bok) litt innenfor kanten
  const edge = (get, n, paper) => {
    const lim = Math.round(n * .07); let i = 0; while (i < lim && get(i) < thr) i++; if (i) return i;
    while (i < n * .025 && get(i) >= paper * .88) i++; const s = i;
    while (i < lim && get(i) < paper * .88) i++; const e = i;
    if (e - s < Math.max(2, n * .005) || e >= lim) return 0;
    return Math.max(1, e - Math.round(n * .01)); // stripen kan ligge helt inntil teksten: heller litt grått igjen enn avkuttet tekst (pad legges til under)
  };
  const l = edge(i => col[i], w, pc), r = edge(i => col[w - 1 - i], w, pc), t = edge(i => row[i], h, pr), b = edge(i => row[h - 1 - i], h, pr);
  const pad = (v, n) => v ? Math.min(v + Math.round(n * .005), Math.round(n * .08)) : 0;
  return { l: pad(l, w) / w, r: pad(r, w) / w, t: pad(t, h) / h, b: pad(b, h) / h };
}
function cropFrac(src, t) {
  if (!t || !(t.l || t.r || t.t || t.b)) return src;
  const x = Math.round(src.width * t.l), y = Math.round(src.height * t.t), w = Math.round(src.width * (1 - t.l - t.r)), h = Math.round(src.height * (1 - t.t - t.b));
  const c = mk(w, h); c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h); return c;
}
function rotateFine(src, rad) {
  const c = mk(src.width, src.height), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 2, c.height / 2); x.rotate(rad); x.imageSmoothingQuality = 'high'; x.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}
export function rot90(src, r) {
  if (!r) return src;
  const sw = r % 2, c = mk(sw ? src.height : src.width, sw ? src.width : src.height), x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate(r * Math.PI / 2); x.drawImage(src, -src.width / 2, -src.height / 2); return c;
}
// Skjerping tilpasset bokstavstørrelsen: en grov og en fin runde, bare på lysstyrken (gir ingen fargefrynser).
function sharpenL(L, W, H, ch, amt = 1) {
  const r = clamp(Math.round(ch / 10), 1, 4), b = boxBlur(L, W, H, r), b1 = r > 1 ? boxBlur(L, W, H, 1) : null, out = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) out[i] = L[i] + amt * (.9 * (L[i] - b[i]) + (b1 ? .35 * (L[i] - b1[i]) : 0));
  return out;
}
// «Magic»-forbedring: hvitt papir, mørk tekst. Svartpunkt fra de mørkeste pikslene, gamma gjør halvmørk (uskarp) tekst mørkere.
function enhance(d, W, H, ch, gray) {
  const n = W * H, L = new Float32Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const l = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2]; L[i] = l; hist[l > 255 ? 255 : l | 0]++; }
  let acc = 0, black = 0; for (let t = 0; t < 256; t++) { acc += hist[t]; if (acc > n * .004) { black = t; break; } }
  black = Math.min(110, black); const white = 236, lut = new Uint8ClampedArray(512);
  for (let v = 0; v < 512; v++) { const x = clamp((v - 128 - black) / (white - black), 0, 1); lut[v] = 255 * Math.pow(x, 1.35); }
  const S = sharpenL(L, W, H, ch || 12), f = v => lut[clamp(Math.round(v) + 128, 0, 511)];
  for (let i = 0; i < n; i++) {
    const p = i * 4, dl = S[i] - L[i];
    if (gray) { d[p] = d[p + 1] = d[p + 2] = f(S[i]); continue; }
    const r = f(d[p] + dl), g = f(d[p + 1] + dl), b = f(d[p + 2] + dl), l = .299 * r + .587 * g + .114 * b;
    d[p] = l + (r - l) * 1.2; d[p + 1] = l + (g - l) * 1.2; d[p + 2] = l + (b - l) * 1.2;
  }
}
// Sauvola: lokal terskel som tilpasser seg tekststørrelsen; myk overgang gir glatte bokstavkanter.
function sauvola(G, W, H, win, k = .22, R = 128, soft = 10) {
  const ds = Math.max(1, Math.round(win / 12)), sw = Math.ceil(W / ds), sh = Math.ceil(H / ds);
  const M = new Float32Array(sw * sh), Q = new Float32Array(sw * sh), C = new Float32Array(sw * sh);
  for (let y = 0; y < H; y++) { const cy = ((y / ds) | 0) * sw; for (let x = 0; x < W; x++) { const v = G[y * W + x], j = cy + ((x / ds) | 0); M[j] += v; Q[j] += v * v; C[j]++; } }
  for (let j = 0; j < M.length; j++) { M[j] /= C[j]; Q[j] /= C[j]; }
  const r = Math.max(1, Math.round(win / 2 / ds)), mm = boxBlur(M, sw, sh, r), qq = boxBlur(Q, sw, sh, r), T = new Float32Array(sw * sh);
  for (let j = 0; j < T.length; j++) { const sd = Math.sqrt(Math.max(0, qq[j] - mm[j] * mm[j])); T[j] = mm[j] * (1 + k * (sd / R - 1)); }
  const out = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) {
    const fy = clamp((y + .5) / ds - .5, 0, sh - 1), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = clamp((x + .5) / ds - .5, 0, sw - 1), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      const t = (T[y0 * sw + x0] * (1 - tx) + T[y0 * sw + x1] * tx) * (1 - ty) + (T[y1 * sw + x0] * (1 - tx) + T[y1 * sw + x1] * tx) * ty;
      const v = G[y * W + x]; out[y * W + x] = v > 215 ? 255 : (v - t + soft) * 255 / (2 * soft);
    }
  }
  return out;
}
// Fjerner prikkstøy og mørke striper langs kanten (rester av bordet utenfor arket).
function despeckle(out, W, H, minA) {
  if (W * H > 6e6) return;
  const m = new Uint8Array(W * H); for (let i = 0; i < m.length; i++) m[i] = out[i] < 128 ? 1 : 0;
  const { lab, stats } = components(m, W, H, true), kill = new Uint8Array(stats.length);
  for (let L = 1; L < stats.length; L++) {
    const s = stats[L], bw = s.x1 - s.x0 + 1, bh = s.y1 - s.y0 + 1;
    if (s.count < minA || (s.border && (bw < W * .03 || bh < H * .03))) kill[L] = 1;
  }
  for (let i = 0; i < lab.length; i++) if (lab[i] && kill[lab[i]]) out[i] = 255;
}
// Lager ferdig side. info (fra analyze) kan gjenbrukes mellom filterbytter.
// Retter ut buede linjer (inkluderer skjevhet) i to runder: runde 2 måler det som er igjen etter runde 1.
function geometry(src, info) {
  const m1 = info.model && info.model.bend >= .6 ? info.model : null; let c = src;
  if (m1) c = dewarp(src, [m1]); else if (Math.abs(info.angle) >= .3) c = rotateFine(src, -info.angle * Math.PI / 180);
  if (!info.post) info.post = analyze(c);
  const m2 = info.post.model && info.post.model.bend >= .6 ? info.post.model : null;
  if (m2) c = m1 ? dewarp(src, [m1, m2]) : dewarp(c, [m2]);
  return c;
}
// Gjør alt utenfor tekstområdet (pluss en marg) hvitt, med myk overgang: fjerner grå skygger og bokkanter i margen.
function whiten(d, W, H, box, ch) {
  const m = 2 * ch, f = Math.max(2, ch), X0 = box.x0 * W - m, X1 = box.x1 * W + m, Y0 = box.y0 * H - m, Y1 = box.y1 * H + m;
  for (let y = 0; y < H; y++) {
    const dy = Math.max(Y0 - y, 0, y - Y1);
    for (let x = 0; x < W; x++) {
      const dx = Math.max(X0 - x, 0, x - X1); if (!dx && !dy) continue;
      const a = Math.min(1, Math.hypot(dx, dy) / f), p = (y * W + x) * 4;
      d[p] += (255 - d[p]) * a; d[p + 1] += (255 - d[p + 1]) * a; d[p + 2] += (255 - d[p + 2]) * a;
    }
  }
}
export function process(warped, filter, rot, info) {
  info = info || analyze(warped);
  let c = geometry(warped, info);
  const P = info.post, t = P.trim || {}, u = P.cut || {}, cr = { l: Math.max(t.l || 0, u.l || 0), r: Math.max(t.r || 0, u.r || 0), t: Math.max(t.t || 0, u.t || 0), b: Math.max(t.b || 0, u.b || 0) };
  c = cropFrac(c, cr);
  const bw = 1 - cr.l - cr.r, bh = 1 - cr.t - cr.b, box = P.box && { x0: (P.box.x0 - cr.l) / bw, x1: (P.box.x1 - cr.l) / bw, y0: (P.box.y0 - cr.t) / bh, y1: (P.box.y1 - cr.t) / bh };
  if (filter === 'orig') return { canvas: rot90(c, rot), info };
  let ch = info.charH;
  if (filter === 'doc' && ch && ch < 14) {
    const f = Math.min(2, 16 / ch);
    if (c.width * c.height * f * f <= 9e6) { const u = mk(c.width * f, c.height * f), ux = u.getContext('2d'); ux.imageSmoothingQuality = 'high'; ux.drawImage(c, 0, 0, u.width, u.height); c = u; ch *= f; }
  }
  const W = c.width, H = c.height, id = normalize(c), d = id.data, n = W * H;
  if (filter === 'magic' || filter === 'gray') enhance(d, W, H, ch, filter === 'gray');
  else {
    const L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = .299 * d[i * 4] + .587 * d[i * 4 + 1] + .114 * d[i * 4 + 2];
    const G = Uint8ClampedArray.from(sharpenL(L, W, H, ch || 12, .8));
    const win = clamp(Math.round(ch ? ch * 2.5 : Math.min(W, H) / 40) | 1, 15, 151);
    const out = sauvola(G, W, H, win);
    despeckle(out, W, H, Math.max(3, Math.round((ch ? ch * .12 : 2) ** 2)));
    for (let i = 0; i < n; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = out[i];
  }
  if (box) whiten(d, W, H, box, ch || 12);
  const o = mk(W, H); o.getContext('2d').putImageData(id, 0, 0);
  return { canvas: rot90(o, rot), info };
}
