// 워터마크 그리기 (화면과 상관없는 계산만)
import { rgba } from './util.js';
import { frameAtTime } from './decode.js';

export const WM_DEFAULT = {
  kind: 'text', // text | draw
  // 손글씨: 선마다 [x,y,x,y…] (그리기 판 1200×480 기준). src가 image면 불러온 PNG(img = 저장 이름표)
  draw: { pen: 10, lines: [], src: 'pen', img: '', tint: false, scale: 100, rot: 0 }, // scale·rot: 이미지 '변형'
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

export const fontStr = (S, size) => `${S.italic ? 'italic ' : ''}${S.weight} ${size}px "${S.font}", "Malgun Gothic", sans-serif`;

/* ───── 모양: 크기(gw, gh)와 '굵기를 더해 칠하기'. extra=0이면 본체, >0이면 그만큼 두껍게(테두리용) ───── */
function textShape(S, size) {
  const text = S.text || ' ';
  const m = document.createElement('canvas').getContext('2d');
  m.font = fontStr(S, size);
  m.letterSpacing = S.spacing + 'px';
  const tm = m.measureText(text);
  let L = tm.actualBoundingBoxLeft, R = tm.actualBoundingBoxRight;
  let A = tm.actualBoundingBoxAscent, D = tm.actualBoundingBoxDescent;
  if (!(L + R > 0)) { L = 0; R = Math.max(tm.width, size * 0.5); }
  if (!(A + D > 0)) { A = size * 0.8; D = size * 0.2; }
  return {
    gw: L + R, gh: A + D,
    paint(t, cx, cy, extra, style) {
      t.font = fontStr(S, size); t.letterSpacing = S.spacing + 'px';
      const tx = cx - (R - L) / 2, ty = cy + (A - D) / 2;
      if (extra > 0) { t.lineWidth = extra; t.strokeStyle = style; t.strokeText(text, tx, ty); }
      else { t.fillStyle = style; t.fillText(text, tx, ty); }
    },
  };
}

export function drawBounds(lines, pen) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lines) for (let i = 0; i < l.length; i += 2) {
    if (l[i] < x0) x0 = l[i]; if (l[i] > x1) x1 = l[i];
    if (l[i + 1] < y0) y0 = l[i + 1]; if (l[i + 1] > y1) y1 = l[i + 1];
  }
  return { x0: x0 - pen / 2, y0: y0 - pen / 2, w: x1 - x0 + pen, h: y1 - y0 + pen };
}
// 점들을 부드러운 곡선으로 (가운데 점을 이어 2차 곡선)
export function traceLines(p, lines, map) {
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
export function paintLines(c, lines, pen, map, color) {
  const p = new Path2D();
  traceLines(p, lines, map);
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.lineWidth = pen; c.strokeStyle = color; c.stroke(p);
}
/* ───── 불러온 손글씨 이미지 (배경 투명 PNG) ───── */
const signImgs = new Map(); // 이름표 → 투명한 가장자리를 잘라 낸 canvas
export const signImage = (id) => (id && signImgs.get(id)) || null;
const SIGN_MAX = 1400;
// 그림을 읽어 투명한 가장자리를 잘라 둔다. 보이는 곳이 없으면 null
export async function loadSignImage(id, src) {
  if (signImgs.has(id)) return signImgs.get(id);
  const bmp = await createImageBitmap(src instanceof Blob ? src : await (await fetch(src)).blob());
  const k = Math.min(1, SIGN_MAX / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const d = x.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let i = y * w * 4 + 3, xx = 0; xx < w; xx++, i += 4) {
    if (d[i] > 8) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const t = document.createElement('canvas'); t.width = x1 - x0 + 1; t.height = y1 - y0 + 1;
  t.getContext('2d').drawImage(c, -x0, -y0);
  // 바탕이 안 투명한지 (네 귀퉁이가 다 불투명하면 투명 PNG가 아니다)
  t.opaque = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].every(([px, py]) => d[(py * w + px) * 4 + 3] > 250);
  signImgs.set(id, t);
  return t;
}
function imageShape(S, size, img) {
  const s = (size * 1.2 * Math.max(1, +S.draw.scale || 100) / 100) / img.height;
  // 변형: 크기를 맞추고 돌린 그림을 한 장 만들어 둔다 (테두리·글자 색도 이 그림 모양을 따른다)
  const w0 = img.width * s, h0 = img.height * s, a = ((+S.draw.rot || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const gw = w0 * cos + h0 * sin, gh = w0 * sin + h0 * cos;
  const base = document.createElement('canvas'); base.width = Math.max(1, Math.ceil(gw)); base.height = Math.max(1, Math.ceil(gh));
  { const x = base.getContext('2d'); x.imageSmoothingQuality = 'high'; x.translate(base.width / 2, base.height / 2); x.rotate(a); x.drawImage(img, -w0 / 2, -h0 / 2, w0, h0); }
  img = base;
  const sil = new Map(); // 색 → 그 색으로 칠한 모양
  const silOf = (style) => {
    if (!sil.has(style)) {
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(gw)); c.height = Math.max(1, Math.ceil(gh));
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      x.globalCompositeOperation = 'source-in'; x.fillStyle = style; x.fillRect(0, 0, c.width, c.height);
      sil.set(style, c);
    }
    return sil.get(style);
  };
  return {
    gw, gh,
    paint(t, cx, cy, extra, style) {
      const m = silOf(style), ox = cx - gw / 2, oy = cy - gh / 2;
      t.drawImage(m, ox, oy, gw, gh);
      if (!(extra > 0)) return;
      // 테두리: 모양을 둘레로 여러 번 밀어 찍어 굵힌다
      const r = extra / 2;
      for (const rr of [r, r * 0.66, r * 0.33]) {
        const n = Math.max(12, Math.ceil(rr * 1.6));
        for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; t.drawImage(m, ox + Math.cos(a) * rr, oy + Math.sin(a) * rr, gw, gh); }
      }
    },
    // 글자 색으로 칠하지 않으면 그림 색 그대로
    body: S.draw.tint ? null : (t, cx, cy, alpha) => { t.globalAlpha = alpha; t.drawImage(img, cx - gw / 2, cy - gh / 2, gw, gh); t.globalAlpha = 1; },
  };
}
function drawShape(S, size) {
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

// 워터마크 한 덩어리(박스 + 글자 + 테두리). 가운데가 (cx, cy).
function makeUnit(S, size) {
  const img = S.kind === 'draw' && S.draw.src === 'image' ? signImage(S.draw.img) : null;
  const shape = img ? imageShape(S, size, img) : S.kind === 'draw' && S.draw.src !== 'image' && S.draw.lines.length ? drawShape(S, size) : textShape(S, size);
  const { gw, gh } = shape;
  const sw = S.strokes.reduce((s, k) => s + (+k.w || 0), 0);
  const boxOn = S.box.type !== 'none';
  const pad = boxOn ? +S.box.pad : 0;
  const bw = boxOn ? +S.box.bw : 0;
  const w = gw + sw * 2 + pad * 2 + bw;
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
  // 바깥 테두리부터 안쪽으로. 겹치는 곳은 지우고 다시 칠해서 반투명끼리 섞이지 않게.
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
  t.globalCompositeOperation = 'source-over';
  if (shape.body) shape.body(t, cx, cy, S.fillA / 100); else shape.paint(t, cx, cy, 0, rgba(S.fill, S.fillA));
  u.drawImage(tc, 0, 0);
  return { c: uc, cx, cy, w, h };
}

// 모양이 바뀔 때만 다시 만든다 (움짤 미리보기가 매 프레임 그리므로)
let unitCache = null, unitKey = '';
export function getUnit(S) {
  const size = Math.max(1, +(S.mode === 'tile' ? S.tile.size : S.single.size));
  const key = JSON.stringify([S.kind, S.draw, !!signImage(S.draw.img), S.text, S.font, S.weight, S.italic, S.spacing, S.fill, S.fillA, S.strokes, S.join, S.box, size]);
  if (key !== unitKey) { unitCache = makeUnit(S, size); unitKey = key; }
  return unitCache;
}
export const resetUnitCache = () => { unitKey = ''; };

/* ───── 배경과 여백 ───── */
// 결과 크기: 여백 비율을 맞추고 이미지는 가운데
export function layoutFor(S, bg) {
  const iw = bg.frames[0].bmp.width, ih = bg.frames[0].bmp.height;
  let W = iw, H = ih;
  if (S.pad.ratio !== 'none') {
    const [ra, rb] = S.pad.ratio.split(':').map(Number), r = ra / rb;
    if (iw / ih < r) W = Math.round(ih * r); else H = Math.round(iw / r);
  }
  return { W, H, iw, ih, ox: Math.round((W - iw) / 2), oy: Math.round((H - ih) / 2) };
}
const blurCache = new WeakMap();
function blurredOf(bmp, W, H) {
  const key = W + 'x' + H;
  const hit = blurCache.get(bmp);
  if (hit && hit.key === key) return hit.c;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const s = Math.max(W / bmp.width, H / bmp.height) * 1.15;
  const bw = bmp.width * s, bh = bmp.height * s;
  x.filter = `blur(${Math.round(Math.max(W, H) / 35)}px) brightness(0.92)`;
  x.drawImage(bmp, (W - bw) / 2, (H - bh) / 2, bw, bh);
  blurCache.set(bmp, { key, c });
  return c;
}

export const isAnimated = (S, bg) => !!bg && (S.anim.on || bg.frames.length > 1);
// 한 바퀴 길이 L(초)과 물결 주기 T. 배경이 움짤이면 배경 길이를 따르고 물결 주기를 거기에 맞춘다.
export function loopInfo(S, bg) {
  const bgAnim = bg && bg.frames.length > 1;
  const base = 2 / Math.max(0.1, +S.anim.speed);
  const L = bgAnim ? bg.total / 1000 : base;
  const T = bgAnim ? L / Math.max(1, Math.round(L / base)) : base;
  return { L, T };
}

// t: 초. 캔버스 좌표계는 결과 크기(lay.W × lay.H) 기준 (저장할 때는 바깥에서 줄인다)
export function drawScene(g, S, bg, lay, t) {
  const { W, H } = lay;
  g.clearRect(0, 0, W, H);
  const bmp = frameAtTime(bg, t * 1000);
  if (lay.ox || lay.oy) {
    if (S.pad.fill === 'blur') g.drawImage(blurredOf(bmp, W, H), 0, 0);
    else {
      g.fillStyle = S.pad.fill === 'white' ? '#ffffff' : S.pad.fill === 'black' ? '#000000' : S.pad.color;
      g.fillRect(0, 0, W, H);
    }
  }
  g.drawImage(bmp, lay.ox, lay.oy);

  const u = getUnit(S);
  const A = S.anim, anim = A.on;
  const { T } = loopInfo(S, bg);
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
    const spd = anim ? 1 : 0; // 한 바퀴에 한 칸씩 흐른다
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
