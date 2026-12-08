import { mk, toBlob, toCanvas, detectQuad, detect, fallbackQuad, order, convex, warp, process, sharpness } from './img.js';
import { makePdf } from './pdf.js';
import { ocrPage } from './ocr.js';
import * as db from './db.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const tick = () => new Promise(r => setTimeout(r, 30));
const pad = n => String(n).padStart(2, '0');
const nb = v => String(v).replace('.', ',');
const FILTERS = [['magic', 'Forbedret', 'Fjerner skygger og gjør fargene klarere'], ['doc', 'Tekst', 'Skarp svart tekst på hvitt – best for lesing og tekstgjenkjenning'], ['gray', 'Gråtone', 'Jevnt lys i gråtoner'], ['orig', 'Original', 'Bare beskåret og rettet opp']];
const IC = {
  l: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>', r: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
};
const ls = {
  get(k, d) { try { const v = localStorage.getItem('ls.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('ls.' + k, JSON.stringify(v)); } catch (e) { } }
};
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const S = { docs: [], doc: null, cur: null, mode: 'crop', stack: ['lib'] };
const urls = new WeakMap();
const urlOf = b => { let u = urls.get(b); if (!u) { u = URL.createObjectURL(b); urls.set(b, u); } return u; };
const fname = d => (d.name || '').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Skanning';

/* ---------- små UI-hjelpere ---------- */
function busy(t) { $('#busyT').textContent = t; $('#busy').classList.add('on'); }
const unbusy = () => $('#busy').classList.remove('on');
let toastTimer = 0, undoFn = null;
function toast(t, undo, ms) {
  clearTimeout(toastTimer); $('#toastT').textContent = t; undoFn = undo || null; $('#toastB').hidden = !undo;
  $('#toast').classList.add('on'); toastTimer = setTimeout(() => $('#toast').classList.remove('on'), ms || (undo ? 6000 : 3400));
}
// Uskarpe deler kan ikke rettes i ettertid – si fra med en gang, mens arket ligger der
const BLUR_AT = { top: 'Øverste del', bottom: 'Nederste del', mid: 'En del' };
function blurWarn(info, n) {
  const b = info && info.blur; if (!b || !b.bad) return false;
  toast(`${n ? `Side ${n}: ` : ''}${BLUR_AT[b.where]} av siden er uskarp. Ta bildet på nytt: hold telefonen rett over siden, litt lenger unna, og vent til den har fokusert.`, null, 8000);
  return true;
}
$('#toastB').onclick = () => { const f = undoFn; undoFn = null; $('#toast').classList.remove('on'); f && f(); };

/* ---------- navigasjon (tilbakeknappen på telefonen fungerer) ---------- */
const VIEWS = { lib: '#vLib', doc: '#vDoc', cam: '#vCam', ed: '#vEd', txt: '#vTxt' };
const top = () => S.stack[S.stack.length - 1];
function show(v) { for (const [k, sel] of Object.entries(VIEWS)) $(sel).classList.toggle('on', k === v); enter(v); }
function enter(v) { if (v === 'lib') renderLib(); else if (v === 'doc') renderDoc(); else if (v === 'txt') renderTxt(); else if (v === 'cam') startCam(); else if (v === 'ed') edEnter(); }
function leave(v) { if (v === 'cam') stopCam(); else if (v === 'ed') { S.cur = null; $('#pvBox').replaceChildren(); } else if (v === 'doc') dropEmpty(); }
function go(v) { S.stack.push(v); history.pushState({ d: S.stack.length }, ''); show(v); }
function replace(v) { const old = S.stack.pop(); S.stack.push(v); history.replaceState({ d: S.stack.length }, ''); leave(old); show(v); }
function back() { if (S.stack.length > 1) history.back(); }
function backTo(v) { const i = S.stack.lastIndexOf(v, S.stack.length - 2); if (i >= 0) history.go(i - (S.stack.length - 1)); else replace(v); }
addEventListener('popstate', e => {
  const d = Math.max(1, e.state?.d || 1); if (d >= S.stack.length) return;
  while (S.stack.length > d) leave(S.stack.pop());
  closeModals(); show(top());
});
history.replaceState({ d: 1 }, '');

/* ---------- lagring ---------- */
let persistAsked = false;
async function saveDoc(doc) {
  doc.updated = Date.now(); if (!S.docs.includes(doc)) S.docs.push(doc);
  try { await db.putDoc(doc); } catch (e) { console.error(e); toast('Kunne ikke lagre på telefonen. Er lagringen full?'); }
  if (!persistAsked) { persistAsked = true; navigator.storage?.persist?.().catch(() => { }); }
}
function newDoc() {
  const d = new Date();
  S.doc = { id: uid(), name: `Skanning ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} kl. ${pad(d.getHours())}.${pad(d.getMinutes())}`, created: Date.now(), updated: Date.now(), pages: [] };
  S.docs.push(S.doc); return S.doc;
}
function dropEmpty() { const d = S.doc; if (d && !d.pages.length) { S.docs = S.docs.filter(x => x !== d); db.delDoc(d.id).catch(() => { }); S.doc = null; } }

/* ---------- bibliotek ---------- */
const fmtDate = t => new Date(t).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short', year: 'numeric' });
function installTip() {
  if (isStandalone()) return '';
  if (isIOS) return '<div class="tip"><b>Legg appen på Hjem-skjermen</b>Trykk på Del-knappen i Safari og velg «Legg til på Hjem-skjerm». Da åpnes skanneren som en egen app.</div>';
  return '<div class="tip"><b>Installer som app</b>Trykk «Installer» øverst, eller velg «Installer app» / «Legg til på startskjermen» i nettlesermenyen.</div>';
}
function renderLib() {
  const q = $('#q').value.trim().toLowerCase(), all = S.docs.filter(d => d.pages.length).sort((a, b) => b.updated - a.updated), m = $('#libMain');
  if (!all.length) {
    m.innerHTML = `<div class="empty"><svg class="art" viewBox="0 0 360 230" aria-hidden="true">
      <ellipse cx="180" cy="214" rx="150" ry="10" fill="currentColor" opacity=".08"/>
      <g transform="rotate(-6 170 120)"><rect x="96" y="40" width="150" height="176" fill="#fff" stroke="#00000018"/>${[96, 112, 80, 104, 116, 70, 90].map((w, i) => `<rect x="114" y="${78 + i * 17}" width="${w}" height="6" rx="3" fill="#c9c9c3"/>`).join('')}<rect x="114" y="56" width="62" height="10" rx="3" fill="#151515"/></g>
      <rect x="70" y="8" width="210" height="216" rx="26" fill="none" stroke="currentColor" stroke-width="5" opacity=".85"/>
      <g fill="none" stroke="#e8c400" stroke-width="7" stroke-linecap="round"><path d="M92 58V34h24M248 34h24v24M272 186v24h-24M116 210H92v-24"/></g></svg>
      <h2>Legg arket på et mørkt underlag og trykk Skann</h2>
      <p>Kameraet viser en gul ramme rundt arket før du tar bildet. Appen retter opp siden, gjør teksten skarp og kan lese teksten for deg. Alt lagres bare på denne telefonen.</p>
      <button class="linkbtn" id="demo">Prøv med et eksempelbilde</button>${installTip()}</div>`;
    return;
  }
  const rows = [];
  for (const d of all) {
    let snip = '';
    if (q) {
      const inName = d.name.toLowerCase().includes(q), tp = d.pages.find(p => p.ocr?.text?.toLowerCase().includes(q));
      if (!inName && !tp) continue;
      if (tp) {
        const t = tp.ocr.text.replace(/\s+/g, ' '), i = t.toLowerCase().indexOf(q);
        if (i >= 0) { const a = Math.max(0, i - 30); snip = `<span class="sn">${a ? '…' : ''}${esc(t.slice(a, i))}<mark>${esc(t.slice(i, i + q.length))}</mark>${esc(t.slice(i + q.length, i + q.length + 60))}</span>`; }
      }
    }
    const n = d.pages.length;
    rows.push(`<button class="doc" data-doc="${esc(d.id)}"><span class="th"><img src="${urlOf(d.pages[0].out)}" alt=""></span><span class="dn">${esc(d.name)}</span><span class="dm">${n} ${n === 1 ? 'side' : 'sider'} · ${fmtDate(d.updated)}${d.pages.some(p => p.ocr) ? '<span class="tag">Tekst</span>' : ''}</span>${snip}</button>`);
  }
  m.innerHTML = rows.length ? `<div class="docs">${rows.join('')}</div><p class="foot" id="usage"></p>` : `<div class="empty"><p>Ingen dokumenter inneholder «${esc(q)}».</p></div>`;
  navigator.storage?.estimate?.().then(e => { const el = $('#usage'); if (el && e.usage) el.textContent = `${nb((e.usage / 1048576).toFixed(1))} MB lagret på denne enheten`; }).catch(() => { });
}
$('#q').addEventListener('input', renderLib);
$('#libMain').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'demo') {
    newDoc(); go('doc'); busy('Lager eksempelbilde…'); await tick();
    const { sampleShot } = await import('./sample.js'); const img = await sampleShot(), src = await toBlob(img, 'image/jpeg', .92); unbusy();
    openEditor({ id: null, src, img, corners: detect(img), filter: ls.get('filter', 'magic'), rot: 0 }, 'crop', false);
    toast('Eksempel: en kvittering fotografert skrått på et bord'); return;
  }
  if (b.dataset.doc) { S.doc = S.docs.find(d => d.id === b.dataset.doc); if (S.doc) go('doc'); }
});
$('#libCam').onclick = () => { newDoc(); go('doc'); go('cam'); };
$('#libGal').onclick = () => { newDoc(); go('doc'); $('#galIn').click(); };

