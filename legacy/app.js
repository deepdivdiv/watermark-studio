'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

/* ───────── 설정 ───────── */
const DEF = {
  kind: 'text', // text | draw
  draw: { pen: 10, lines: [] }, // 손글씨: 선마다 [x,y,x,y…] (그리기 판 1200×480 기준)
  text: '닉네임',
  font: 'Malgun Gothic', weight: '700', italic: false, spacing: 0,
  mode: 'single',
  opacity: 60, fill: '#ffffff', fillA: 100,
  strokes: [{ w: 3, c: '#000000', a: 100 }],
  join: 'round',
  box: { type: 'none', radius: 16, pad: 12, bg: '#000000', bgA: 35, bw: 2, bc: '#ffffff', ba: 80 },
  single: { size: 64, rot: 0, x: 0.5, y: 0.5 },
  tile: { size: 32, rot: -30, gapX: 40, gapY: 70, stagger: true },
  pad: { ratio: 'none', fill: 'white', color: '#ffffff' },
  anim: { on: false, dir: 'alt', amp: 14, wl: 4, speed: '1', phase: true, fps: '15', scale: '100', colors: 'full', format: 'gif' },
};
const clone = (o) => JSON.parse(JSON.stringify(o));
function merge(base, saved) {
  for (const k in saved) {
    if (!(k in base)) continue;
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) merge(base[k], saved[k]);
    else base[k] = saved[k];
  }
  return base;
}
let S = clone(DEF);
try { merge(S, JSON.parse(localStorage.getItem('wm.settings') || '{}')); } catch {}
if (!['0.5', '1', '2'].includes(String(S.anim.speed))) S.anim.speed = '1';
S.anim.speed = String(S.anim.speed);
let saveT;
function persist() { clearTimeout(saveT); saveT = setTimeout(() => localStorage.setItem('wm.settings', JSON.stringify(S)), 250); }

/* ───────── 이미지 불러오기 (움짤은 프레임으로 풀어 둔다) ───────── */
const canvas = $('#canvas');
const ctx = canvas.getContext('2d');
// bg.frames: [{ bmp, t0(ms), d(ms) }], bg.total: 한 바퀴 길이(ms). 정지 이미지는 프레임 1개.
let bg = null, imgName = 'image', loadSeq = 0;

async function decodeAnimated(blob) {
  if (!('ImageDecoder' in window) || !/gif|webp|png|avif/.test(blob.type)) return null;
  const dec = new ImageDecoder({ data: await blob.arrayBuffer(), type: blob.type });
  try {
    await dec.tracks.ready;
    const tr = dec.tracks.selectedTrack;
    if (!tr || !tr.animated) return null;
    await dec.completed;
    const frames = [];
    let t = 0;
    for (let i = 0; i < tr.frameCount; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      const bmp = await createImageBitmap(image);
      let d = (image.duration ?? 100000) / 1000;
      if (d <= 10) d = 100; // 브라우저들과 같게: 너무 짧은 지연은 0.1초로
      frames.push({ bmp, t0: t, d });
      t += d;
      image.close();
    }
    return frames.length > 1 ? frames : null;
  } finally { dec.close(); }
}

async function loadBlob(blob, name) {
  if (!blob || !blob.type.startsWith('image/')) { toast('이미지 파일이 아니에요'); return; }
  const seq = ++loadSeq;
  let frames = null;
  try { frames = await decodeAnimated(blob); } catch { frames = null; }
  if (!frames) {
    try { frames = [{ bmp: await createImageBitmap(blob), t0: 0, d: 0 }]; }
    catch { toast('이미지를 열 수 없어요'); return; }
  }
  if (seq !== loadSeq) return;
  bg?.frames.forEach((f) => f.bmp.close?.());
  bg = { frames, total: frames.reduce((s, f) => s + f.d, 0) };
  imgName = (name || 'capture').replace(/\.[^.]+$/, '');
  applyCanvasSize();
  $('#drop').hidden = true; $('#stage').hidden = false;
  if (frames.length > 1) toast(`움짤을 불러왔어요 (${frames.length}프레임)`);
  fitSliders();
  layoutView();
  refreshVisibility();
  render();
}

// 여백: 결과 비율을 맞추고 이미지는 가운데. 남는 곳은 색이나 흐린 이미지로.
function applyCanvasSize() {
  if (!bg) return;
  const iw = bg.frames[0].bmp.width, ih = bg.frames[0].bmp.height;
  let W = iw, H = ih;
  if (S.pad.ratio !== 'none') {
    const [ra, rb] = S.pad.ratio.split(':').map(Number), r = ra / rb;
    if (iw / ih < r) W = Math.round(ih * r); else H = Math.round(iw / r);
  }
  bg.ox = Math.round((W - iw) / 2); bg.oy = Math.round((H - ih) / 2);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const f = bg.frames;
  $('#info').textContent = `${iw} × ${ih}` + (W !== iw || H !== ih ? ` → 여백 넣어 ${W} × ${H}` : '') +
    (f.length > 1 ? ` · 움짤 ${f.length}프레임 ${(bg.total / 1000).toFixed(1)}초` : '');
}
const blurCache = new WeakMap();
function blurredOf(bmp) {
  const W = canvas.width, H = canvas.height, key = W + 'x' + H;
  const hit = blurCache.get(bmp);
  if (hit && hit.key === key) return hit.c;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const s = Math.max(W / bmp.width, H / bmp.height) * 1.15; // 흐림 가장자리가 비치지 않게 조금 크게
  const bw = bmp.width * s, bh = bmp.height * s;
  x.filter = `blur(${Math.round(Math.max(W, H) / 35)}px) brightness(0.92)`;
  x.drawImage(bmp, (W - bw) / 2, (H - bh) / 2, bw, bh);
  blurCache.set(bmp, { key, c });
  return c;
}
function drawBackground(g, t) {
  const bmp = bgFrameAt(t * 1000);
  if (bg.ox || bg.oy) {
    if (S.pad.fill === 'blur') g.drawImage(blurredOf(bmp), 0, 0);
    else {
      g.fillStyle = S.pad.fill === 'white' ? '#ffffff' : S.pad.fill === 'black' ? '#000000' : S.pad.color;
      g.fillRect(0, 0, canvas.width, canvas.height);
    }
  }
  g.drawImage(bmp, bg.ox, bg.oy);
}

const fileInput = $('#fileInput');
for (const b of ['#btnOpen', '#btnOpen2']) $(b).onclick = () => fileInput.click();
fileInput.onchange = () => { const f = fileInput.files[0]; if (f) loadBlob(f, f.name); fileInput.value = ''; };

async function pasteFromClipboard() {
  try {
    const items = await navigator.clipboard.read();
    for (const it of items) {
      const t = it.types.find((x) => x.startsWith('image/'));
      if (t) { loadBlob(await it.getType(t), 'capture'); return; }
    }
    toast('클립보드에 이미지가 없어요');
  } catch (e) {
    toast('클립보드를 읽지 못했어요. Ctrl+V로 붙여넣어 보세요');
  }
}
for (const b of ['#btnPaste', '#btnPaste2']) $(b).onclick = pasteFromClipboard;

document.addEventListener('paste', (e) => {
  if (activeTab === 'ex') return; // 발췌 꾸미기 탭은 excerpt.js가 받는다
  if (e.target.matches('input[type=text], input[type=search], input[type=number]')) {
    const hasImg = [...(e.clipboardData?.items || [])].some((i) => i.type.startsWith('image/'));
    if (!hasImg) return;
  }
  for (const it of e.clipboardData?.items || []) {
    if (it.type.startsWith('image/')) { e.preventDefault(); loadBlob(it.getAsFile(), 'capture'); return; }
  }
});

const wrap = $('#stageWrap');
wrap.addEventListener('dragover', (e) => { e.preventDefault(); wrap.classList.add('dragover'); });
wrap.addEventListener('dragleave', (e) => { if (!wrap.contains(e.relatedTarget)) wrap.classList.remove('dragover'); });
wrap.addEventListener('drop', (e) => {
  e.preventDefault(); wrap.classList.remove('dragover');
  const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
  if (f) loadBlob(f, f.name); else toast('이미지 파일을 놓아 주세요');
});

