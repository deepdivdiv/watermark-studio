'use strict';
/* ════════ 발췌 꾸미기 ════════
   움직이는 배경(영상·GIF·이미지) 위에 발췌 이미지를 얹는다.
   발췌 이미지의 바탕(검정 또는 흰색)은 빼고 글자만 남겨 합성한다.
   결과 크기·비율은 발췌 이미지를 따른다.
   app.js의 도우미($, toast, download, decodeAnimated, buildPalette, paletteLut, diffRect8, lzw, gifBlocks, u16le, clone)를 쓴다. */

/* ───────── 탭 ───────── */
let activeTab = localStorage.getItem('wm.tab') === 'ex' ? 'ex' : 'wm';
function setTab(t) {
  activeTab = t;
  localStorage.setItem('wm.tab', t);
  $('#appWM').hidden = t !== 'wm';
  $('#appEX').hidden = t !== 'ex';
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  document.title = t === 'ex' ? '발췌 꾸미기' : '워터마크 찍기';
  if (t === 'ex') { exLayout(); if (exBg?.kind === 'video' && exPlaying) exVideo.play().catch(() => {}); }
  else { exVideo.pause(); layoutView(); render(); }
}
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });

/* ───────── 설정 ───────── */
const EDEF = {
  mode: 'light', th: 4, bold: 0, textColor: 'orig', textHex: '#ffffff', op: 100,
  dim: 30, blur: 0, sat: 100, tint: '#000000', tintA: 0,
  shadow: 45, shadowBlur: 14,
  zoom: 100, posX: 0, posY: 0, start: 0, len: 6,
  quality: 'high', fps: '15', scale: '100',
};
let E = clone(EDEF);
try { Object.assign(E, JSON.parse(localStorage.getItem('ex.settings') || '{}')); } catch {}
let exSaveT;
const exPersist = () => { clearTimeout(exSaveT); exSaveT = setTimeout(() => localStorage.setItem('ex.settings', JSON.stringify(E)), 250); };

/* ───────── 상태 ───────── */
const exCanvas = $('#exCanvas'), exCtx = exCanvas.getContext('2d');
const exWrap = $('#exWrap');
let exImg = null;      // 발췌 이미지 (ImageBitmap)
let exOverlay = null;  // 바탕을 빼고 그림자까지 입힌 발췌 (캔버스)
let exBg = null;       // { kind:'video', name } | { kind:'image', name, frames, total }
let exPlaying = true, exBusy = false, exClock0 = performance.now();
const exVideo = document.createElement('video');
exVideo.muted = true; exVideo.playsInline = true; exVideo.preload = 'auto';

/* ───────── 발췌 이미지 ───────── */
async function exLoadExcerpt(blob) {
  if (!blob || !blob.type.startsWith('image/')) { toast('이미지 파일이 아니에요'); return; }
  let bmp;
  try { bmp = await createImageBitmap(blob); } catch { toast('이미지를 열 수 없어요'); return; }
  exImg?.close?.();
  exImg = bmp;
  exCanvas.width = bmp.width; exCanvas.height = bmp.height;
  // 바탕이 어두운지 밝은지 보고 합성 방식을 맞춘다
  const s = document.createElement('canvas'); s.width = 64; s.height = 64;
  const sg = s.getContext('2d'); sg.drawImage(bmp, 0, 0, 64, 64);
  const d = sg.getImageData(0, 0, 64, 64).data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  const dark = sum / (d.length / 4) < 128;
  E.mode = dark ? 'light' : 'dark';
  toast(dark ? '검은 바탕이라 밝은 글자만 살렸어요' : '흰 바탕이라 어두운 글자만 살렸어요');
  $('#exDrop').hidden = true; $('#exStage').hidden = false;
  exSyncAll(); exBuildOverlay(); exLayout(); exInfo();
}

