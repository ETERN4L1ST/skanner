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
  const w = s.width, h = s.height, n = w * h, trim = edgeTrim(g2d(s).getImageData(0, 0, w, h).data, w, h);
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
    if (s2.count >= 4 && bh >= ch * .55 && bh <= ch * 2.6 && bw < w / 3) blobs.push(s2);
  }
  const lines = textLines(blobs, ch), model = fitSheet(lines, ch, w, h);
  return { charH: ch / k, angle, words: glyphs.length, model, trim, lines: lines.length };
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
const polyVal = (c, x) => { let s = 0, p = 1; for (const a of c) { s += a * p; p *= x; } return s; };
// Tilpasser en jevn bueflate til tekstlinjene: hvor mye hver piksel må flyttes opp/ned for at linjene skal bli rette.
function fitSheet(lines, ch, w, h) {
  const xc = w / 2, rows = [], tg = []; let xmin = 0, xmax = 0, vmin = 1, vmax = -1, used = 0;
  for (const L of lines) {
    const xs = L.map(b => (b.x0 + b.x1) / 2), ys = L.map(b => b.cy), lo = Math.min(...xs), hi = Math.max(...xs);
    if (hi - lo < w * .2 || xc < lo - w * .12 || xc > hi + w * .12) continue;
    const deg = hi - lo > w * .4 ? 2 : 1; let idx = xs.map((_, i) => i), c = null;
    for (let it = 0; it < 3; it++) {
      c = polyFit(idx.map(i => (xs[i] - xc) / w), idx.map(i => ys[i]), deg); if (!c) break;
      const keep = idx.filter(i => Math.abs(polyVal(c, (xs[i] - xc) / w) - ys[i]) < Math.max(.3 * ch, 1));
      if (keep.length === idx.length || keep.length < 5) break; idx = keep;
    }
    if (!c || idx.length < 5) continue;
    let rr = 0; for (const i of idx) rr += (polyVal(c, (xs[i] - xc) / w) - ys[i]) ** 2;
    if (Math.sqrt(rr / idx.length) > .3 * ch) continue;
    const V = c[0] / h - .5;
    for (let t = 0; t <= 10; t++) { const X = (lo + (hi - lo) * t / 10 - xc) / w; rows.push([X, V]); tg.push((polyVal(c, X) - c[0]) / h); xmin = Math.min(xmin, X); xmax = Math.max(xmax, X); }
    vmin = Math.min(vmin, V); vmax = Math.max(vmax, V); used++;
  }
  if (used < 4 || vmax - vmin < .2) return null;
  const basis = (X, V) => { const r = []; for (let j = 1; j <= 3; j++) for (let k = 0; k <= 2; k++) r.push(X ** j * V ** k); return r; };
  const A = Array.from({ length: 9 }, () => new Array(9).fill(0)), b = new Array(9).fill(0);
  rows.forEach(([X, V], i) => { const p = basis(X, V); for (let r = 0; r < 9; r++) { b[r] += p[r] * tg[i]; for (let q = 0; q < 9; q++) A[r][q] += p[r] * p[q]; } });
  for (let r = 0; r < 9; r++) A[r][r] += 1e-9;
  const c = solve(A, b); if (!c.every(Number.isFinite)) return null;
  let res = 0; rows.forEach(([X, V], i) => { const p = basis(X, V); res += (p.reduce((s, v, j) => s + v * c[j], 0) - tg[i]) ** 2; });
  if (Math.sqrt(res / rows.length) * h > .35 * ch) return null;
  const M = { c, xmin, xmax, vmin: vmin - .06, vmax: vmax + .06 }; let maxPx = 0;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) maxPx = Math.max(maxPx, Math.abs(sheetD(M, xmin + (xmax - xmin) * i / 10, M.vmin + (M.vmax - M.vmin) * j / 10)) * h);
  if (maxPx > h * .12) return null;
  M.bend = maxPx / ch; // hvor mye linjene bøyde seg, målt i bokstavhøyder
  return M;
}
function sheetD(M, X, V) {
  X = clamp(X, M.xmin, M.xmax); V = clamp(V, M.vmin, M.vmax); const c = M.c;
  return (c[0] + c[1] * V + c[2] * V * V) * X + (c[3] + c[4] * V + c[5] * V * V) * X * X + (c[6] + c[7] * V + c[8] * V * V) * X * X * X;
}
// Flytter hver kolonne opp/ned etter bueflaten slik at tekstlinjene blir rette.
function dewarp(src, M) {
  const W = src.width, H = src.height, sd = g2d(src).getImageData(0, 0, W, H).data, out = mk(W, H), ox = out.getContext('2d'), od = ox.createImageData(W, H), o = od.data;
  const X = new Float32Array(W), X2 = new Float32Array(W), X3 = new Float32Array(W), E = new Float32Array(W), c = M.c;
  // Utenfor tekstområdet fortsetter flaten rett ut (samme helning som ved kanten av teksten)
  for (let u = 0; u < W; u++) { const x0 = (u + .5 - W / 2) / W, x = clamp(x0, M.xmin, M.xmax); X[u] = x; X2[u] = x * x; X3[u] = x * x * x; E[u] = x0 - x; }
  for (let v = 0; v < H; v++) {
    const V = clamp((v + .5) / H - .5, M.vmin, M.vmax), a1 = (c[0] + c[1] * V + c[2] * V * V) * H, a2 = (c[3] + c[4] * V + c[5] * V * V) * H, a3 = (c[6] + c[7] * V + c[8] * V * V) * H;
    for (let u = 0; u < W; u++) {
      let y = v + a1 * X[u] + a2 * X2[u] + a3 * X3[u] + (E[u] ? E[u] * (a1 + 2 * a2 * X[u] + 3 * a3 * X2[u]) : 0); y = y < 0 ? 0 : y > H - 1.001 ? H - 1.001 : y;
      const y0 = y | 0, f = y - y0, i = (y0 * W + u) * 4, j = i + W * 4, p = (v * W + u) * 4;
      o[p] = sd[i] + (sd[j] - sd[i]) * f; o[p + 1] = sd[i + 1] + (sd[j + 1] - sd[i + 1]) * f; o[p + 2] = sd[i + 2] + (sd[j + 2] - sd[i + 2]) * f; o[p + 3] = 255;
    }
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
export function process(warped, filter, rot, info) {
  info = info || analyze(warped);
  let c = warped;
  if (info.model && info.model.bend >= .6) c = dewarp(c, info.model); // retter ut buede linjer (inkluderer skjevhet)
  else if (Math.abs(info.angle) >= .3) c = rotateFine(c, -info.angle * Math.PI / 180);
  c = cropFrac(c, info.trim);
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
  const o = mk(W, H); o.getContext('2d').putImageData(id, 0, 0);
  return { canvas: rot90(o, rot), info };
}
