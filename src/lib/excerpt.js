// 발췌 꾸미기 그리기 (화면과 상관없는 계산만)
import { rgba } from './util.js';
import { frameAtTime } from './decode.js';

export const EX_DEFAULT = {
  mode: 'light', th: 4, bold: 0, textColor: 'orig', textHex: '#ffffff', op: 100,
  dim: 30, blur: 0, sat: 100, tint: '#000000', tintA: 0,
  shadow: 45, shadowBlur: 14,
  zoom: 100, posX: 0, posY: 0, start: 0, len: 6,
  quality: 'high', fps: '15', scale: '100',
};

// 발췌 이미지 바탕이 어두운지 (검은 바탕·흰 글자인지)
export function isDarkImage(bmp) {
  const s = document.createElement('canvas'); s.width = 64; s.height = 64;
  const g = s.getContext('2d'); g.drawImage(bmp, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  return sum / (d.length / 4) < 128;
}

// 바탕 빼기: 검은 바탕에 흰 글자면 밝기 = 글자가 덮은 정도. 색은 그만큼 되살린다(가장자리까지 정확).
export function buildOverlay(E, img) {
  const W = img.width, H = img.height;
  const kc = document.createElement('canvas'); kc.width = W; kc.height = H;
  const kg = kc.getContext('2d', { willReadFrequently: true });
  kg.drawImage(img, 0, 0);
  if (E.mode !== 'normal') {
    const id = kg.getImageData(0, 0, W, H), d = id.data;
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
      d[i] = cr; d[i + 1] = cg; d[i + 2] = cb; d[i + 3] = a * d[i + 3];
    }
    kg.putImageData(id, 0, 0);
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
  return oc;
}

// bg: { kind:'video', video } | { kind:'image', frames, total } | null
function drawBg(g, E, bg, W, H, t) {
  let src = null, sw = 0, sh = 0;
  if (bg?.kind === 'video' && bg.video.videoWidth) { src = bg.video; sw = src.videoWidth; sh = src.videoHeight; }
  else if (bg?.kind === 'image') { src = frameAtTime(bg, t * 1000); sw = src.width; sh = src.height; }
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

export function renderExcerpt(g, E, bg, overlay, W, H, t) {
  drawBg(g, E, bg, W, H, t);
  if (E.dim > 0) { g.fillStyle = `rgba(0,0,0,${E.dim / 100})`; g.fillRect(0, 0, W, H); }
  if (E.tintA > 0) { g.fillStyle = rgba(E.tint, E.tintA); g.fillRect(0, 0, W, H); }
  if (overlay) {
    g.save(); g.globalAlpha = E.op / 100; g.imageSmoothingQuality = 'high';
    g.drawImage(overlay, 0, 0, W, H);
    g.restore();
  }
}

// 결과 한 바퀴 길이(초)
export function clipLength(E, bg) {
  if (bg?.kind === 'video') return Math.max(0.5, Math.min(+E.len, (bg.video.duration || E.len) - E.start));
  if (bg?.kind === 'image' && bg.frames.length > 1) return bg.total / 1000;
  return Math.max(0.5, +E.len);
}
export const bgMoving = (bg) => !!bg && (bg.kind === 'video' || bg.frames.length > 1);