// 바탕 빼기: 검은 바탕에 흰 글자면 밝기 = 글자가 덮은 정도. 색은 그만큼 되살린다(가장자리까지 정확).
function exBuildOverlay() {
  if (!exImg) return;
  const W = exImg.width, H = exImg.height;
  const kc = document.createElement('canvas'); kc.width = W; kc.height = H;
  const kg = kc.getContext('2d', { willReadFrequently: true });
  kg.drawImage(exImg, 0, 0);
  if (E.mode !== 'normal') {
    const img = kg.getImageData(0, 0, W, H), d = img.data;
    const th = E.th / 100, range = Math.max(0.02, (1 - th) * (1 - E.bold / 100));
    const n = parseInt(E.textHex.slice(1), 16), cr0 = n >> 16, cg0 = (n >> 8) & 255, cb0 = n & 255;
    const light = E.mode === 'light';
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      let v, cr = 0, cg = 0, cb = 0;
      if (light) {
        const m = Math.max(r, g, b); v = m / 255;
        if (m > 0) { cr = (r * 255) / m; cg = (g * 255) / m; cb = (b * 255) / m; }
      } else {
        const mn = Math.min(r, g, b); v = 1 - mn / 255;
        if (v > 0) { cr = (r - mn) / v; cg = (g - mn) / v; cb = (b - mn) / v; }
      }
      const a = Math.min(1, Math.max(0, (v - th) / range));
      if (E.textColor === 'white') { cr = cg = cb = 255; }
      else if (E.textColor === 'custom') { cr = cr0; cg = cg0; cb = cb0; }
      d[i] = cr; d[i + 1] = cg; d[i + 2] = cb; d[i + 3] = a * 255 * (d[i + 3] / 255);
    }
    kg.putImageData(img, 0, 0);
  }
  // 그림자: 밝은 글자면 검은 그림자, 어두운 글자면 흰 빛
  const oc = document.createElement('canvas'); oc.width = W; oc.height = H;
  const og = oc.getContext('2d');
  if (E.shadow > 0 && E.shadowBlur > 0) {
    og.shadowColor = E.mode === 'dark' ? `rgba(255,255,255,${E.shadow / 100})` : `rgba(0,0,0,${E.shadow / 100})`;
    og.shadowBlur = (E.shadowBlur * Math.max(W, H)) / 1200;
  }
  og.drawImage(kc, 0, 0);
  og.shadowColor = 'transparent';
  og.drawImage(kc, 0, 0); // 글자는 그림자에 묻히지 않게 한 번 더
  exOverlay = oc;
}