/* ---------- dokument ---------- */
function renderDoc() {
  const d = S.doc; if (!d) return;
  $('#docName').value = d.name; const n = d.pages.length; $('#dTxt').disabled = $('#dShare').disabled = !n;
  if (!n) { $('#docMain').innerHTML = '<div class="empty"><h2>Ingen sider ennå</h2><p>Ta bilde av dokumentet med kameraet, eller hent bilder du allerede har tatt.</p><button class="btn pri" id="eCam">Åpne kameraet</button></div>'; return; }
  $('#docMain').innerHTML = `<div class="grid">${d.pages.map((p, i) => `<div class="card"><button class="sheetb" data-edit="${i}" aria-label="Rediger side ${i + 1}"><img src="${urlOf(p.out)}" alt=""></button>${p.ocr ? '<span class="tt">Tekst</span>' : ''}
    <div class="meta"><button class="ib" data-mv="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Flytt side ${i + 1} fremover">${IC.l}</button><span>Side ${i + 1}</span><button class="ib" data-mv="${i}" data-d="1" ${i < n - 1 ? '' : 'disabled'} aria-label="Flytt side ${i + 1} bakover">${IC.r}</button></div>
    <button class="ib del" data-del="${i}" aria-label="Slett side ${i + 1}">${IC.del}</button></div>`).join('')}
    <button class="add" id="addCard"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Ny side</button></div>`;
}
$('#docMain').addEventListener('click', e => {
  const b = e.target.closest('button'), d = S.doc; if (!b || !d) return;
  if (b.id === 'eCam' || b.id === 'addCard') { go('cam'); return; }
  if (b.dataset.edit != null) { editPage(+b.dataset.edit); return; }
  if (b.dataset.mv != null) { const i = +b.dataset.mv, j = i + +b.dataset.d; [d.pages[i], d.pages[j]] = [d.pages[j], d.pages[i]]; saveDoc(d); renderDoc(); return; }
  if (b.dataset.del != null) {
    const i = +b.dataset.del, p = d.pages.splice(i, 1)[0]; saveDoc(d); renderDoc();
    toast(`Side ${i + 1} slettet`, () => { d.pages.splice(Math.min(i, d.pages.length), 0, p); saveDoc(d); if (top() === 'doc') renderDoc(); });
  }
});
let nameTimer = 0;
$('#docName').addEventListener('input', () => { const d = S.doc; if (!d) return; d.name = $('#docName').value; clearTimeout(nameTimer); if (d.pages.length) nameTimer = setTimeout(() => saveDoc(d), 500); });
$('#docName').addEventListener('blur', () => { const d = S.doc; if (d && !d.name.trim()) { d.name = 'Skanning'; $('#docName').value = d.name; } });
$('#docDel').onclick = () => { $('#cfN').textContent = `«${S.doc?.name || ''}» og alle sidene blir slettet fra telefonen. Dette kan ikke angres.`; $('#confM').classList.add('on'); };
$('#cfYes').onclick = async () => {
  const d = S.doc; closeModals(); if (!d) return;
  S.docs = S.docs.filter(x => x !== d); await db.delDoc(d.id).catch(() => { }); d.pages = []; back(); toast('Dokumentet er slettet');
};
$('#dCam').onclick = () => go('cam');
$('#dGal').onclick = () => $('#galIn').click();
$('#dTxt').onclick = () => { go('txt'); if (!OCR.running && S.doc.pages.some(p => !p.ocr)) { OCR.err = ''; runOcr(S.doc); } };
$('#dShare').onclick = openShare;

