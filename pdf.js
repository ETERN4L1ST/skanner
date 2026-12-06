// Lager PDF med sidebildene (JPEG) og, når teksten er lest, et usynlig tekstlag slik at PDF-en blir søkbar.
const A4 = [595.28, 841.89];
const WIN = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99 };
const ascii = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
function pdfStr(s) {
  const out = [40];
  for (const ch of s) {
    let c = WIN[ch] ?? ch.codePointAt(0);
    if (!WIN[ch] && (c > 255 || (c >= 0x80 && c < 0xa0) || c < 32)) c = 63;
    if (c === 40 || c === 41 || c === 92) out.push(92);
    out.push(c);
  }
  out.push(41); return new Uint8Array(out);
}
let mctx = null;
const em = t => { if (!mctx) { mctx = document.createElement('canvas').getContext('2d'); mctx.font = '100px Helvetica, Arial, sans-serif'; } return mctx.measureText(t).width / 100; };
const concat = parts => { const n = parts.reduce((s, p) => s + p.length, 0), u = new Uint8Array(n); let o = 0; for (const p of parts) { u.set(p, o); o += p.length; } return u; };

export async function makePdf(pages, { fit = 'a4', title = '' } = {}) {
  const parts = [], offs = []; let len = 0;
  const add = x => { const u = typeof x === 'string' ? ascii(x) : x; parts.push(u); len += u.length; };
  const f = v => (+v).toFixed(2), N = pages.length;
  add(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]));
  offs[1] = len; add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offs[2] = len; add(`2 0 obj\n<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + 3 * i} 0 R`).join(' ')}] /Count ${N} >>\nendobj\n`);
  offs[3] = len; add('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');
  offs[4] = len; add('4 0 obj\n<< /Title '); add(pdfStr(title)); add(' /Producer (Lommeskanner) >>\nendobj\n');
  for (let i = 0; i < N; i++) {
    const p = pages[i], bytes = new Uint8Array(await p.out.arrayBuffer()), land = p.w > p.h;
    let pw, ph, dw, dh;
    if (fit === 'a4') { pw = land ? A4[1] : A4[0]; ph = land ? A4[0] : A4[1]; const s = Math.min(pw / p.w, ph / p.h); dw = p.w * s; dh = p.h * s; }
    else { const s = A4[1] / Math.max(p.w, p.h); pw = dw = p.w * s; ph = dh = p.h * s; }
    const dx = (pw - dw) / 2, dy = (ph - dh) / 2, sc = dw / p.w;
    const cs = [ascii(`q ${f(dw)} 0 0 ${f(dh)} ${f(dx)} ${f(dy)} cm /Im0 Do Q\n`)];
    const words = p.ocr?.words || [];
    if (words.length) {
      cs.push(ascii('BT 3 Tr\n'));
      for (const [t, x0, y0, x1, y1] of words) {
        const bw = (x1 - x0) * sc, bh = (y1 - y0) * sc; if (!t || bw <= 0 || bh <= 0) continue;
        const fs = bh * .9, nat = em(t) * fs, tz = nat > 0 ? 100 * bw / nat : 100;
        cs.push(ascii(`/F1 ${f(fs)} Tf ${f(tz)} Tz 1 0 0 1 ${f(dx + x0 * sc)} ${f(dy + (p.h - y1) * sc + bh * .18)} Tm `), pdfStr(t + ' '), ascii(' Tj\n'));
      }
      cs.push(ascii('ET\n'));
    }
    const content = concat(cs), o = 5 + 3 * i;
    offs[o] = len; add(`${o} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pw)} ${f(ph)}] /Resources << /XObject << /Im0 ${o + 1} 0 R >> /Font << /F1 3 0 R >> >> /Contents ${o + 2} 0 R >>\nendobj\n`);
    offs[o + 1] = len; add(`${o + 1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`); add(bytes); add('\nendstream\nendobj\n');
    offs[o + 2] = len; add(`${o + 2} 0 obj\n<< /Length ${content.length} >>\nstream\n`); add(content); add('\nendstream\nendobj\n');
  }
  const xr = len, tot = 5 + 3 * N;
  add(`xref\n0 ${tot}\n0000000000 65535 f \n${offs.slice(1).map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${tot} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xr}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