/* ───────── 배경 ───────── */
async function exLoadVideoSrc(src, name) {
  exVideo.pause();
  exVideo.src = src;
  try {
    await new Promise((res, rej) => { exVideo.onloadeddata = res; exVideo.onerror = () => rej(new Error('video')); });
  } catch { toast('이 영상을 열 수 없어요 (브라우저가 못 읽는 형식일 수 있어요. MP4를 써 주세요)'); return; }
  exBg = { kind: 'video', name };
  const dur = exVideo.duration || 0;
  $('#exStart').max = Math.max(0, Math.floor(dur * 10) / 10);
  $('#exLen').max = Math.max(1, Math.min(60, Math.floor(dur * 2) / 2));
  E.start = 0; E.len = Math.max(0.5, Math.min(8, Math.floor(dur * 2) / 2 || 6));
  exVideo.currentTime = 0;
  if (exPlaying && activeTab === 'ex') exVideo.play().catch(() => {});
  exSyncAll(); exInfo(); exRefreshVis();
}
async function exLoadBgImage(blob, name) {
  let frames = null;
  try { frames = await decodeAnimated(blob); } catch {}
  if (!frames) {
    try { frames = [{ bmp: await createImageBitmap(blob), t0: 0, d: 0 }]; }
    catch { toast('배경 이미지를 열 수 없어요'); return; }
  }
  exVideo.pause(); exVideo.removeAttribute('src'); exVideo.load();
  exBg = { kind: 'image', name, frames, total: frames.reduce((s, f) => s + f.d, 0) };
  exSyncAll(); exInfo(); exRefreshVis();
}
async function exLoadUrl(url) {
  url = url.trim();
  if (!url) return;
  if (/youtu\.?be|youtube\.com|instagram\.com|tiktok\.com|twitter\.com|\/\/x\.com|vimeo\.com|chzzk|afreeca|soop/i.test(url)) {
    toast('유튜브·SNS 링크는 브라우저가 영상을 가져올 수 없어요. 영상을 내려받아 파일로 넣어 주세요');
    return;
  }
  toast('불러오는 중…');
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    const blob = await r.blob();
    const name = decodeURIComponent(url.split('/').pop().split('?')[0] || '링크');
    if (blob.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(name)) await exLoadVideoSrc(URL.createObjectURL(blob), name);
    else if (blob.type.startsWith('image/')) await exLoadBgImage(blob, name);
    else toast('링크가 영상이나 이미지 파일이 아니에요');
  } catch {
    toast('이 링크는 사이트가 막아 둬서 가져올 수 없어요. 파일로 내려받아 넣어 주세요');
  }
}
function exBgFrameAt(t) { // t초
  const f = exBg.frames;
  if (f.length === 1) return f[0].bmp;
  const ms = ((t * 1000) % exBg.total + exBg.total) % exBg.total;
  let lo = 0, hi = f.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (f[mid].t0 <= ms) lo = mid; else hi = mid - 1; }
  return f[lo].bmp;
}
// 결과 한 바퀴 길이(초)
function exClipLen() {
  if (exBg?.kind === 'video') return Math.max(0.5, Math.min(+E.len, (exVideo.duration || E.len) - E.start));
  if (exBg?.kind === 'image' && exBg.frames.length > 1) return exBg.total / 1000;
  return Math.max(0.5, +E.len);
}
const exIsMoving = () => exBg && (exBg.kind === 'video' || exBg.frames.length > 1);

/* ───────── 그리기 ───────── */
function exDrawBg(g, W, H, t) {
  let src = null, sw = 0, sh = 0;
  if (exBg?.kind === 'video' && exVideo.videoWidth) { src = exVideo; sw = exVideo.videoWidth; sh = exVideo.videoHeight; }
  else if (exBg?.kind === 'image') { src = exBgFrameAt(t); sw = src.width; sh = src.height; }
  if (!src) {
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#3b3f4a'); gr.addColorStop(1, '#1d1f25');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    return;
  }
  const k = Math.max(W / sw, H / sh) * (E.zoom / 100);
  const blurPx = (E.blur * Math.max(W, H)) / 1200;
  const extra = blurPx > 0 ? 1 + (blurPx * 3) / Math.min(W, H) : 1; // 흐림 가장자리가 비치지 않게
  const dw = sw * k * extra, dh = sh * k * extra;
  const dx = (W - dw) / 2 - ((E.posX / 100) * (dw - W)) / 2;
  const dy = (H - dh) / 2 - ((E.posY / 100) * (dh - H)) / 2;
  const f = [];
  if (blurPx > 0) f.push(`blur(${blurPx}px)`);
  if (+E.sat !== 100) f.push(`saturate(${E.sat}%)`);
  g.save();
  g.filter = f.length ? f.join(' ') : 'none';
  g.drawImage(src, dx, dy, dw, dh);
  g.restore();
}
function exRender(g, W, H, t) {
  exDrawBg(g, W, H, t);
  if (E.dim > 0) { g.fillStyle = `rgba(0,0,0,${E.dim / 100})`; g.fillRect(0, 0, W, H); }
  if (E.tintA > 0) { g.fillStyle = rgba(E.tint, E.tintA); g.fillRect(0, 0, W, H); }
  if (exOverlay) {
    g.save(); g.globalAlpha = E.op / 100;
    g.imageSmoothingQuality = 'high';
    g.drawImage(exOverlay, 0, 0, W, H);
    g.restore();
  }
}
function exTick(now) {
  requestAnimationFrame(exTick);
  if (activeTab !== 'ex' || exBusy || !exImg) return;
  if (exBg?.kind === 'video' && !exVideo.paused) {
    const end = E.start + exClipLen();
    if (exVideo.currentTime >= end - 0.03 || exVideo.ended || exVideo.currentTime < E.start - 0.2) { exVideo.currentTime = E.start; exVideo.play().catch(() => {}); }
  }
  const t = exPlaying ? ((now - exClock0) / 1000) % exClipLen() : 0;
  exRender(exCtx, exCanvas.width, exCanvas.height, t);
}
requestAnimationFrame(exTick);