/* ---------- import fra bilder ---------- */
async function importFiles(files) {
  files = [...files]; const doc = S.doc; if (!files.length || !doc) return;
  const fromCam = top() === 'cam', filter = ls.get('filter', 'magic');
  try {
    if (files.length === 1) {
      busy('Leser bildet…'); await tick();
      const img = await toCanvas(files[0]), src = await toBlob(img, 'image/jpeg', .92); unbusy();
      openEditor({ id: null, src, img, corners: detect(img), filter, rot: 0 }, 'crop', fromCam);
    } else {
      for (let i = 0; i < files.length; i++) {
        busy(`Behandler side ${i + 1} av ${files.length}…`); await tick();
        const img = await toCanvas(files[i]), src = await toBlob(img, 'image/jpeg', .92);
        await commitPage(doc, { id: null, src, img, corners: detect(img), filter, rot: 0 });
      }
      unbusy(); if (fromCam) back(); else renderDoc();
      toast(`${files.length} sider lagt til. Trykk på en side for å justere den.`);
    }
  } catch (e) { console.error(e); unbusy(); toast('Kunne ikke lese bildet. Prøv JPG eller PNG.'); }
}
$('#camIn').onchange = e => { importFiles(e.target.files); e.target.value = ''; };
$('#galIn').onchange = e => { importFiles(e.target.files); e.target.value = ''; };

async function commitPage(doc, c) {
  if (!c.warped) { c.warped = warp(c.img, c.corners); c.info = null; }
  const { canvas, info } = process(c.warped, c.filter, c.rot, c.info); c.info = info;
  const out = await toBlob(canvas, 'image/jpeg', .9);
  const rec = { id: c.id || uid(), src: c.src, corners: c.corners.map(p => [p[0], p[1]]), filter: c.filter, rot: c.rot, out, w: canvas.width, h: canvas.height, ocr: null };
  const i = doc.pages.findIndex(p => p.id === rec.id); if (i >= 0) doc.pages[i] = rec; else doc.pages.push(rec);
  await saveDoc(doc); return rec;
}
async function editPage(i) {
  const p = S.doc.pages[i]; busy('Åpner siden…'); await tick();
  try {
    const img = await toCanvas(p.src), c = { id: p.id, src: p.src, img, corners: p.corners.map(a => [...a]), filter: p.filter, rot: p.rot };
    c.warped = warp(img, c.corners); unbusy(); openEditor(c, 'adj', false);
  } catch (e) { console.error(e); unbusy(); toast('Kunne ikke åpne siden'); }
}

