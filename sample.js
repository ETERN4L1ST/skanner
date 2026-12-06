// Eksempelbilde: en kvittering fotografert skrått, laget med ekte kameraperspektiv (for å prøve appen uten kamera).
import { mk, homog } from './img.js';

export async function sampleShot() {
  try { await Promise.all([document.fonts.load('800 40px Archivo'), document.fonts.load('26px Archivo')]); } catch (e) { }
  const DW = 850, DH = 1100, doc = mk(DW, DH), x = doc.getContext('2d');
  x.fillStyle = '#f6f5ef'; x.fillRect(0, 0, DW, DH);
  x.save(); x.translate(DW / 2, DH / 2); x.rotate(1.6 * Math.PI / 180); x.translate(-DW / 2, -DH / 2); // litt skjev utskrift
  x.fillStyle = '#1b1b1b'; x.font = '800 58px Archivo, sans-serif'; x.fillText('Kvittering', 70, 140);
  x.font = '26px Archivo, sans-serif'; x.fillStyle = '#4a4a4a';
  x.fillText('Nordlys Verksted AS · Storgata 12, 0155 Oslo', 70, 195); x.fillText('06.12.2026 · Kvittering nr. 20418', 70, 235);
  x.fillStyle = '#1b1b1b'; x.fillRect(70, 280, 710, 3);
  const rows = [['Skrutrekkersett, 6 deler', '249,00'], ['Treskruer 4×40 mm, 200 stk', '89,90'], ['Malerteip 48 mm', '54,50'], ['Pensel 50 mm', '79,00'], ['Sandpapir P120, 10 ark', '65,00']];
  x.font = '30px Archivo, sans-serif';
  rows.forEach(([a, b], i) => { x.textAlign = 'left'; x.fillText(a, 70, 345 + i * 62); x.textAlign = 'right'; x.fillText(b, 780, 345 + i * 62); });
  x.fillRect(70, 640, 710, 3); x.font = '800 36px Archivo, sans-serif'; x.textAlign = 'left'; x.fillText('Sum', 70, 705); x.textAlign = 'right'; x.fillText('kr 537,40', 780, 705);
  x.font = '26px Archivo, sans-serif'; x.fillStyle = '#4a4a4a'; x.textAlign = 'left'; x.fillText('Herav mva 25 %', 70, 755); x.textAlign = 'right'; x.fillText('107,48', 780, 755);
  x.textAlign = 'left'; x.fillText('Betalt med kort · Takk for handelen!', 70, 880);
  x.save(); x.translate(640, 960); x.rotate(-.2); x.strokeStyle = '#2357ff'; x.fillStyle = '#2357ff'; x.lineWidth = 5; x.strokeRect(-110, -42, 220, 84);
  x.font = '800 44px Archivo, sans-serif'; x.textAlign = 'center'; x.fillText('BETALT', 0, 16); x.restore();
  x.restore();

  // Kamera: brennvidde 1700 px, bildesenter i midten, arket vippet bakover og litt vridd
  const W = 1500, H = 2000, f = 1700, Z = 1750, rx = -24 * Math.PI / 180, ry = 9 * Math.PI / 180, rz = 5 * Math.PI / 180;
  const proj = ([X, Y]) => {
    let y = Y * Math.cos(rx), z = Y * Math.sin(rx); const x1 = X;
    const x2 = x1 * Math.cos(ry) + z * Math.sin(ry); z = -x1 * Math.sin(ry) + z * Math.cos(ry);
    const x3 = x2 * Math.cos(rz) - y * Math.sin(rz); y = x2 * Math.sin(rz) + y * Math.cos(rz);
    return [f * x3 / (z + Z) + W / 2, f * (y + 30) / (z + Z) + H / 2];
  };
  const q = [[-DW / 2, -DH / 2], [DW / 2, -DH / 2], [DW / 2, DH / 2], [-DW / 2, DH / 2]].map(proj);
  const c = mk(W, H), y = c.getContext('2d'), g = y.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#5d3b25'); g.addColorStop(1, '#2b1a10'); y.fillStyle = g; y.fillRect(0, 0, W, H);
  let s = 11; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 140; i++) { y.strokeStyle = `rgba(0,0,0,${.05 + rnd() * .14})`; y.lineWidth = 1 + rnd() * 4; y.beginPath(); const v = rnd() * H; y.moveTo(0, v); y.bezierCurveTo(500, v + rnd() * 60 - 30, 1000, v + rnd() * 60 - 30, W, v + rnd() * 40 - 20); y.stroke(); }
  y.save(); y.shadowColor = 'rgba(0,0,0,.55)'; y.shadowBlur = 50; y.shadowOffsetY = 22; y.fillStyle = '#ddd';
  y.beginPath(); y.moveTo(...q[0]); q.slice(1).forEach(p => y.lineTo(...p)); y.closePath(); y.fill(); y.restore();
  const m = homog(q, [[0, 0], [DW, 0], [DW, DH], [0, DH]]), dd = x.getImageData(0, 0, DW, DH).data;
  const x0 = Math.floor(Math.min(...q.map(p => p[0]))), y0 = Math.floor(Math.min(...q.map(p => p[1]))), x1 = Math.ceil(Math.max(...q.map(p => p[0]))), y1 = Math.ceil(Math.max(...q.map(p => p[1])));
  const im = y.getImageData(x0, y0, x1 - x0, y1 - y0), o = im.data, bw = x1 - x0;
  for (let j = 0; j < y1 - y0; j++) for (let i = 0; i < bw; i++) {
    const X = i + x0, Y = j + y0, z = m[6] * X + m[7] * Y + 1, u = (m[0] * X + m[1] * Y + m[2]) / z, v = (m[3] * X + m[4] * Y + m[5]) / z;
    if (u < 0 || v < 0 || u >= DW - 1 || v >= DH - 1) continue;
    const si = ((v | 0) * DW + (u | 0)) * 4, p = (j * bw + i) * 4, sh = .6 + .4 * Math.min(1, (u / DW) * .55 + (1 - v / DH) * .6);
    o[p] = dd[si] * sh; o[p + 1] = dd[si + 1] * sh * .97; o[p + 2] = dd[si + 2] * sh * .88;
  }
  y.putImageData(im, x0, y0);
  return c;
}