function exLayout() {
  if (!exImg) return;
  const W = exCanvas.width, H = exCanvas.height;
  const aw = Math.max(50, exWrap.clientWidth - 48), ah = Math.max(50, exWrap.clientHeight - 48);
  const s = Math.min(aw / W, ah / H, 1);
  exCanvas.style.width = Math.round(W * s) + 'px';
  exCanvas.style.height = Math.round(H * s) + 'px';
}
new ResizeObserver(() => activeTab === 'ex' && exLayout()).observe(exWrap);

function exInfo() {
  const parts = [];
  if (exImg) parts.push(`${exImg.width} × ${exImg.height}`);
  if (exBg?.kind === 'video') parts.push(`영상 ${exVideo.videoWidth}×${exVideo.videoHeight} · ${(exVideo.duration || 0).toFixed(1)}초`);
  if (exBg?.kind === 'image') parts.push(exBg.frames.length > 1 ? `움짤 ${exBg.frames.length}프레임` : '정지 이미지');
  $('#exInfo').textContent = parts.join(' · ');
  $('#exBgName').textContent = exBg ? exBg.name : '없음';
}
function exRefreshVis() {
  $('#exVidOpts').hidden = exBg?.kind !== 'video';
  $('#exKeyOpts').hidden = E.mode === 'normal';
  $('#exTextHex').hidden = E.textColor !== 'custom';
  const L = exClipLen();
  $('#exSaveNote').textContent = exIsMoving()
    ? `${L.toFixed(1)}초 · 영상은 실제 시간만큼 녹화돼요(창을 가리지 마세요) · X에는 MP4나 GIF로`
    : '배경이 멈춘 그림이면 영상은 길이(초)만큼 같은 장면으로 저장돼요';
}

/* ───────── 패널 연결 ───────── */
const exSyncs = [];
const exSyncAll = () => { exSyncs.forEach((f) => f()); exRefreshVis(); };
function exRange(id, key, rebuild) {
  const r = $('#' + id), n = $('#' + id + 'N');
  const set = (v) => {
    E[key] = +v; r.value = v; if (n) n.value = v;
    exPersist(); if (rebuild) exBuildOverlay();
    if (key === 'start' && exBg?.kind === 'video') exVideo.currentTime = E.start;
    exRefreshVis();
  };
  r.addEventListener('input', () => set(r.value));
  if (n) n.addEventListener('input', () => n.value !== '' && set(n.value));
  exSyncs.push(() => { r.value = E[key]; if (n) n.value = E[key]; });
}
function exSeg(id, key, rebuild) {
  const el = $('#' + id);
  const paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(E[key])));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    E[key] = b.dataset.v; paint(); exPersist(); if (rebuild) exBuildOverlay(); exRefreshVis();
  });
  exSyncs.push(paint);
}
function exColor(id, key, rebuild) {
  const el = $('#' + id);
  el.addEventListener('input', () => { E[key] = el.value; exPersist(); if (rebuild) exBuildOverlay(); });
  exSyncs.push(() => (el.value = E[key]));
}
exRange('exStart', 'start'); exRange('exLen', 'len');
exRange('exZoom', 'zoom'); exRange('exPosX', 'posX'); exRange('exPosY', 'posY');
exSeg('exMode', 'mode', true);
exRange('exTh', 'th', true); exRange('exBold', 'bold', true);
exSeg('exTextColor', 'textColor', true); exColor('exTextHex', 'textHex', true);
exRange('exOp', 'op');
exRange('exDim', 'dim'); exRange('exBlur', 'blur'); exRange('exSat', 'sat');
exColor('exTint', 'tint'); exRange('exTintA', 'tintA');
exRange('exShadow', 'shadow', true); exRange('exShadowBlur', 'shadowBlur', true);
exSeg('exQuality', 'quality'); exSeg('exFps', 'fps'); exSeg('exScale', 'scale');