/* ---------- kamera med live dokumentramme ---------- */
const video = $('#video'), ov = $('#ov'), ovx = ov.getContext('2d');
const CAM = { stream: null, track: null, timer: 0, raf: 0, live: null, disp: null, lastSeen: 0, stable: 0, busy: false, lastShot: 0, count: 0, queue: Promise.resolve(), small: mk(2, 2) };
function updCount() { $('#camCount').textContent = CAM.count; }
function camFail(msg) { $('#camErrT').textContent = msg; $('#camErr').hidden = false; $('#camHint').textContent = ''; }
async function startCam() {
  $('#camErr').hidden = true; $('#camHint').textContent = 'Starter kameraet…'; CAM.count = 0; updCount(); $('#camThumb').removeAttribute('src');
  $('#autoBtn').setAttribute('aria-pressed', String(ls.get('auto', true))); $('#modeBtn').setAttribute('aria-pressed', String(ls.get('batch', false)));
  $('#shutter').style.setProperty('--p', 0);
  if (!navigator.mediaDevices?.getUserMedia || !isSecureContext) { camFail('Kameraet kan bare brukes direkte når appen åpnes via https. Du kan bruke telefonens kamera-app i stedet.'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } }); }
  catch (e) { camFail(e.name === 'NotAllowedError' ? 'Appen har ikke lov til å bruke kameraet. Gi tillatelse i nettleserens innstillinger for denne siden, eller bruk kamera-appen.' : 'Fant ikke noe kamera.'); return; }
  if (top() !== 'cam') { stream.getTracks().forEach(t => t.stop()); return; }
  CAM.stream = stream; CAM.track = stream.getVideoTracks()[0]; video.srcObject = stream;
  try { await video.play(); } catch (e) { }
  const caps = CAM.track.getCapabilities?.() || {};
  $('#torchBtn').hidden = !caps.torch; $('#torchBtn').setAttribute('aria-pressed', 'false');
  if (caps.focusMode?.includes?.('continuous')) CAM.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => { });
  CAM.live = CAM.disp = null; CAM.stable = 0; CAM.busy = false; CAM.needChange = false; CAM.sharp = []; CAM.focusPt = null;
  detectLoop(); drawLoop();
}
function stopCam() {
  clearTimeout(CAM.timer); cancelAnimationFrame(CAM.raf);
  CAM.stream?.getTracks().forEach(t => t.stop()); CAM.stream = CAM.track = null; video.srcObject = null; CAM.live = CAM.disp = null;
}
function detectLoop() {
  if (!CAM.stream) return; CAM.timer = setTimeout(detectLoop, 130);
  const vw = video.videoWidth, vh = video.videoHeight; if (!vw || CAM.busy) return;
  const s = CAM.small, k = 320 / Math.max(vw, vh); s.width = Math.round(vw * k); s.height = Math.round(vh * k);
  s.getContext('2d').drawImage(video, 0, 0, s.width, s.height);
  const q = detectQuad(s, 320), now = performance.now();
  if (q) {
    const nq = q.map(p => [p[0] / s.width, p[1] / s.height]);
    const mv = CAM.live ? Math.max(...nq.map((p, i) => Math.hypot(p[0] - CAM.live[i][0], p[1] - CAM.live[i][1]))) : 1;
    CAM.live = CAM.live ? CAM.live.map((p, i) => [p[0] * .4 + nq[i][0] * .6, p[1] * .4 + nq[i][1] * .6]) : nq; CAM.lastSeen = now;
    if (mv < .025) { if (!CAM.stable) CAM.stable = now; } else CAM.stable = 0;
    if (mv > .12) CAM.needChange = false; // nytt ark (eller kameraet flyttet)
  } else if (now - CAM.lastSeen > 600) { CAM.live = null; CAM.stable = 0; CAM.needChange = false; }
  // Skarphet midt i arket, i full oppløsning: venter til fokuset har satt seg før automatisk bilde
  // …både midt på, og halvveis mot øvre og nedre kant (en bok buer seg, så fokuset kan treffe bare én del)
  const Q = CAM.live ? CAM.live.map(p => [p[0] * vw, p[1] * vh]) : [[0, 0], [vw, 0], [vw, vh], [0, vh]], mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const ctr = mid(mid(Q[0], Q[2], .5), mid(Q[1], Q[3], .5), .5), topM = mid(Q[0], Q[1], .5), botM = mid(Q[3], Q[2], .5);
  const sv = [ctr, mid(ctr, topM, .6), mid(ctr, botM, .6)].map(p => sharpness(video, p[0], p[1]));
  CAM.sharp.push([now, sv]); CAM.sharp = CAM.sharp.filter(p => now - p[0] < 2500);
  const focused = CAM.sharp.length >= 4 && sv.every((v, i) => v >= .82 * Math.max(...CAM.sharp.map(p => p[1][i])));
  // Skrått kamera: den fjerne delen av siden havner utenfor skarpheten. Venter litt på at telefonen holdes rett over.
  let tilt = false;
  if (CAM.live) {
    const P = CAM.live.map(p => [p[0] * vw, p[1] * vh]), D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const r1 = Math.min(D(P[0], P[1]), D(P[3], P[2])) / Math.max(D(P[0], P[1]), D(P[3], P[2])), r2 = Math.min(D(P[0], P[3]), D(P[1], P[2])) / Math.max(D(P[0], P[3]), D(P[1], P[2]));
    tilt = Math.min(r1, r2) < .82;
  }
  const auto = ls.get('auto', true) && !CAM.needChange, held = CAM.stable ? now - CAM.stable : 0, need = tilt ? 4000 : 1200;
  $('#shutter').style.setProperty('--p', auto && CAM.live ? Math.min(1, held / need) : 0);
  $('#camHint').textContent = !CAM.live ? 'Sikt mot dokumentet' : CAM.needChange ? 'Tatt! Legg på neste ark' : tilt ? 'Hold telefonen rett over siden' : auto ? (held > need && !focused ? 'Fokuserer…' : held > 250 ? 'Hold stille…' : 'Dokument funnet') : 'Dokument funnet – trykk for å ta bilde';
  if (auto && CAM.live && held > need && focused && now - CAM.lastShot > 1500) shoot();
}
function drawLoop() {
  CAM.raf = requestAnimationFrame(drawLoop);
  const r = ov.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
  if (ov.width !== W || ov.height !== H) { ov.width = W; ov.height = H; }
  ovx.setTransform(dpr, 0, 0, dpr, 0, 0); ovx.clearRect(0, 0, r.width, r.height);
  const fp = CAM.focusPt, age = fp ? performance.now() - fp.t : 1e9;
  if (age < 900) { ovx.globalAlpha = 1 - age / 900; ovx.strokeStyle = '#ffe14d'; ovx.lineWidth = 2; ovx.beginPath(); ovx.arc(fp.x, fp.y, 34 - age / 60, 0, 7); ovx.stroke(); ovx.globalAlpha = 1; }
  const t = CAM.live, vw = video.videoWidth, vh = video.videoHeight; if (!t || !vw) { CAM.disp = null; return; }
  CAM.disp = CAM.disp ? CAM.disp.map((p, i) => [p[0] + (t[i][0] - p[0]) * .35, p[1] + (t[i][1] - p[1]) * .35]) : t.map(p => [...p]);
  const s = Math.max(r.width / vw, r.height / vh), ox = (r.width - vw * s) / 2, oy = (r.height - vh * s) / 2;
  const P = CAM.disp.map(p => [ox + p[0] * vw * s, oy + p[1] * vh * s]);
  ovx.beginPath(); ovx.moveTo(...P[0]); P.slice(1).forEach(p => ovx.lineTo(...p)); ovx.closePath();
  ovx.fillStyle = 'rgba(255,225,77,.16)'; ovx.fill(); ovx.lineWidth = 3; ovx.strokeStyle = '#ffe14d'; ovx.lineJoin = 'round'; ovx.stroke();
  ovx.lineWidth = 6; ovx.lineCap = 'round';
  P.forEach((p, i) => {
    const a = P[(i + 3) % 4], b = P[(i + 1) % 4], L = 22;
    const u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1;
    ovx.beginPath(); ovx.moveTo(p[0] + u[0] / lu * L, p[1] + u[1] / lu * L); ovx.lineTo(p[0], p[1]); ovx.lineTo(p[0] + v[0] / lv * L, p[1] + v[1] / lv * L); ovx.stroke();
  });
}
async function shoot() {
  if (CAM.busy || !CAM.stream) return;
  CAM.busy = true; CAM.lastShot = performance.now(); const live = CAM.live && CAM.live.map(p => [...p]);
  const fl = $('#flash'); fl.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => fl.classList.remove('on')));
  navigator.vibrate?.(30);
  let img = null;
  try { if ('ImageCapture' in window && CAM.track) img = await toCanvas(await takePhotoMax(), 4000); } catch (e) { img = null; }
  if (!img) img = await bestFrame(live);
  let q = detectQuad(img);
  if (!q && live) { const va = video.videoWidth / video.videoHeight, ia = img.width / img.height; if (Math.abs(va - ia) / ia < .03) q = live.map(p => [p[0] * img.width, p[1] * img.height]); }
  const c = { id: null, img, corners: q || fallbackQuad(img.width, img.height), filter: ls.get('filter', 'magic'), rot: 0 };
  c.src = await toBlob(img, 'image/jpeg', .92);
  CAM.busy = false; CAM.stable = 0;
  if (!ls.get('batch', false)) { openEditor(c, 'crop', true); return; }
  CAM.count++; updCount(); CAM.needChange = true; const doc = S.doc;
  CAM.queue = CAM.queue.then(async () => { const rec = await commitPage(doc, c); if (top() === 'cam') { $('#camThumb').src = urlOf(rec.out); blurWarn(c.info, doc.pages.indexOf(rec) + 1); } })
    .catch(e => { console.error(e); toast('Kunne ikke behandle bildet'); });
}
// Fotografi i kameraets fulle oppløsning (ikke bare videobildet)
async function takePhotoMax() {
  const ic = new ImageCapture(CAM.track); let opt;
  try { const pc = await ic.getPhotoCapabilities(); if (pc.imageWidth?.max) opt = { imageWidth: pc.imageWidth.max, imageHeight: pc.imageHeight.max }; } catch (e) { }
  try { return await ic.takePhoto(opt); } catch (e) { return await ic.takePhoto(); }
}
// Uten fotofunksjon: tar fire videobilder og beholder det skarpeste
async function bestFrame(live) {
  const vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, 4000 / Math.max(vw, vh));
  const cx = live ? live.reduce((a, p) => a + p[0], 0) / 4 * vw : vw / 2, cy = live ? live.reduce((a, p) => a + p[1], 0) / 4 * vh : vh / 2;
  let best = null, bv = -1;
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise(r => setTimeout(r, 90));
    const sv = sharpness(video, cx, cy); if (sv <= bv) continue;
    const c = mk(vw * k, vh * k); c.getContext('2d').drawImage(video, 0, 0, c.width, c.height); best = c; bv = sv;
  }
  return best;
}
// Trykk på bildet for å fokusere der
ov.addEventListener('pointerdown', e => {
  if (!CAM.track) return; const r = ov.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight; if (!vw) return;
  const s = Math.max(r.width / vw, r.height / vh), px = e.clientX - r.left, py = e.clientY - r.top;
  const x = clamp01((px - (r.width - vw * s) / 2) / (vw * s)), y = clamp01((py - (r.height - vh * s) / 2) / (vh * s));
  CAM.focusPt = { x: px, y: py, t: performance.now() }; CAM.sharp = []; CAM.stable = 0;
  const caps = CAM.track.getCapabilities?.() || {}, adv = {};
  if ('pointsOfInterest' in caps || navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest) adv.pointsOfInterest = [{ x, y }];
  if (caps.focusMode?.includes?.('single-shot')) adv.focusMode = 'single-shot';
  if (Object.keys(adv).length) CAM.track.applyConstraints({ advanced: [adv] }).catch(() => { });
  setTimeout(() => { if (CAM.track && caps.focusMode?.includes?.('continuous')) CAM.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => { }); }, 3000);
});
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
$('#shutter').onclick = shoot;
$('#autoBtn').onclick = e => { const v = !ls.get('auto', true); ls.set('auto', v); e.currentTarget.setAttribute('aria-pressed', String(v)); CAM.stable = 0; };
$('#modeBtn').onclick = e => { const v = !ls.get('batch', false); ls.set('batch', v); e.currentTarget.setAttribute('aria-pressed', String(v)); toast(v ? 'Flere sider: bildene legges rett i dokumentet' : 'Én side: du justerer hjørnene etter hvert bilde'); };
$('#torchBtn').onclick = e => { const b = e.currentTarget, v = b.getAttribute('aria-pressed') !== 'true'; CAM.track?.applyConstraints({ advanced: [{ torch: v }] }).then(() => b.setAttribute('aria-pressed', String(v))).catch(() => toast('Lommelykten kan ikke styres her')); };
$('#camGal').onclick = () => $('#galIn').click();
$('#sysCam').onclick = () => $('#camIn').click();
$('#camDone').onclick = async () => { if (CAM.count) { busy('Gjør ferdig sidene…'); await CAM.queue; unbusy(); } back(); };

