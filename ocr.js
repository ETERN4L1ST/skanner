// Tekstgjenkjenning med Tesseract.js (norsk + engelsk). Lastes først når den trengs; språkdata lagres på enheten etter første gang.
const SRC = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let worker = null, starting = null, onMsg = () => {};

function loadScript() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = SRC; s.crossOrigin = 'anonymous';
    s.onload = res; s.onerror = () => rej(new Error('Fikk ikke lastet tekstgjenkjenningen. Den trenger nett første gang.'));
    document.head.appendChild(s);
  });
}
async function getWorker() {
  if (worker) return worker;
  if (!starting) starting = (async () => {
    await loadScript();
    worker = await window.Tesseract.createWorker('nor+eng', 1, { logger: m => onMsg(m) });
    return worker;
  })().catch(e => { starting = null; throw e; });
  return starting;
}
// progress(fase, andel 0..1)
export async function ocrPage(blob, progress = () => {}) {
  onMsg = m => {
    if (m.status === 'recognizing text') progress('read', m.progress || 0);
    else if (/load|initializ/i.test(m.status || '')) progress('load', m.progress || 0);
  };
  const w = await getWorker();
  const { data } = await w.recognize(blob, {}, { text: true, blocks: true });
  const words = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const wd of l.words || []) {
    const t = (wd.text || '').trim(); if (t) words.push([t, wd.bbox.x0, wd.bbox.y0, wd.bbox.x1, wd.bbox.y1, Math.round(wd.confidence)]);
  }
  if (!words.length && data.words) for (const wd of data.words) { const t = (wd.text || '').trim(); if (t) words.push([t, wd.bbox.x0, wd.bbox.y0, wd.bbox.x1, wd.bbox.y1, Math.round(wd.confidence)]); }
  const unsure = words.filter(w2 => w2[5] < 60).length;
  return { text: (data.text || '').trim(), words, unsure, conf: Math.round(data.confidence || 0) };
}