/* ───────── 넣기 ───────── */
$('#exOpenImg').onclick = () => $('#exImgFile').click();
$('#exImgFile').onchange = (e) => { const f = e.target.files[0]; if (f) exLoadExcerpt(f); e.target.value = ''; };
$('#exOpenVid').onclick = () => $('#exVidFile').click();
$('#exVidFile').onchange = (e) => { const f = e.target.files[0]; if (f) exLoadVideoSrc(URL.createObjectURL(f), f.name); e.target.value = ''; };
$('#exOpenBgImg').onclick = () => $('#exBgImgFile').click();
$('#exBgImgFile').onchange = (e) => { const f = e.target.files[0]; if (f) exLoadBgImage(f, f.name); e.target.value = ''; };
$('#exUrlGo').onclick = () => exLoadUrl($('#exUrl').value);
$('#exUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') exLoadUrl($('#exUrl').value); });
$('#exPasteImg').onclick = async () => {
  try {
    for (const it of await navigator.clipboard.read()) {
      const t = it.types.find((x) => x.startsWith('image/'));
      if (t) { exLoadExcerpt(await it.getType(t)); return; }
    }
    toast('클립보드에 이미지가 없어요');
  } catch { toast('클립보드를 읽지 못했어요. Ctrl+V로 붙여넣어 보세요'); }
};
document.addEventListener('paste', (e) => {
  if (activeTab !== 'ex') return;
  if (e.target.matches('input[type=url], input[type=number]')) return;
  for (const it of e.clipboardData?.items || []) {
    if (it.type.startsWith('image/')) { e.preventDefault(); exLoadExcerpt(it.getAsFile()); return; }
  }
});
exWrap.addEventListener('dragover', (e) => { e.preventDefault(); exWrap.classList.add('dragover'); });
exWrap.addEventListener('dragleave', (e) => { if (!exWrap.contains(e.relatedTarget)) exWrap.classList.remove('dragover'); });
exWrap.addEventListener('drop', (e) => {
  e.preventDefault(); exWrap.classList.remove('dragover');
  const f = e.dataTransfer.files[0];
  if (!f) return;
  // 영상·GIF는 배경, 그 밖의 이미지는 발췌 이미지
  if (f.type.startsWith('video/')) exLoadVideoSrc(URL.createObjectURL(f), f.name);
  else if (f.type === 'image/gif') exLoadBgImage(f, f.name);
  else if (f.type.startsWith('image/')) exLoadExcerpt(f);
});
$('#exPlay').onclick = () => {
  exPlaying = !exPlaying;
  $('#exPlay').textContent = exPlaying ? '❚❚ 멈춤' : '▶ 재생';
  if (exBg?.kind === 'video') { if (exPlaying) exVideo.play().catch(() => {}); else exVideo.pause(); }
  exClock0 = performance.now();
};