/* ---------- redigering: hjørner og utseende ---------- */
const cv = $('#cv'), cx = cv.getContext('2d'), lp = $('#loupe'), lx = lp.getContext('2d');
const vw = { s: 1, ox: 0, oy: 0, W: 0, H: 0 }; let drag = -1, grab = [0, 0];
function openEditor(c, mode, fromCam) { S.cur = c; S.mode = mode; if (fromCam) replace('ed'); else go('ed'); }
function edEnter() { if (!S.cur) { back(); return; } setMode(S.mode); if (S.mode === 'adj') { chips(); preview(); } }
function setMode(m) {
  S.mode = m; $('#tCrop').classList.toggle('on', m === 'crop'); $('#tAdj').classList.toggle('on', m === 'adj');
  cv.style.display = m === 'crop' ? 'block' : 'none'; $('#pvBox').style.display = m === 'adj' ? 'flex' : 'none';
  $('#edT').textContent = m === 'crop' ? 'Juster hjørnene' : 'Velg utseende'; $('#next').textContent = m === 'crop' ? 'Neste' : 'Lagre side';
  if (m === 'crop') requestAnimationFrame(sizeCv);
}
function sizeCv() { const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; vw.W = r.width; vw.H = r.height; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); cx.setTransform(dpr, 0, 0, dpr, 0, 0); drawCrop(); }
const toS = p => [vw.ox + p[0] * vw.s, vw.oy + p[1] * vw.s];
function drawCrop() {
  const c = S.cur; if (!c || S.mode !== 'crop' || !vw.W) return;
  const img = c.img, pd = 30; vw.s = Math.min((vw.W - pd * 2) / img.width, (vw.H - pd * 2) / img.height); vw.ox = (vw.W - img.width * vw.s) / 2; vw.oy = (vw.H - img.height * vw.s) / 2;
  cx.clearRect(0, 0, vw.W, vw.H); cx.drawImage(img, vw.ox, vw.oy, img.width * vw.s, img.height * vw.s);
  const P = c.corners.map(toS), path = () => { cx.beginPath(); cx.moveTo(...P[0]); P.slice(1).forEach(p => cx.lineTo(...p)); cx.closePath(); };
  cx.fillStyle = 'rgba(0,0,0,.5)'; cx.beginPath(); cx.rect(0, 0, vw.W, vw.H); cx.moveTo(...P[0]); P.slice(1).forEach(p => cx.lineTo(...p)); cx.closePath(); cx.fill('evenodd');
  cx.strokeStyle = convex(c.corners) ? '#ffe14d' : '#ff5a3c'; cx.lineWidth = 2.5; path(); cx.stroke();
  P.forEach((p, i) => { cx.beginPath(); cx.arc(p[0], p[1], i === drag ? 18 : 14, 0, 7); cx.fillStyle = 'rgba(255,225,77,.28)'; cx.fill(); cx.lineWidth = 3; cx.stroke(); cx.beginPath(); cx.arc(p[0], p[1], 3, 0, 7); cx.fillStyle = '#ffe14d'; cx.fill(); });
}
function drawLoupe(p) {
  const sp = toS(p), z = 3 * vw.s, half = 60 / z, corner = sp[0] < 170 && sp[1] < 170;
  lp.style.display = 'block'; lp.style.left = corner ? 'auto' : '12px'; lp.style.right = corner ? '12px' : 'auto';
  lx.fillStyle = '#000'; lx.fillRect(0, 0, 240, 240); lx.drawImage(S.cur.img, p[0] - half, p[1] - half, half * 2, half * 2, 0, 0, 240, 240);
  lx.strokeStyle = '#ffe14d'; lx.lineWidth = 2; lx.beginPath(); lx.moveTo(120, 96); lx.lineTo(120, 144); lx.moveTo(96, 120); lx.lineTo(144, 120); lx.stroke();
}
const evP = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.addEventListener('pointerdown', e => {
  const c = S.cur; if (!c) return; const m = evP(e); let b = -1, bd = 48;
  c.corners.forEach((p, i) => { const s = toS(p), d = Math.hypot(s[0] - m[0], s[1] - m[1]); if (d < bd) { bd = d; b = i; } });
  if (b < 0) return; drag = b; const s = toS(c.corners[b]); grab = [s[0] - m[0], s[1] - m[1]];
  cv.setPointerCapture(e.pointerId); drawLoupe(c.corners[b]); drawCrop();
});
cv.addEventListener('pointermove', e => {
  if (drag < 0 || !S.cur) return; const m = evP(e), img = S.cur.img;
  S.cur.corners[drag] = [Math.min(img.width, Math.max(0, (m[0] + grab[0] - vw.ox) / vw.s)), Math.min(img.height, Math.max(0, (m[1] + grab[1] - vw.oy) / vw.s))];
  drawCrop(); drawLoupe(S.cur.corners[drag]);
});
const endDrag = () => { if (drag < 0) return; drag = -1; lp.style.display = 'none'; drawCrop(); };
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
const stageObs = new ResizeObserver(() => { if (top() === 'ed' && S.mode === 'crop') sizeCv(); }); stageObs.observe($('#stage'));