/* ───────── 그리기 ───────── */
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a / 100})`;
};
const fontStr = (size) => `${S.italic ? 'italic ' : ''}${S.weight} ${size}px "${S.font}", "Malgun Gothic", sans-serif`;

// 워터마크 한 덩어리(박스 + 글자 + 테두리)를 따로 그린다. 가운데가 (cx, cy).
// 글자 모양: 크기(gw, gh)와 '굵기를 더해 칠하기' 함수. extra=0이면 본체, >0이면 그만큼 두껍게(테두리용).
function textShape(size) {
  const text = S.text || ' ';
  const m = document.createElement('canvas').getContext('2d');
  m.font = fontStr(size);
  m.letterSpacing = S.spacing + 'px';
  const tm = m.measureText(text);
  let L = tm.actualBoundingBoxLeft, R = tm.actualBoundingBoxRight;
  let A = tm.actualBoundingBoxAscent, D = tm.actualBoundingBoxDescent;
  if (!(L + R > 0)) { L = 0; R = Math.max(tm.width, size * 0.5); }
  if (!(A + D > 0)) { A = size * 0.8; D = size * 0.2; }
  return {
    gw: L + R, gh: A + D,
    paint(t, cx, cy, extra, style) {
      t.font = fontStr(size); t.letterSpacing = S.spacing + 'px';
      const tx = cx - (R - L) / 2, ty = cy + (A - D) / 2;
      if (extra > 0) { t.lineWidth = extra; t.strokeStyle = style; t.strokeText(text, tx, ty); }
      else { t.fillStyle = style; t.fillText(text, tx, ty); }
    },
  };
}
// 손글씨 모양: 그린 선들을 크기에 맞춰 늘린다 (선 정보라 키워도 안 깨진다)
function drawBounds(lines, pen) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lines) for (let i = 0; i < l.length; i += 2) {
    if (l[i] < x0) x0 = l[i]; if (l[i] > x1) x1 = l[i];
    if (l[i + 1] < y0) y0 = l[i + 1]; if (l[i + 1] > y1) y1 = l[i + 1];
  }
  return { x0: x0 - pen / 2, y0: y0 - pen / 2, w: x1 - x0 + pen, h: y1 - y0 + pen };
}
// 점들을 부드러운 곡선으로 (가운데 점을 이어 2차 곡선)
function traceLines(p, lines, map) {
  for (const l of lines) {
    const n = l.length / 2;
    const [sx, sy] = map(l[0], l[1]);
    p.moveTo(sx, sy);
    if (n === 1) { p.lineTo(sx + 0.01, sy); continue; }
    for (let i = 1; i < n - 1; i++) {
      const [ax, ay] = map(l[i * 2], l[i * 2 + 1]);
      const [bx, by] = map(l[i * 2 + 2], l[i * 2 + 3]);
      p.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
    }
    const [ex, ey] = map(l[(n - 1) * 2], l[(n - 1) * 2 + 1]);
    p.lineTo(ex, ey);
  }
}
function drawShape(size) {
  const { lines, pen } = S.draw;
  const b = drawBounds(lines, pen);
  const s = (size * 1.2) / Math.max(1, b.h); // 글자 크기와 비슷한 눈높이로
  return {
    gw: b.w * s, gh: b.h * s,
    paint(t, cx, cy, extra, style) {
      const p = new Path2D();
      const mx = b.x0 + b.w / 2, my = b.y0 + b.h / 2;
      traceLines(p, lines, (x, y) => [cx + (x - mx) * s, cy + (y - my) * s]);
      t.lineCap = 'round';
      t.lineWidth = pen * s + extra; t.strokeStyle = style; t.stroke(p);
    },
  };
}
const useDrawing = () => S.kind === 'draw' && S.draw.lines.length > 0;

function makeUnit(size) {
  const shape = useDrawing() ? drawShape(size) : textShape(size);
  const { gw, gh } = shape;

  const sw = S.strokes.reduce((s, k) => s + (+k.w || 0), 0);
  const boxOn = S.box.type !== 'none';
  const pad = boxOn ? +S.box.pad : 0;
  const bw = boxOn ? +S.box.bw : 0;
  const w = gw + sw * 2 + pad * 2 + bw; // 박스 테두리 선 바깥까지
  const h = gh + sw * 2 + pad * 2 + bw;
  const W = Math.ceil(w + 4), H = Math.ceil(h + 4);
  const cx = W / 2, cy = H / 2;

  const uc = document.createElement('canvas'); uc.width = W; uc.height = H;
  const u = uc.getContext('2d');
  if (boxOn) {
    const bx = cx - (w - bw) / 2, by = cy - (h - bw) / 2, bW = w - bw, bH = h - bw;
    const r = S.box.type === 'round' ? Math.min(+S.box.radius, bW / 2, bH / 2) : 0;
    u.beginPath(); u.roundRect(bx, by, bW, bH, r);
    if (S.box.bgA > 0) { u.fillStyle = rgba(S.box.bg, S.box.bgA); u.fill(); }
    if (bw > 0 && S.box.ba > 0) { u.lineWidth = bw; u.strokeStyle = rgba(S.box.bc, S.box.ba); u.stroke(); }
  }

  // 글자: 바깥 테두리부터 안쪽으로. 겹치는 곳은 지우고 다시 칠해서 반투명끼리 섞이지 않게.
  const tc = document.createElement('canvas'); tc.width = W; tc.height = H;
  const t = tc.getContext('2d');
  t.lineJoin = S.join; t.miterLimit = 3;
  const cum = []; S.strokes.reduce((s, k, i) => (cum[i] = s + (+k.w || 0)), 0);
  for (let i = S.strokes.length - 1; i >= 0; i--) {
    const k = S.strokes[i];
    if (!(cum[i] > 0)) continue;
    t.globalCompositeOperation = 'destination-out'; shape.paint(t, cx, cy, cum[i] * 2, '#000');
    t.globalCompositeOperation = 'source-over'; shape.paint(t, cx, cy, cum[i] * 2, rgba(k.c, k.a));
  }
  t.globalCompositeOperation = 'destination-out'; shape.paint(t, cx, cy, 0, '#000');
  t.globalCompositeOperation = 'source-over'; shape.paint(t, cx, cy, 0, rgba(S.fill, S.fillA));
  u.drawImage(tc, 0, 0);
  return { c: uc, cx, cy, w, h };
}

// 글자 모양이 바뀔 때만 다시 만든다 (움짤 미리보기가 매 프레임 그리므로)
let unit = null, unitKey = '';
function getUnit() {
  const size = Math.max(1, +(S.mode === 'tile' ? S.tile.size : S.single.size));
  const key = JSON.stringify([S.kind, S.draw, S.text, S.font, S.weight, S.italic, S.spacing, S.fill, S.fillA, S.strokes, S.join, S.box, size]);
  if (key !== unitKey) { unit = makeUnit(size); unitKey = key; }
  return unit;
}

const isAnimated = () => !!bg && (S.anim.on || bg.frames.length > 1);
// 결과 움짤 한 바퀴 길이(초). 배경이 움짤이면 배경 길이를 따르고 물결 주기를 거기에 맞춘다.
function loopInfo() {
  const bgAnim = bg && bg.frames.length > 1;
  const base = 2 / Math.max(0.1, +S.anim.speed); // 1배속 = 한 바퀴 2초
  const L = bgAnim ? bg.total / 1000 : base;
  const T = bgAnim ? L / Math.max(1, Math.round(L / base)) : base;
  return { L, T };
}
function bgFrameAt(ms) {
  const f = bg.frames;
  if (f.length === 1) return f[0].bmp;
  ms = ((ms % bg.total) + bg.total) % bg.total;
  let lo = 0, hi = f.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (f[mid].t0 <= ms) lo = mid; else hi = mid - 1; }
  return f[lo].bmp;
}

// t: 초. 움직임이 꺼져 있으면 t는 배경 프레임 고르는 데만 쓴다.
function drawScene(g, t) {
  const W = canvas.width, H = canvas.height;
  g.clearRect(0, 0, W, H);
  drawBackground(g, t);
  const u = getUnit();
  const A = S.anim, anim = A.on;
  const { T } = loopInfo();
  const TAU = Math.PI * 2;
  g.save();
  g.globalAlpha = S.opacity / 100;
  if (S.mode !== 'tile') {
    g.translate(S.single.x * W, S.single.y * H);
    g.rotate((S.single.rot * Math.PI) / 180);
    const dy = anim ? +A.amp * Math.sin((TAU * t) / T) : 0;
    g.drawImage(u.c, -u.cx, -u.cy + dy);
  } else {
    const Dg = Math.hypot(W, H) / 2;
    const sx = Math.max(4, u.w + +S.tile.gapX), sy = Math.max(4, u.h + +S.tile.gapY);
    g.translate(W / 2, H / 2);
    g.rotate((S.tile.rot * Math.PI) / 180);
    const spd = anim ? 1 : 0; // 한 바퀴에 닉네임 한 칸씩 흐른다
    const rows = Math.ceil((Dg + +A.amp) / sy) + 1, cols = Math.ceil(Dg / sx) + 2 + spd;
    const lam = Math.max(1, +A.wl) * sx;
    for (let r = -rows; r <= rows; r++) {
      const odd = ((r % 2) + 2) % 2 === 1;
      const off = S.tile.stagger && odd ? sx / 2 : 0;
      let shift = 0, ph = 0, om = 0;
      if (anim) {
        const dir = A.dir === 'alt' && odd ? -1 : 1;
        shift = (dir * spd * sx * t) / T;
        // 한 바퀴 뒤 이음새가 맞도록: ω·T = 2π(흐른 칸/물결 길이 + 1)
        om = (TAU / T) * ((dir * spd) / Math.max(1, +A.wl) + 1);
        ph = A.phase && odd ? Math.PI : 0;
      }
      for (let c = -cols; c <= cols; c++) {
        const x = c * sx + off + shift;
        const dy = anim ? +A.amp * Math.sin((TAU * x) / lam - om * t + ph) : 0;
        g.drawImage(u.c, x - u.cx, r * sy - u.cy + dy);
      }
    }
  }
  g.restore();
}

let raf = 0, loopRaf = 0;
const t0 = performance.now();
function render() {
  if (isAnimated()) { if (!loopRaf) loopRaf = requestAnimationFrame(tick); }
  else if (!raf) raf = requestAnimationFrame(draw);
}
function draw() {
  raf = 0;
  if (!bg) return;
  drawScene(ctx, 0);
  placeHandles();
}
function tick(now) {
  loopRaf = 0;
  if (!bg || !isAnimated()) { render(); return; }
  if (activeTab === 'ex') { loopRaf = requestAnimationFrame(tick); return; } // 다른 탭이면 쉬기
  const { L } = loopInfo();
  drawScene(ctx, ((now - t0) / 1000) % L);
  placeHandles();
  loopRaf = requestAnimationFrame(tick);
}

/* ───────── 한 개만: 끌기·크기·회전 ───────── */
const hbox = $('#hbox');
const scale = () => canvas.getBoundingClientRect().width / canvas.width;
function placeHandles() {
  const on = bg && S.mode === 'single' && unit;
  hbox.hidden = !on;
  if (!on) return;
  const k = scale();
  hbox.style.width = unit.w * k + 'px';
  hbox.style.height = unit.h * k + 'px';
  hbox.style.transform =
    `translate(${S.single.x * canvas.width * k}px, ${S.single.y * canvas.height * k}px) translate(-50%, -50%) rotate(${S.single.rot}deg)`;
}
// 보기: 전체 보기 / 높이 맞춤 / 너비 맞춤 / 원본 크기. 넘치면 스크롤.
let viewMode = localStorage.getItem('wm.view') || 'fit';
function layoutView() {
  $$('#viewMode button').forEach((b) => b.classList.toggle('on', b.dataset.v === viewMode));
  if (!bg) return;
  const W = canvas.width, H = canvas.height, PAD = 48;
  const size = () => {
    const aw = Math.max(50, wrap.clientWidth - PAD), ah = Math.max(50, wrap.clientHeight - PAD);
    return viewMode === 'height' ? ah / H : viewMode === 'width' ? aw / W : viewMode === '100' ? 1 : Math.min(aw / W, ah / H, 1);
  };
  // 스크롤바가 생기면 남는 폭이 줄어드니 한 번 더 잰다
  for (let i = 0; i < 2; i++) {
    const s = size();
    canvas.style.width = Math.round(W * s) + 'px';
    canvas.style.height = Math.round(H * s) + 'px';
  }
  $('#zoomPct').textContent = Math.round(scale() * 100) + '%';
  placeHandles();
}
$('#viewMode').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  viewMode = b.dataset.v; localStorage.setItem('wm.view', viewMode);
  layoutView(); wrap.scrollTo(0, 0);
});
new ResizeObserver(() => layoutView()).observe(wrap);

function toImage(e) {
  const r = canvas.getBoundingClientRect(), k = scale();
  return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
}
function insideUnit(p) {
  if (S.mode !== 'single' || !unit) return false;
  const dx = p.x - S.single.x * canvas.width, dy = p.y - S.single.y * canvas.height;
  const a = (-S.single.rot * Math.PI) / 180;
  const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= unit.w / 2 + 4 && Math.abs(ly) <= unit.h / 2 + 4;
}

let drag = null;
// 박스 안쪽은 캔버스가 직접 받는다 → 글자 위에서 우클릭해도 브라우저 '이미지 저장/복사' 메뉴가 뜬다.
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const p = toImage(e);
  if (!insideUnit(p)) return;
  drag = { kind: 'move', p, x: S.single.x, y: S.single.y };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) { canvas.style.cursor = insideUnit(toImage(e)) ? 'move' : ''; return; }
  onDrag(e);
});
canvas.addEventListener('pointerup', () => { if (drag) { drag = null; persist(); } });

for (const h of hbox.querySelectorAll('.h')) {
  h.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const c = { x: S.single.x * canvas.width, y: S.single.y * canvas.height };
    const p = toImage(e);
    drag = { kind: h.dataset.h === 'rot' ? 'rot' : 'size', c, dist: Math.hypot(p.x - c.x, p.y - c.y) || 1, size: +S.single.size };
    h.setPointerCapture(e.pointerId);
  });
  h.addEventListener('pointermove', (e) => drag && onDrag(e));
  h.addEventListener('pointerup', () => { drag = null; persist(); });
}

function onDrag(e) {
  const p = toImage(e);
  if (drag.kind === 'move') {
    S.single.x = drag.x + (p.x - drag.p.x) / canvas.width;
    S.single.y = drag.y + (p.y - drag.p.y) / canvas.height;
  } else if (drag.kind === 'size') {
    const d = Math.hypot(p.x - drag.c.x, p.y - drag.c.y);
    S.single.size = Math.round(Math.min(2000, Math.max(4, (drag.size * d) / drag.dist)));
  } else {
    let deg = (Math.atan2(p.y - drag.c.y, p.x - drag.c.x) * 180) / Math.PI + 90;
    if (deg > 180) deg -= 360;
    S.single.rot = Math.round(e.shiftKey ? Math.round(deg / 15) * 15 : deg);
  }
  syncSingle();
  render();
}

$('#pos9').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !bg) return;
  const u = getUnit();
  const [fx, fy] = b.dataset.p.split(',').map(Number);
  const margin = Math.min(canvas.width, canvas.height) * 0.03;
  const hw = u.w / 2 + margin, hh = u.h / 2 + margin;
  S.single.x = (hw + fx * (canvas.width - hw * 2)) / canvas.width;
  S.single.y = (hh + fy * (canvas.height - hh * 2)) / canvas.height;
  persist(); render();
});

/* ───────── 설정 패널 연결 ───────── */
// 슬라이더 + 숫자 칸 짝
function pair(id, get, set) {
  const r = $('#' + id), n = $('#' + id + 'N');
  const apply = (v) => { set(+v); r.value = v; if (n) n.value = v; persist(); refreshAnimInfo(); render(); };
  r.addEventListener('input', () => apply(r.value));
  if (n) n.addEventListener('input', () => n.value !== '' && apply(n.value));
  return () => { r.value = get(); if (n) n.value = get(); };
}
function seg(id, get, set) {
  const el = $('#' + id);
  const paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === get()));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    set(b.dataset.v); paint(); refreshVisibility(); persist(); render();
  });
  return paint;
}
const syncers = [];
const bind = (f) => (syncers.push(f), f);

const syncSingle = () => { syncSSize(); syncSRot(); };
const syncSSize = bind(pair('sSize', () => S.single.size, (v) => (S.single.size = v)));
const syncSRot = bind(pair('sRot', () => S.single.rot, (v) => (S.single.rot = v)));
bind(pair('tSize', () => S.tile.size, (v) => (S.tile.size = v)));
const syncTRot = bind(pair('tRot', () => S.tile.rot, (v) => (S.tile.rot = v)));
bind(pair('tGapX', () => S.tile.gapX, (v) => (S.tile.gapX = v)));
bind(pair('tGapY', () => S.tile.gapY, (v) => (S.tile.gapY = v)));
bind(pair('spacing', () => S.spacing, (v) => (S.spacing = v)));
bind(pair('opacity', () => S.opacity, (v) => (S.opacity = v)));
bind(pair('fillA', () => S.fillA, (v) => (S.fillA = v)));
bind(pair('bRadius', () => S.box.radius, (v) => (S.box.radius = v)));
bind(pair('bPad', () => S.box.pad, (v) => (S.box.pad = v)));
bind(pair('bBgA', () => S.box.bgA, (v) => (S.box.bgA = v)));
bind(pair('bBa', () => S.box.ba, (v) => (S.box.ba = v)));
bind(pair('aAmp', () => S.anim.amp, (v) => (S.anim.amp = v)));
bind(pair('aWl', () => S.anim.wl, (v) => (S.anim.wl = Math.max(1, v))));
bind(seg('aSpeed', () => S.anim.speed, (v) => (S.anim.speed = v)));
bind(seg('mode', () => S.mode, (v) => (S.mode = v)));
bind(seg('kind', () => S.kind, (v) => { S.kind = v; if (v === 'draw' && !S.draw.lines.length) openPad(); }));
bind(seg('join', () => S.join, (v) => (S.join = v)));
bind(seg('boxType', () => S.box.type, (v) => (S.box.type = v)));
bind(seg('animDir', () => S.anim.dir, (v) => (S.anim.dir = v)));
bind(seg('aFps', () => S.anim.fps, (v) => (S.anim.fps = v)));
bind(seg('aScale', () => S.anim.scale, (v) => (S.anim.scale = v)));
bind(seg('aColors', () => S.anim.colors, (v) => (S.anim.colors = v)));
const resizePad = () => { applyCanvasSize(); layoutView(); refreshAnimInfo(); };
const paintPadRatio = bind(seg('padRatio', () => S.pad.ratio, (v) => { S.pad.ratio = v; resizePad(); }));
// 아래쪽 'X용 1:1 여백' 체크 상자 (여백 칸의 비율과 같은 값)
bind(() => ($('#xFit').checked = S.pad.ratio === '1:1'));
$('#xFit').addEventListener('change', (e) => {
  S.pad.ratio = e.target.checked ? '1:1' : 'none';
  paintPadRatio(); resizePad(); refreshVisibility(); persist(); render();
});
bind(seg('padFill', () => S.pad.fill, (v) => (S.pad.fill = v)));
bind(field('padColor', () => S.pad.color, (v) => (S.pad.color = v)));
bind(seg('aFormat', () => S.anim.format, (v) => (S.anim.format = v)));

$('#tRotQuick').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  S.tile.rot = +b.dataset.v; syncTRot(); persist(); render();
});

function field(id, get, set, ev = 'input') {
  const el = $('#' + id);
  el.addEventListener(ev, () => { set(el.type === 'checkbox' ? el.checked : el.value); persist(); refreshVisibility(); render(); });
  return () => { if (el.type === 'checkbox') el.checked = get(); else el.value = get(); };
}
bind(field('text', () => S.text, (v) => { S.text = v; paintFontPreviews(); }));
bind(field('weight', () => S.weight, (v) => (S.weight = v), 'change'));
bind(field('italic', () => S.italic, (v) => (S.italic = v), 'change'));
bind(field('tStagger', () => S.tile.stagger, (v) => (S.tile.stagger = v), 'change'));
bind(field('fill', () => S.fill, (v) => (S.fill = v)));
bind(field('bBg', () => S.box.bg, (v) => (S.box.bg = v)));
bind(field('bBc', () => S.box.bc, (v) => (S.box.bc = v)));
bind(field('bBw', () => S.box.bw, (v) => (S.box.bw = Math.max(0, +v || 0))));
bind(field('animOn', () => S.anim.on, (v) => (S.anim.on = v), 'change'));
bind(field('aPhase', () => S.anim.phase, (v) => (S.anim.phase = v), 'change'));

function refreshVisibility() {
  $('#text').hidden = S.kind === 'draw';
  $('#drawBox').hidden = S.kind !== 'draw';
  $('#fontSection').hidden = S.kind === 'draw';
  $('#btnDraw').textContent = S.draw.lines.length ? '손글씨 고치기' : '손글씨 그리기';
  paintThumb();
  $('#singleOpts').hidden = S.mode !== 'single';
  $('#tileOpts').hidden = S.mode !== 'tile';
  $('#boxOpts').hidden = S.box.type === 'none';
  $('#radiusRow').hidden = S.box.type !== 'round';
  $('#animOpts').hidden = !S.anim.on;
  $('#padOpts').hidden = S.pad.ratio === 'none';
  $('#xFit').checked = S.pad.ratio === '1:1';
  $('#padColorRow').hidden = S.pad.fill !== 'color';
  $$('#animOpts .tileOnly').forEach((el) => (el.hidden = S.mode !== 'tile'));
  $('#exportOpts').hidden = !isAnimated();
  const ext = S.anim.format === 'gif' ? 'GIF' : 'APNG';
  $('#btnSave').textContent = isAnimated() ? `움짤 저장 (${ext})` : '이미지 저장';
  $('#mSave').textContent = `${ext} 저장`;
  $('#colorsRow').hidden = S.anim.format === 'gif';
  $('#saveHint').textContent = isAnimated()
    ? '움짤은 아래 저장 단추로 · 우클릭은 지금 장면만 저장돼요'
    : '결과 이미지에서 우클릭해도 저장·복사할 수 있어요';
  refreshAnimInfo();
}
function refreshAnimInfo() {
  if (!bg || !isAnimated()) return;
  const { L } = loopInfo();
  const n = Math.max(2, Math.round(L * +S.anim.fps));
  const k = +S.anim.scale / 100;
  $('#animInfo').textContent =
    `${L.toFixed(1)}초 · ${n}프레임 · ${Math.round(canvas.width * k)} × ${Math.round(canvas.height * k)}` +
    (bg.frames.length > 1 ? ' · 길이는 배경 움짤을 따릅니다' : '') +
    (S.anim.format === 'gif' ? ' · GIF는 256색, X는 15MB까지 올라가요' : '') +
    (S.anim.format === 'png' && S.anim.colors === 'full' ? ' · 원본 색 APNG는 GIF보다 3~4배 커요' : '') +
    (S.anim.format === 'png' ? ' · APNG는 X에서 멈춘 그림이 돼요' : '') +
    (S.anim.format === 'png' && S.anim.colors === '256' && !bgOpaque() ? ' · 배경에 투명한 곳이 있어 원본 색으로 저장합니다' : '');
}

// 이미지 크기에 맞춰 크기 슬라이더 끝값 조절
function fitSliders() {
  if (!bg) return;
  const short = Math.min(canvas.width, canvas.height);
  $('#sSize').max = Math.max(200, Math.round(short * 0.6));
  $('#tSize').max = Math.max(120, Math.round(short * 0.3));
  $('#tGapX').max = $('#tGapY').max = Math.max(300, Math.round(short * 0.5));
  syncers.forEach((f) => f());
}

/* ───────── 손글씨 그리기 판 ───────── */
const pad = $('#pad'), pctx = pad.getContext('2d');
let padLines = [], padPen = 10, curLine = null;
function paintLines(c, lines, pen, map, color) {
  const p = new Path2D();
  traceLines(p, lines, map);
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.lineWidth = pen; c.strokeStyle = color; c.stroke(p);
}
function paintPad() {
  pctx.clearRect(0, 0, pad.width, pad.height);
  // 가운데 줄 안내선
  pctx.strokeStyle = '#e4e6ea'; pctx.lineWidth = 2; pctx.setLineDash([10, 10]);
  pctx.beginPath(); pctx.moveTo(40, pad.height * 0.7); pctx.lineTo(pad.width - 40, pad.height * 0.7); pctx.stroke();
  pctx.setLineDash([]);
  const all = curLine ? [...padLines, curLine] : padLines;
  if (all.length) paintLines(pctx, all, padPen, (x, y) => [x, y], '#1c1d22');
  else { pctx.fillStyle = '#b5b9c2'; pctx.font = '28px "Malgun Gothic", sans-serif'; pctx.textAlign = 'center'; pctx.fillText('여기에 그려 주세요', pad.width / 2, pad.height / 2); pctx.textAlign = 'start'; }
}
function paintThumb() {
  const c = $('#drawThumb'), x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  const { lines, pen } = S.draw;
  if (!lines.length) { x.fillStyle = '#9aa0ab'; x.font = '22px "Malgun Gothic", sans-serif'; x.textAlign = 'center'; x.fillText('아직 그린 손글씨가 없어요', c.width / 2, c.height / 2 + 8); x.textAlign = 'start'; return; }
  const b = drawBounds(lines, pen);
  const s = Math.min((c.width - 40) / b.w, (c.height - 30) / b.h);
  const mx = b.x0 + b.w / 2, my = b.y0 + b.h / 2;
  paintLines(x, lines, pen * s, (px, py) => [c.width / 2 + (px - mx) * s, c.height / 2 + (py - my) * s], '#1c1d22');
}
function openPad() {
  padLines = clone(S.draw.lines); padPen = +S.draw.pen; curLine = null;
  $('#penW').value = $('#penWN').value = padPen;
  $('#drawModal').hidden = false;
  paintPad();
}
function closePad(save) {
  if (save) {
    S.draw = { pen: padPen, lines: padLines };
    if (padLines.length) S.kind = 'draw';
    persist(); syncers.forEach((f) => f());
  } else if (!S.draw.lines.length && S.kind === 'draw') {
    S.kind = 'text'; syncers.forEach((f) => f()); // 아무것도 안 그리고 취소하면 글자로 되돌림
  }
  $('#drawModal').hidden = true;
  refreshVisibility(); render();
}
const padPoint = (e) => {
  const r = pad.getBoundingClientRect();
  return [Math.round(((e.clientX - r.left) / r.width) * pad.width * 10) / 10, Math.round(((e.clientY - r.top) / r.height) * pad.height * 10) / 10];
};
pad.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  pad.setPointerCapture(e.pointerId);
  curLine = [...padPoint(e)];
  paintPad();
});
pad.addEventListener('pointermove', (e) => {
  if (!curLine) return;
  for (const ev of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) {
    const [x, y] = padPoint(ev), n = curLine.length;
    if (Math.hypot(x - curLine[n - 2], y - curLine[n - 1]) >= 1.5) curLine.push(x, y);
  }
  paintPad();
});
const endLine = () => { if (curLine) { padLines.push(curLine); curLine = null; paintPad(); } };
pad.addEventListener('pointerup', endLine);
pad.addEventListener('pointercancel', endLine);
const setPen = (v) => { padPen = Math.max(1, +v || 1); $('#penW').value = $('#penWN').value = padPen; paintPad(); };
$('#penW').addEventListener('input', (e) => setPen(e.target.value));
$('#penWN').addEventListener('input', (e) => e.target.value !== '' && setPen(e.target.value));
$('#padUndo').onclick = () => { padLines.pop(); paintPad(); };
$('#padClear').onclick = () => { padLines = []; paintPad(); };
$('#padCancel').onclick = () => closePad(false);
$('#padDone').onclick = () => closePad(true);
$('#btnDraw').onclick = openPad;
$('#drawThumb').onclick = openPad;
document.addEventListener('keydown', (e) => {
  if ($('#drawModal').hidden) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); $('#padUndo').click(); }
  if (e.key === 'Escape') closePad(false);
});

/* ───────── 테두리 여러 겹 ───────── */
function renderStrokes() {
  const box = $('#strokes');
  box.innerHTML = '';
  if (!S.strokes.length) box.innerHTML = '<div class="emptyStroke">테두리 없음</div>';
  S.strokes.forEach((k, i) => {
    const row = document.createElement('div');
    row.className = 'strokeRow';
    row.innerHTML = `<span class="lbl">${i + 1}겹</span>
      <input type="color" value="${k.c}" title="색">
      <input type="number" class="num" min="0" max="80" step="0.5" value="${k.w}" title="두께(px)">
      <input type="range" min="0" max="100" value="${k.a}" title="투명도 ${k.a}%">
      <button class="del" title="이 테두리 빼기">✕</button>`;
    const [col, w, a] = row.querySelectorAll('input');
    col.oninput = () => { k.c = col.value; persist(); render(); };
    w.oninput = () => { k.w = Math.max(0, +w.value || 0); persist(); render(); };
    a.oninput = () => { k.a = +a.value; a.title = `투명도 ${k.a}%`; persist(); render(); };
    row.querySelector('.del').onclick = () => { S.strokes.splice(i, 1); renderStrokes(); persist(); render(); };
    box.appendChild(row);
  });
}
$('#btnAddStroke').onclick = () => {
  const palette = ['#000000', '#ffffff', '#5b8cff', '#ff5c8a', '#ffd166'];
  S.strokes.push({ w: 3, c: palette[S.strokes.length % palette.length], a: 100 });
  renderStrokes(); persist(); render();
};

/* ───────── 폰트 목록(뷰어) ───────── */
const COMMON_FONTS = [
  'Malgun Gothic', 'Gulim', 'Dotum', 'Batang', 'Gungsuh', 'NanumGothic', 'NanumGothicCoding', 'NanumMyeongjo',
  'NanumBarunGothic', 'NanumSquare', 'NanumSquareRound', 'Nanum Pen Script', 'Nanum Brush Script', 'Pretendard',
  'Pretendard Variable', 'Noto Sans KR', 'Noto Serif KR', 'Spoqa Han Sans Neo', 'IBM Plex Sans KR', 'Gmarket Sans',
  'GmarketSansMedium', 'Black Han Sans', 'Do Hyeon', 'Jua', 'Gowun Dodum', 'Gowun Batang', 'SUIT', 'Wanted Sans',
  'D2Coding', 'S-Core Dream', 'Cafe24 Ssurround', 'Arial', 'Arial Black', 'Helvetica', 'Verdana', 'Tahoma',
  'Trebuchet MS', 'Segoe UI', 'Segoe UI Black', 'Segoe Print', 'Segoe Script', 'Georgia', 'Times New Roman',
  'Palatino Linotype', 'Book Antiqua', 'Garamond', 'Courier New', 'Consolas', 'Cascadia Code', 'Lucida Console',
  'Impact', 'Comic Sans MS', 'Calibri', 'Cambria', 'Candara', 'Constantia', 'Corbel', 'Franklin Gothic Medium',
  'Gabriola', 'Ink Free', 'Bahnschrift', 'Sitka Text', 'Yu Gothic', 'Meiryo', 'MS Gothic', 'Microsoft YaHei',
  'SimSun', 'Roboto', 'Open Sans', 'Montserrat', 'Lato', 'Poppins', 'Inter', 'Apple SD Gothic Neo', 'AppleMyungjo',
];
const fontState = { all: [], source: {}, filter: '' };

function fontInstalled(name) {
  const m = document.createElement('canvas').getContext('2d');
  const probe = 'mmmWWWlli가나다힣1234';
  for (const base of ['monospace', 'serif', 'sans-serif']) {
    m.font = `40px ${base}`; const a = m.measureText(probe).width;
    m.font = `40px "${name}", ${base}`; const b = m.measureText(probe).width;
    if (a !== b) return true;
  }
  return false;
}
function addFonts(names, tag) {
  for (const n of names) {
    if (!fontState.source[n]) { fontState.all.push(n); fontState.source[n] = tag; }
  }
  fontState.all.sort((a, b) => a.localeCompare(b, 'ko'));
  if (!fontState.source[S.font]) { fontState.all.unshift(S.font); fontState.source[S.font] = 'saved'; }
  paintFontList();
}

function paintFontList() {
  const list = $('#fontList');
  const q = fontState.filter.trim().toLowerCase();
  const names = fontState.all.filter((n) => !q || n.toLowerCase().includes(q));
  list.innerHTML = '';
  if (!names.length) list.innerHTML = '<div class="fontEmpty">찾는 폰트가 없어요</div>';
  const frag = document.createDocumentFragment();
  for (const n of names) {
    const d = document.createElement('div');
    d.className = 'fontItem' + (n === S.font ? ' on' : '');
    d.dataset.font = n;
    const tag = fontState.source[n] === 'file' ? '<span class="tag">추가한 파일</span>' : '';
    d.innerHTML = `<div class="fn"></div><div class="fp"></div>`;
    d.querySelector('.fn').textContent = n;
    d.querySelector('.fn').insertAdjacentHTML('beforeend', tag);
    const fp = d.querySelector('.fp');
    fp.style.fontFamily = `"${n}", sans-serif`;
    fp.textContent = S.text || n;
    frag.appendChild(d);
  }
  list.appendChild(frag);
  $('#fontCount').textContent = `${fontState.all.length}개 폰트`;
  $('#fontCur').textContent = S.font;
}
function paintFontPreviews() {
  for (const fp of $$('#fontList .fp')) fp.textContent = S.text || fp.parentElement.dataset.font;
}
$('#fontList').addEventListener('click', async (e) => {
  const it = e.target.closest('.fontItem'); if (!it) return;
  S.font = it.dataset.font;
  $$('#fontList .fontItem.on').forEach((x) => x.classList.remove('on'));
  it.classList.add('on');
  $('#fontCur').textContent = S.font;
  persist();
  try { await document.fonts.load(fontStr(40), S.text || 'a'); } catch {}
  unitKey = '';
  render();
});
$('#fontSearch').addEventListener('input', (e) => { fontState.filter = e.target.value; paintFontList(); });

async function loadLocalFonts(fromClick) {
  if (!('queryLocalFonts' in window)) {
    if (fromClick) toast('이 브라우저는 PC 폰트 전체 목록을 못 읽어요. Chrome이나 Edge에서 열어 주세요');
    return;
  }
  try {
    const fonts = await window.queryLocalFonts();
    const fams = [...new Set(fonts.map((f) => f.family))];
    localStorage.setItem('wm.localFonts', JSON.stringify(fams));
    addFonts(fams, 'local');
    if (fromClick) toast(`PC 폰트 ${fams.length}개를 불러왔어요`);
  } catch (e) {
    if (fromClick) toast('폰트 읽기 권한이 거절됐어요');
  }
}
$('#btnLocalFonts').onclick = () => loadLocalFonts(true);

$('#fontFile').addEventListener('change', async (e) => {
  const added = [];
  for (const f of e.target.files) {
    const name = f.name.replace(/\.[^.]+$/, '');
    try {
      const face = new FontFace(name, await f.arrayBuffer());
      await face.load(); document.fonts.add(face);
      added.push(name);
    } catch { toast(`${f.name}: 읽을 수 없는 폰트예요`); }
  }
  e.target.value = '';
  if (added.length) {
    addFonts(added, 'file');
    S.font = added[0]; persist(); paintFontList(); render();
    toast(`폰트 ${added.length}개를 추가했어요 (새로고침하면 다시 추가해야 해요)`);
  }
});

function initFonts() {
  const found = COMMON_FONTS.filter(fontInstalled);
  addFonts(found, 'common');
  try {
    const saved = JSON.parse(localStorage.getItem('wm.localFonts') || '[]');
    if (saved.length) addFonts(saved, 'local');
  } catch {}
}

/* ───────── 움짤 PNG(APNG) 만들기 ───────── */
const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
const u32be = (...vals) => { const b = new Uint8Array(vals.length * 4), dv = new DataView(b.buffer); vals.forEach((v, i) => dv.setUint32(i * 4, v)); return b; };
async function zlib(u8) {
  const s = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
// px(RGBA, 가로 W)에서 (x0,y0,w,h) 부분을 bpp(3=RGB, 4=RGBA)로 꺼낸다
// prev를 주면 앞 프레임과 같은 픽셀은 투명(0)으로 비운다 → 겹쳐 그리기(OVER)용, 압축이 훨씬 잘 된다
function crop(px, W, x0, y0, w, h, bpp, prev) {
  const out = new Uint8Array(w * h * bpp);
  let o = 0;
  for (let y = 0; y < h; y++) {
    let i = ((y0 + y) * W + x0) * 4;
    for (let x = 0; x < w; x++, i += 4) {
      if (prev && px[i] === prev[i] && px[i + 1] === prev[i + 1] && px[i + 2] === prev[i + 2] && px[i + 3] === prev[i + 3]) {
        o += 4; continue;
      }
      out[o++] = px[i]; out[o++] = px[i + 1]; out[o++] = px[i + 2];
      if (bpp === 4) out[o++] = px[i + 3];
    }
  }
  return out;
}
// 앞 프레임과 달라진 곳을 감싸는 사각형
function diffRect(a, b, W, H) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  const a32 = new Uint32Array(a.buffer, a.byteOffset, W * H), b32 = new Uint32Array(b.buffer, b.byteOffset, W * H);
  for (let y = 0; y < H; y++) {
    const r = y * W;
    for (let x = 0; x < W; x++) {
      if (a32[r + x] !== b32[r + x]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; y1 = y;
      }
    }
  }
  if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
// 줄마다 None/Sub/Up/Paeth 중 가장 잘 줄어들 필터를 고른다
function filterRows(px, w, h, bpp) {
  const st = w * bpp, out = new Uint8Array((st + 1) * h);
  const cand = [new Uint8Array(st), new Uint8Array(st), new Uint8Array(st), new Uint8Array(st)];
  const types = [0, 1, 2, 4];
  for (let y = 0; y < h; y++) {
    const row = y * st, prev = row - st;
    const sums = [0, 0, 0, 0];
    for (let i = 0; i < st; i++) {
      const x = px[row + i];
      const a = i >= bpp ? px[row + i - bpp] : 0;
      const b = y ? px[prev + i] : 0;
      const c = y && i >= bpp ? px[prev + i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const v0 = x, v1 = (x - a) & 255, v2 = (x - b) & 255, v3 = (x - pr) & 255;
      cand[0][i] = v0; cand[1][i] = v1; cand[2][i] = v2; cand[3][i] = v3;
      sums[0] += v0 < 128 ? v0 : 256 - v0; sums[1] += v1 < 128 ? v1 : 256 - v1;
      sums[2] += v2 < 128 ? v2 : 256 - v2; sums[3] += v3 < 128 ? v3 : 256 - v3;
    }
    let best = 0; for (let k = 1; k < 4; k++) if (sums[k] < sums[best]) best = k;
    out[y * (st + 1)] = types[best];
    out.set(cand[best], y * (st + 1) + 1);
  }
  return out;
}

// 256색 줄이기: 15비트 칸으로 모은 뒤 median cut
function buildPalette(frames, max) {
  const cnt = new Uint32Array(32768), sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
  for (const px of frames) {
    for (let p = 0; p < px.length; p += 4) {
      const r = px[p], g = px[p + 1], b = px[p + 2], key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      cnt[key]++; sr[key] += r; sg[key] += g; sb[key] += b;
    }
  }
  const keys = []; for (let i = 0; i < 32768; i++) if (cnt[i]) keys.push(i);
  const ch = (key, c) => (c === 0 ? key >> 10 : c === 1 ? (key >> 5) & 31 : key & 31);
  const stat = (box) => {
    let total = 0, best = 0, bestRange = -1;
    for (let c = 0; c < 3; c++) {
      let lo = 31, hi = 0;
      for (const kk of box) { const v = ch(kk, c); if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo > bestRange) { bestRange = hi - lo; best = c; }
    }
    for (const kk of box) total += cnt[kk];
    return { c: best, range: bestRange, score: bestRange * Math.sqrt(total) };
  };
  let boxes = [{ keys, ...stat(keys) }];
  while (boxes.length < max) {
    let bi = -1, bs = 0;
    boxes.forEach((b, i) => { if (b.range > 0 && b.score > bs) { bs = b.score; bi = i; } });
    if (bi < 0) break;
    const b = boxes[bi];
    // 픽셀 수 가운데가 아니라 색 범위 가운데에서 나눈다 (배경 한 색이 대부분이어도 글자 색이 살아남게)
    let lo = 31, hi = 0;
    for (const kk of b.keys) { const v = ch(kk, b.c); if (v < lo) lo = v; if (v > hi) hi = v; }
    const mid = (lo + hi) >> 1;
    const a1 = b.keys.filter((kk) => ch(kk, b.c) <= mid), a2 = b.keys.filter((kk) => ch(kk, b.c) > mid);
    boxes.splice(bi, 1, { keys: a1, ...stat(a1) }, { keys: a2, ...stat(a2) });
  }
  return boxes.map((b) => {
    let n = 0, r = 0, g = 0, bb = 0;
    for (const kk of b.keys) { n += cnt[kk]; r += sr[kk]; g += sg[kk]; bb += sb[kk]; }
    return [Math.round(r / n), Math.round(g / n), Math.round(bb / n)];
  });
}
// 15비트 색 → 가장 가까운 팔레트 번호(1부터)
function paletteLut(pal) {
  const lut = new Uint8Array(32768);
  for (let key = 0; key < 32768; key++) {
    const r = ((key >> 10) << 3) + 4, g = (((key >> 5) & 31) << 3) + 4, b = ((key & 31) << 3) + 4;
    let best = 0, bd = Infinity;
    for (let i = 0; i < pal.length; i++) {
      const dr = r - pal[i][0], dg = g - pal[i][1], db = b - pal[i][2];
      const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
      if (d < bd) { bd = d; best = i; }
    }
    lut[key] = best + 1;
  }
  return lut;
}
function diffRect8(a, b, W, H) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const r = y * W;
    for (let x = 0; x < W; x++) if (a[r + x] !== b[r + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  }
  if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
// 색 번호 줄(필터 0). prev가 있으면 안 바뀐 곳은 0(투명)
function crop8(idx, W, rc, prev) {
  const out = new Uint8Array((rc.w + 1) * rc.h);
  for (let y = 0; y < rc.h; y++) {
    const s = (rc.y + y) * W + rc.x, o = y * (rc.w + 1) + 1;
    for (let x = 0; x < rc.w; x++) out[o + x] = prev && prev[s + x] === idx[s + x] ? 0 : idx[s + x];
  }
  return out;
}

function bgOpaque() {
  if (bg.opaque !== undefined) return bg.opaque;
  const oc = document.createElement('canvas'); oc.width = bg.frames[0].bmp.width; oc.height = bg.frames[0].bmp.height;
  const g = oc.getContext('2d', { willReadFrequently: true });
  bg.opaque = bg.frames.every((f) => {
    g.clearRect(0, 0, oc.width, oc.height); g.drawImage(f.bmp, 0, 0);
    const d = g.getImageData(0, 0, oc.width, oc.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return false;
    return true;
  });
  return bg.opaque;
}

let exportJob = 0;
async function buildApng(onProgress, job) {
  const { L } = loopInfo();
  const n = Math.max(2, Math.round(L * +S.anim.fps));
  const k = +S.anim.scale / 100;
  const w = Math.max(1, Math.floor(canvas.width * k)), h = Math.max(1, Math.floor(canvas.height * k));
  const oc = document.createElement('canvas'); oc.width = w; oc.height = h;
  const g = oc.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  // 지연 시간을 ms로 반올림하면 한 바퀴 길이가 어긋나므로 누적으로 나눠 준다
  const delays = []; let acc = 0;
  for (let i = 1; i <= n; i++) { const e = Math.round((L * 1000 * i) / n); delays.push(e - acc); acc = e; }

  // 배경이 불투명하면: 바뀐 픽셀만 남기고 나머지는 투명으로 두어 앞 프레임 위에 겹쳐 그린다.
  // 배경에 투명한 곳이 있으면 겹쳐 그리기가 안 되므로 바뀐 사각형을 통째로 바꿔 끼운다.
  const over = bgOpaque();
  const frameAt = (i) => {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
    g.setTransform(k, 0, 0, k, 0, 0);
    drawScene(g, (L * i) / n);
    return g.getImageData(0, 0, w, h).data;
  };
  // 256색: 배경이 불투명할 때만 (0번 색은 '안 바뀜' 투명 자리)
  const quant = S.anim.colors === '256' && over;
  let lut = null;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  const ihdr = new Uint8Array(13); new DataView(ihdr.buffer).setUint32(0, w); new DataView(ihdr.buffer).setUint32(4, h);
  ihdr.set([8, quant ? 3 : 6, 0, 0, 0], 8);
  parts.push(pngChunk('IHDR', ihdr));
  if (quant) {
    const samples = [0, Math.floor(n / 3), Math.floor((2 * n) / 3)].map(frameAt);
    const pal = buildPalette(samples, 255);
    lut = paletteLut(pal);
    const plte = new Uint8Array(256 * 3);
    pal.forEach((c, i) => plte.set(c, (i + 1) * 3));
    parts.push(pngChunk('PLTE', plte), pngChunk('tRNS', new Uint8Array([0])));
  }
  parts.push(pngChunk('acTL', u32be(n, 0)));
  let seq = 0, prev = null;
  for (let i = 0; i < n; i++) {
    if (job !== exportJob) return null;
    const px = frameAt(i);
    const useOver = over && !!prev;
    let rc, raw;
    if (quant) {
      const idx = new Uint8Array(w * h);
      for (let p = 0, q = 0; q < idx.length; p += 4, q++) idx[q] = lut[((px[p] >> 3) << 10) | ((px[p + 1] >> 3) << 5) | (px[p + 2] >> 3)];
      rc = prev ? diffRect8(prev, idx, w, h) : { x: 0, y: 0, w, h };
      raw = crop8(idx, w, rc, useOver ? prev : null);
      prev = idx;
    } else {
      // 첫 프레임은 전체, 나머지는 앞 프레임과 달라진 사각형만
      rc = prev ? diffRect(prev, px, w, h) : { x: 0, y: 0, w, h };
      raw = filterRows(crop(px, w, rc.x, rc.y, rc.w, rc.h, 4, useOver ? prev : null), rc.w, rc.h, 4);
      prev = px;
    }
    const data = await zlib(raw);
    const fc = new Uint8Array(26), dv = new DataView(fc.buffer);
    dv.setUint32(0, seq++); dv.setUint32(4, rc.w); dv.setUint32(8, rc.h); dv.setUint32(12, rc.x); dv.setUint32(16, rc.y);
    dv.setUint16(20, delays[i]); dv.setUint16(22, 1000); fc[24] = 0; fc[25] = useOver ? 1 : 0;
    parts.push(pngChunk('fcTL', fc));
    if (i === 0) parts.push(pngChunk('IDAT', data));
    else { const fd = new Uint8Array(4 + data.length); new DataView(fd.buffer).setUint32(0, seq++); fd.set(data, 4); parts.push(pngChunk('fdAT', fd)); }
    onProgress((i + 1) / n);
    await new Promise((r) => setTimeout(r, 0));
  }
  parts.push(pngChunk('IEND', new Uint8Array(0)));
  return { blob: new Blob(parts, { type: 'image/png' }), n, L, w, h };
}

/* ───────── 움짤 GIF 만들기 (X·트위터는 GIF만 움직인다) ───────── */
// GIF LZW 압축. 사전은 (앞 코드 × 256 + 색 번호) 칸에 넣고, 쓴 칸만 기억했다가 지운다.
const LZW_TAB = new Int16Array(4096 * 256).fill(-1);
function lzw(indices) {
  const MIN = 8, CLEAR = 256, EOI = 257;
  const out = [];
  let size = MIN + 1, next = EOI + 1, cur = 0, bits = 0;
  const used = [];
  const emit = (code) => {
    cur |= code << bits; bits += size;
    while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; }
  };
  const reset = () => { for (const k of used) LZW_TAB[k] = -1; used.length = 0; size = MIN + 1; next = EOI + 1; };
  emit(CLEAR);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i], key = prefix * 256 + c, v = LZW_TAB[key];
    if (v >= 0) { prefix = v; continue; }
    emit(prefix);
    if (next < 4096) {
      LZW_TAB[key] = next++; used.push(key);
      if (next > 1 << size && size < 12) size++;
    } else { emit(CLEAR); reset(); }
    prefix = c;
  }
  emit(prefix); emit(EOI);
  if (bits > 0) out.push(cur & 255);
  reset();
  return out;
}
function gifBlocks(bytes) {
  const out = new Uint8Array(bytes.length + Math.ceil(bytes.length / 255) + 2);
  let o = 0; out[o++] = 8; // 최소 코드 크기
  for (let i = 0; i < bytes.length; i += 255) {
    const n = Math.min(255, bytes.length - i);
    out[o++] = n;
    for (let j = 0; j < n; j++) out[o++] = bytes[i + j];
  }
  out[o++] = 0;
  return out.subarray(0, o);
}
const u16le = (v) => [v & 255, (v >> 8) & 255];

async function buildGif(onProgress, job) {
  const { L } = loopInfo();
  const n = Math.max(2, Math.round(L * +S.anim.fps));
  const k = +S.anim.scale / 100;
  const w = Math.max(1, Math.floor(canvas.width * k)), h = Math.max(1, Math.floor(canvas.height * k));
  const oc = document.createElement('canvas'); oc.width = w; oc.height = h;
  const g = oc.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  const frameAt = (i) => {
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
    g.setTransform(k, 0, 0, k, 0, 0);
    drawScene(g, (L * i) / n);
    return g.getImageData(0, 0, w, h).data;
  };
  // GIF 지연은 1/100초 단위. 누적으로 나눠 한 바퀴 길이를 맞춘다 (최소 2 = 0.02초)
  const delays = []; let acc = 0;
  for (let i = 1; i <= n; i++) { const e = Math.round((L * 100 * i) / n); delays.push(Math.max(2, e - acc)); acc = e; }

  // 배경이 불투명하면 바뀐 픽셀만 그리고(0번 = 투명 = 안 바뀜), 아니면 매 프레임 통째로
  const over = bgOpaque();
  const pal = buildPalette([0, Math.floor(n / 3), Math.floor((2 * n) / 3)].map(frameAt), 255);
  const lut = paletteLut(pal);
  const ct = new Uint8Array(256 * 3);
  pal.forEach((c, i) => ct.set(c, (i + 1) * 3));

  const parts = [
    new TextEncoder().encode('GIF89a'),
    new Uint8Array([...u16le(w), ...u16le(h), 0xf7, 0, 0]),
    ct,
    new Uint8Array([0x21, 0xff, 0x0b, ...new TextEncoder().encode('NETSCAPE2.0'), 3, 1, 0, 0, 0]), // 무한 반복
  ];
  let prev = null;
  for (let i = 0; i < n; i++) {
    if (job !== exportJob) return null;
    const px = frameAt(i);
    const idx = new Uint8Array(w * h);
    for (let p = 0, q = 0; q < idx.length; p += 4, q++) {
      idx[q] = !over && px[p + 3] < 128 ? 0 : lut[((px[p] >> 3) << 10) | ((px[p + 1] >> 3) << 5) | (px[p + 2] >> 3)];
    }
    const delta = over && prev;
    const rc = delta ? diffRect8(prev, idx, w, h) : { x: 0, y: 0, w, h };
    const sub = new Uint8Array(rc.w * rc.h);
    for (let y = 0; y < rc.h; y++) {
      const s = (rc.y + y) * w + rc.x;
      for (let x = 0; x < rc.w; x++) sub[y * rc.w + x] = delta && prev[s + x] === idx[s + x] ? 0 : idx[s + x];
    }
    prev = idx;
    const disposal = over ? 1 : 2;
    const transparent = delta || !over ? 1 : 0;
    parts.push(new Uint8Array([0x21, 0xf9, 4, (disposal << 2) | transparent, ...u16le(delays[i]), 0, 0]));
    parts.push(new Uint8Array([0x2c, ...u16le(rc.x), ...u16le(rc.y), ...u16le(rc.w), ...u16le(rc.h), 0]));
    parts.push(gifBlocks(lzw(sub)));
    onProgress((i + 1) / n);
    await new Promise((r) => setTimeout(r, 0));
  }
  parts.push(new Uint8Array([0x3b]));
  return { blob: new Blob(parts, { type: 'image/gif' }), n, L, w, h };
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

let resultUrl = null, resultBlob = null, resultName = '';
async function exportAnimated() {
  const job = ++exportJob;
  const modal = $('#modal'), bar = $('#mProg i'), im = $('#mImg');
  modal.hidden = false; im.hidden = true; $('#mVid').hidden = true; $('#mSave').disabled = true;
  $('#mTitle').textContent = '움짤 만드는 중…'; $('#mInfo').textContent = ''; bar.style.width = '0';
  const gif = S.anim.format === 'gif';
  const res = await (gif ? buildGif : buildApng)((p) => {
    bar.style.width = p * 100 + '%';
    $('#mInfo').textContent = `${Math.round(p * 100)}%`;
  }, job);
  if (!res || job !== exportJob) return;
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultBlob = res.blob; resultUrl = URL.createObjectURL(res.blob);
  im.src = resultUrl; im.hidden = false; $('#mSave').disabled = false;
  $('#mTitle').textContent = '움짤 완성';
  $('#mInfo').textContent = `${res.w} × ${res.h} · ${res.n}프레임 · ${res.L.toFixed(1)}초 · ${(res.blob.size / 1048576).toFixed(1)}MB`;
  resultName = `${imgName}_watermark.${gif ? 'gif' : 'png'}`;
  if (gif && res.blob.size > 15 * 1048576) $('#mInfo').textContent += ' · X에 올리기엔 커요 (15MB까지). 저장 크기를 줄여 보세요';
  download(resultBlob, resultName);
  toast(`움짤 ${gif ? 'GIF' : 'APNG'}를 저장했어요`);
}
$('#mSave').onclick = () => resultBlob && download(resultBlob, resultName);
$('#mClose').onclick = () => { exportJob++; $('#modal').hidden = true; };
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('#mClose').click(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) $('#mClose').click(); });

/* ───────── 저장 · 복사 ───────── */
function stillBlob() {
  const oc = document.createElement('canvas'); oc.width = canvas.width; oc.height = canvas.height;
  drawScene(oc.getContext('2d'), 0);
  return new Promise((res) => oc.toBlob(res, 'image/png'));
}
$('#btnSave').onclick = async () => {
  if (!bg) return toast('먼저 이미지를 불러와 주세요');
  if (isAnimated()) return exportAnimated();
  download(await stillBlob(), `${imgName}_watermark.png`);
  toast('이미지를 저장했어요');
};
$('#btnCopy').onclick = async () => {
  if (!bg) return toast('먼저 이미지를 불러와 주세요');
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': stillBlob() })]);
    toast(isAnimated() ? '클립보드에 복사했어요 (클립보드는 멈춘 그림만 돼요)' : '클립보드에 복사했어요');
  } catch { toast('복사하지 못했어요. 이미지 위에서 우클릭 → 이미지 복사를 써 보세요'); }
};

$('#btnReset').onclick = () => {
  if (!confirm('글자 효과, 박스, 표기 방식, 움직임 설정을 처음으로 되돌릴까요?')) return;
  const keep = { text: S.text, font: S.font };
  S = Object.assign(clone(DEF), keep);
  syncers.forEach((f) => f()); renderStrokes(); refreshVisibility(); paintFontList(); persist(); render();
};

let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ───────── 시작 ───────── */
syncers.forEach((f) => f());
renderStrokes();
refreshVisibility();
initFonts();
// 이전에 권한을 허락했으면 조용히 다시 불러온다
navigator.permissions?.query({ name: 'local-fonts' }).then((p) => p.state === 'granted' && loadLocalFonts(false)).catch(() => {});