/* ───────── 저장 ───────── */
function exOutSize(even) {
  const k = +E.scale / 100;
  let w = Math.max(2, Math.round(exCanvas.width * k)), h = Math.max(2, Math.round(exCanvas.height * k));
  if (even) { w -= w % 2; h -= h % 2; } // 영상은 짝수 크기여야 한다
  return { w, h };
}
const exSeek = (t) => new Promise((res) => {
  if (Math.abs(exVideo.currentTime - t) < 0.001) return res();
  exVideo.addEventListener('seeked', () => res(), { once: true });
  exVideo.currentTime = t;
});
function exModalOpen(title) {
  $('#modal').hidden = false; $('#mImg').hidden = true; $('#mVid').hidden = true;
  $('#mSave').disabled = true; $('#mTitle').textContent = title; $('#mInfo').textContent = ''; $('#mProg i').style.width = '0';
}
const exProgress = (p, extra = '') => { $('#mProg i').style.width = p * 100 + '%'; $('#mInfo').textContent = `${Math.round(p * 100)}%${extra}`; };
function exModalDone(blob, name, kind, info) {
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultBlob = blob; resultName = name; resultUrl = URL.createObjectURL(blob);
  const el = kind === 'video' ? $('#mVid') : $('#mImg');
  el.src = resultUrl; el.hidden = false; if (kind === 'video') el.play().catch(() => {});
  $('#mSave').disabled = false; $('#mSave').textContent = name.split('.').pop().toUpperCase() + ' 저장';
  $('#mTitle').textContent = '완성';
  $('#mInfo').textContent = `${info} · ${(blob.size / 1048576).toFixed(1)}MB`;
  download(blob, name);
}
const exBaseName = () => '발췌_' + new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');

$('#exSavePng').onclick = () => {
  if (!exImg) return toast('먼저 발췌 이미지를 넣어 주세요');
  const c = document.createElement('canvas'); c.width = exCanvas.width; c.height = exCanvas.height;
  exRender(c.getContext('2d'), c.width, c.height, 0);
  c.toBlob((b) => { download(b, exBaseName() + '.png'); toast('지금 장면을 PNG로 저장했어요'); }, 'image/png');
};

$('#exSaveVid').onclick = async () => {
  if (!exImg) return toast('먼저 발췌 이미지를 넣어 주세요');
  if (exBusy) return;
  const mime = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
    .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
  if (!mime) return toast('이 브라우저는 영상 저장을 못 해요. Chrome이나 Edge를 써 주세요');
  const { w, h } = exOutSize(true);
  const rc = document.createElement('canvas'); rc.width = w; rc.height = h;
  const rg = rc.getContext('2d');
  const L = exClipLen();
  const job = ++exportJob;
  exBusy = true;
  exModalOpen('영상 녹화 중… (창을 가리지 마세요)');
  const stream = rc.captureStream(30);
  const bps = { low: 4e6, mid: 8e6, high: 16e6 }[E.quality] * Math.max(0.3, (w * h) / (1200 * 1200));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.round(bps) });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  try {
    if (exBg?.kind === 'video') { exVideo.pause(); await exSeek(E.start); }
    exRender(rg, w, h, 0);
    if (exBg?.kind === 'video') await exVideo.play();
    rec.start(200);
    const t0 = performance.now();
    await new Promise((res) => {
      const step = () => {
        if (job !== exportJob) return res();
        const el = (performance.now() - t0) / 1000;
        exRender(rg, w, h, el % L);
        exProgress(Math.min(1, el / L));
        if (el >= L) return res();
        requestAnimationFrame(step);
      };
      step();
    });
  } finally {
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
    exBusy = false; exClock0 = performance.now();
    if (exBg?.kind === 'video') { exVideo.currentTime = E.start; if (exPlaying) exVideo.play().catch(() => {}); }
  }
  if (job !== exportJob) return;
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  exModalDone(new Blob(chunks, { type: mime.split(';')[0] }), `${exBaseName()}.${ext}`, 'video', `${w} × ${h} · ${L.toFixed(1)}초 · ${ext.toUpperCase()}`);
  if (ext === 'webm') toast('이 브라우저는 MP4 녹화를 못 해서 WebM으로 저장했어요');
};