function chips() { $('#chips').innerHTML = FILTERS.map(([k, t]) => `<button class="chip" data-f="${k}" aria-pressed="${S.cur.filter === k}">${t}</button>`).join(''); }
async function preview() {
  const c = S.cur; if (!c) return; busy('Behandler siden…'); await tick();
  try {
    const { canvas, info } = process(c.warped, c.filter, c.rot, c.info); c.info = info;
    if (S.cur === c) $('#pvBox').replaceChildren(canvas);
    const desc = FILTERS.find(f => f[0] === c.filter)[2], a = info.model && info.model.bend >= .6 ? ' · buede linjer rettet ut' : Math.abs(info.angle) >= .3 ? ` · teksten rettet opp ${nb(Math.abs(info.angle).toFixed(1))}°` : '';
    $('#adjInfo').textContent = desc + a + (info.blur?.bad ? ' · deler av bildet er uskarpe' : '');
    if (!c.blurShown && !c.id) { c.blurShown = true; blurWarn(info); }
  } catch (e) { console.error(e); toast('Kunne ikke behandle siden'); } finally { unbusy(); }
}
async function toAdjust() {
  const c = S.cur; if (!convex(c.corners)) { toast('Hjørnene krysser hverandre. Flytt dem ut til arkets kanter.'); return; }
  busy('Retter opp perspektivet…'); await tick();
  try { c.corners = order(c.corners); c.warped = warp(c.img, c.corners); c.info = null; } finally { unbusy(); }
  setMode('adj'); chips(); preview();
}
$('#next').onclick = async () => {
  if (S.mode === 'crop') { toAdjust(); return; }
  const c = S.cur, doc = S.doc; if (!c || !doc) return; busy('Lagrer siden…'); await tick();
  try { const isNew = !c.id; await commitPage(doc, c); unbusy(); backTo('doc'); toast(isNew ? `Side ${doc.pages.length} lagt til` : 'Siden er oppdatert'); }
  catch (e) { console.error(e); unbusy(); toast('Kunne ikke lagre siden'); }
};
$('#auto').onclick = () => { const q = detectQuad(S.cur.img); if (q) { S.cur.corners = q; drawCrop(); } else toast('Fant ingen tydelige kanter. Dra hjørnene selv.'); };
$('#full').onclick = () => { const { width: w, height: h } = S.cur.img; S.cur.corners = [[0, 0], [w, 0], [w, h], [0, h]]; drawCrop(); };
$('#recrop').onclick = () => { S.cur.warped = null; S.cur.info = null; setMode('crop'); };
$('#rot').onclick = () => { S.cur.rot = (S.cur.rot + 1) % 4; preview(); };
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; S.cur.filter = b.dataset.f; ls.set('filter', b.dataset.f); chips(); preview(); });

/* ---------- tekstgjenkjenning (OCR) ---------- */
const OCR = { running: false, page: 0, total: 0, phase: 'load', p: 0, err: '' };
async function runOcr(doc) {
  if (OCR.running) return; const todo = doc.pages.filter(p => !p.ocr); if (!todo.length) return;
  Object.assign(OCR, { running: true, err: '', total: todo.length, page: 0, phase: 'load', p: 0 });
  if (top() === 'txt') renderTxt();
  try {
    for (let i = 0; i < todo.length; i++) {
      Object.assign(OCR, { page: i + 1, phase: i ? 'read' : 'load', p: 0 }); updProg();
      todo[i].ocr = await ocrPage(todo[i].out, (ph, v) => { OCR.phase = ph; OCR.p = v; updProg(); });
      await saveDoc(doc); if (top() === 'txt' && S.doc === doc) renderTxt();
    }
  } catch (e) { console.error(e); OCR.err = e.message || 'Tekstgjenkjenningen stoppet'; }
  finally { OCR.running = false; if (top() === 'txt') renderTxt(); else if (top() === 'doc') renderDoc(); }
}
function updProg() {
  const t = $('#pgT'), b = $('#pgB'); if (!t) return;
  t.textContent = OCR.phase === 'load' ? 'Henter tekstgjenkjenning (bare første gang, krever nett)…' : `Leser side ${OCR.page} av ${OCR.total} · ${Math.round(OCR.p * 100)} %`;
  b.style.width = `${((OCR.page - 1 + (OCR.phase === 'read' ? OCR.p : 0)) / Math.max(1, OCR.total)) * 100}%`;
}
function renderTxt() {
  const d = S.doc; if (!d) return; const missing = d.pages.filter(p => !p.ocr).length; let h = '';
  if (OCR.running) h += '<div class="prog"><b id="pgT"></b><div class="tr"><i id="pgB"></i></div></div>';
  else if (OCR.err) h += `<div class="prog"><b>${esc(OCR.err)}</b><p class="note">Tekstgjenkjenningen trenger nett første gang den brukes.</p><button class="btn" id="ocrGo" style="margin-top:10px">Prøv igjen</button></div>`;
  else if (missing) h += `<div class="prog"><b>${missing} ${missing === 1 ? 'side er' : 'sider er'} ikke lest ennå</b><br><button class="btn pri" id="ocrGo" style="margin-top:10px">Les teksten</button></div>`;
  h += d.pages.map((p, i) => p.ocr ? `<div class="tpage"><h3>Side ${i + 1} <small>${p.ocr.text ? (p.ocr.unsure ? `${p.ocr.unsure} usikre ord – sjekk teksten` : 'sikker gjenkjenning') : 'fant ingen tekst'}</small></h3><textarea data-ti="${i}" rows="${Math.min(28, p.ocr.text.split('\n').length + 2)}" aria-label="Tekst på side ${i + 1}" spellcheck="true">${esc(p.ocr.text)}</textarea></div>` : '').join('');
  $('#txtMain').innerHTML = h; updProg();
  const any = d.pages.some(p => p.ocr?.text); for (const id of ['#tCopy', '#tShare', '#tSave']) $(id).disabled = !any;
}
const allText = d => { const t = d.pages.map((p, i) => p.ocr?.text ? (d.pages.length > 1 ? `— Side ${i + 1} —\n` : '') + p.ocr.text : '').filter(Boolean); return t.join('\n\n'); };
let txtTimer = 0;
$('#txtMain').addEventListener('input', e => { const ta = e.target.closest('[data-ti]'), d = S.doc; if (!ta || !d) return; const p = d.pages[+ta.dataset.ti]; if (p?.ocr) { p.ocr.text = ta.value; clearTimeout(txtTimer); txtTimer = setTimeout(() => saveDoc(d), 600); } });
$('#txtMain').addEventListener('click', e => { if (e.target.closest('#ocrGo')) { OCR.err = ''; runOcr(S.doc); renderTxt(); } });
$('#tCopy').onclick = async () => { try { await navigator.clipboard.writeText(allText(S.doc)); toast('Teksten er kopiert'); } catch (e) { toast('Kunne ikke kopiere. Marker teksten og kopier selv.'); } };
$('#tShare').onclick = async () => { const d = S.doc, text = allText(d); if (navigator.share) { try { await navigator.share({ title: d.name, text }); return; } catch (e) { if (e.name === 'AbortError') return; } } try { await navigator.clipboard.writeText(text); toast('Deling støttes ikke her – teksten er kopiert'); } catch (e) { toast('Deling støttes ikke her'); } };
$('#tSave').onclick = () => { const d = S.doc; download(new File([allText(d)], fname(d) + '.txt', { type: 'text/plain' })); };