$('#exSaveGif').onclick = async () => {
  if (!exImg) return toast('먼저 발췌 이미지를 넣어 주세요');
  if (exBusy) return;
  const L = exClipLen(), fps = +E.fps;
  const n = exIsMoving() ? Math.max(2, Math.round(L * fps)) : 1;
  const { w, h } = exOutSize(false);
  const oc = document.createElement('canvas'); oc.width = w; oc.height = h;
  const g = oc.getContext('2d', { willReadFrequently: true });
  const job = ++exportJob;
  exBusy = true; exVideo.pause();
  exModalOpen('GIF 만드는 중…');
  const frameAt = async (i) => {
    const t = (L * i) / n;
    if (exBg?.kind === 'video') await exSeek(E.start + t);
    exRender(g, w, h, t);
    return g.getImageData(0, 0, w, h).data;
  };
  try {
    const samples = [];
    for (const i of [0, Math.floor(n / 3), Math.floor((2 * n) / 3)]) samples.push(await frameAt(i));
    const pal = buildPalette(samples, 255), lut = paletteLut(pal);
    const ct = new Uint8Array(256 * 3); pal.forEach((c, i) => ct.set(c, (i + 1) * 3));
    const delays = []; let acc = 0;
    for (let i = 1; i <= n; i++) { const e = Math.round((L * 100 * i) / n); delays.push(Math.max(2, e - acc)); acc = e; }
    const parts = [new TextEncoder().encode('GIF89a'), new Uint8Array([...u16le(w), ...u16le(h), 0xf7, 0, 0]), ct];
    if (n > 1) parts.push(new Uint8Array([0x21, 0xff, 0x0b, ...new TextEncoder().encode('NETSCAPE2.0'), 3, 1, 0, 0, 0]));
    let prev = null;
    for (let i = 0; i < n; i++) {
      if (job !== exportJob) return;
      const px = await frameAt(i);
      const idx = new Uint8Array(w * h);
      for (let p = 0, q = 0; q < idx.length; p += 4, q++) idx[q] = lut[((px[p] >> 3) << 10) | ((px[p + 1] >> 3) << 5) | (px[p + 2] >> 3)];
      const rc = prev ? diffRect8(prev, idx, w, h) : { x: 0, y: 0, w, h };
      const sub = new Uint8Array(rc.w * rc.h);
      for (let y = 0; y < rc.h; y++) {
        const s = (rc.y + y) * w + rc.x;
        for (let x = 0; x < rc.w; x++) sub[y * rc.w + x] = prev && prev[s + x] === idx[s + x] ? 0 : idx[s + x];
      }
      parts.push(new Uint8Array([0x21, 0xf9, 4, (1 << 2) | (prev ? 1 : 0), ...u16le(n > 1 ? delays[i] : 0), 0, 0]));
      parts.push(new Uint8Array([0x2c, ...u16le(rc.x), ...u16le(rc.y), ...u16le(rc.w), ...u16le(rc.h), 0]));
      parts.push(gifBlocks(lzw(sub)));
      prev = idx;
      exProgress((i + 1) / n);
      await new Promise((r) => setTimeout(r, 0));
    }
    parts.push(new Uint8Array([0x3b]));
    const blob = new Blob(parts, { type: 'image/gif' });
    exModalDone(blob, exBaseName() + '.gif', 'image', `${w} × ${h} · ${n}프레임 · ${L.toFixed(1)}초`);
    if (blob.size > 15 * 1048576) $('#mInfo').textContent += ' · X에 올리기엔 커요 (15MB까지). 저장 크기나 길이를 줄여 보세요';
  } finally {
    exBusy = false; exClock0 = performance.now();
    if (exBg?.kind === 'video') { exVideo.currentTime = E.start; if (exPlaying) exVideo.play().catch(() => {}); }
  }
};
// 결과 창을 닫으면 녹화도 멈춘다 (app.js의 닫기가 exportJob을 올린다)
$('#mClose').addEventListener('click', () => { $('#mVid').pause(); });

/* ───────── 시작 ───────── */
exSyncAll();
setTab(activeTab);