/* ---------- del / lagre ---------- */
const SH = { pdf: null, token: null };
function closeModals() { document.querySelectorAll('.modal.on').forEach(m => m.classList.remove('on')); }
document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.classList.remove('on'); }));
function updSeg() { const fit = ls.get('fit', 'a4'); document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.fit === fit))); }
function openShare() { if (!S.doc?.pages.length) return; $('#shareM').classList.add('on'); updSeg(); $('#searchable').checked = ls.get('searchable', false); prepPdf(); }
async function prepPdf() {
  const d = S.doc, token = {}; SH.token = token; SH.pdf = null; $('#shPdf').disabled = $('#shSave').disabled = true;
  try {
    if ($('#searchable').checked && d.pages.some(p => !p.ocr)) { $('#shNote').textContent = 'Leser teksten slik at PDF-en blir søkbar…'; await runOcr(d); if (OCR.err) throw new Error(OCR.err); }
    if (SH.token !== token) return; $('#shNote').textContent = 'Lager PDF…';
    const blob = await makePdf(d.pages, { fit: ls.get('fit', 'a4'), title: d.name }); if (SH.token !== token) return;
    SH.pdf = new File([blob], fname(d) + '.pdf', { type: 'application/pdf' });
    const n = d.pages.length;
    $('#shNote').textContent = `${n} ${n === 1 ? 'side' : 'sider'} · ${nb((blob.size / 1048576).toFixed(1))} MB${d.pages.some(p => p.ocr?.words?.length) ? ' · søkbar tekst' : ''}`;
    $('#shPdf').disabled = $('#shSave').disabled = false;
  } catch (e) { if (SH.token === token) $('#shNote').textContent = 'Kunne ikke lage PDF: ' + (e.message || e); }
}
function download(file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function shareFiles(files, title) {
  if (navigator.canShare?.({ files })) { try { await navigator.share({ files, title }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  files.forEach(download); toast('Deling støttes ikke her, så filen ble lastet ned i stedet.');
}
document.querySelector('.seg').addEventListener('click', e => { const b = e.target.closest('[data-fit]'); if (!b) return; ls.set('fit', b.dataset.fit); updSeg(); prepPdf(); });
$('#searchable').onchange = e => { ls.set('searchable', e.target.checked); prepPdf(); };
$('#shPdf').onclick = () => SH.pdf && shareFiles([SH.pdf], S.doc.name);
$('#shSave').onclick = () => { if (SH.pdf) { download(SH.pdf); toast('PDF-en lastes ned til telefonen'); } };
$('#shImg').onclick = () => { const d = S.doc; shareFiles(d.pages.map((p, i) => new File([p.out], `${fname(d)} side ${i + 1}.jpg`, { type: 'image/jpeg' })), d.name); };

/* ---------- globale knapper, installering og oppstart ---------- */
document.addEventListener('click', e => { if (e.target.closest('[data-back]')) back(); });
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (document.querySelector('.modal.on')) closeModals(); else if (top() !== 'lib' && !$('#busy').classList.contains('on')) back(); });
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installBtn').hidden = false; });
addEventListener('appinstalled', () => { $('#installBtn').hidden = true; toast('Lommeskanner er installert'); });
$('#installBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (e) { } installEvt = null; $('#installBtn').hidden = true; };
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('./sw.js').catch(e => console.warn('SW', e));
(async () => { try { S.docs = (await db.allDocs()) || []; } catch (e) { S.docs = []; toast('Kunne ikke åpne lagringen på denne enheten'); } if (top() === 'lib') renderLib(); })();
renderLib();
