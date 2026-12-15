// 움직이는 PNG(APNG) 만들기. 압축은 브라우저의 CompressionStream('deflate' = zlib)으로.
import { buildPalette, paletteLut, toIndices, diffRect8, diffRect32, splitDelays } from './quantize.js';
import { nextTick } from './util.js';

const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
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
// px(RGBA, 가로 W)에서 사각형을 꺼낸다. prev를 주면 앞 프레임과 같은 픽셀은 투명(0)으로 비운다 → 겹쳐 그리기용
function crop(px, W, rc, prev) {
  const out = new Uint8Array(rc.w * rc.h * 4);
  let o = 0;
  for (let y = 0; y < rc.h; y++) {
    let i = ((rc.y + y) * W + rc.x) * 4;
    for (let x = 0; x < rc.w; x++, i += 4) {
      if (prev && px[i] === prev[i] && px[i + 1] === prev[i + 1] && px[i + 2] === prev[i + 2] && px[i + 3] === prev[i + 3]) { o += 4; continue; }
      out[o++] = px[i]; out[o++] = px[i + 1]; out[o++] = px[i + 2]; out[o++] = px[i + 3];
    }
  }
  return out;
}
function crop8(idx, W, rc, prev) {
  const out = new Uint8Array((rc.w + 1) * rc.h);
  for (let y = 0; y < rc.h; y++) {
    const s = (rc.y + y) * W + rc.x, o = y * (rc.w + 1) + 1;
    for (let x = 0; x < rc.w; x++) out[o + x] = prev && prev[s + x] === idx[s + x] ? 0 : idx[s + x];
  }
  return out;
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

/**
 * colors: 'full' | '256'. 256색은 배경이 불투명할 때만.
 * opaque면 바뀐 픽셀만 남기고 앞 프레임 위에 겹쳐 그린다(용량이 크게 준다).
 */
export async function encodeApng({ w, h, n, L, frameAt, opaque, colors, onProgress, cancelled }) {
  const delays = splitDelays(L, n, 1000, 1);
  const quant = colors === '256' && opaque;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  const ihdr = new Uint8Array(13); new DataView(ihdr.buffer).setUint32(0, w); new DataView(ihdr.buffer).setUint32(4, h);
  ihdr.set([8, quant ? 3 : 6, 0, 0, 0], 8);
  parts.push(chunk('IHDR', ihdr));
  let lut = null;
  if (quant) {
    const samples = [];
    for (const i of [...new Set([0, Math.floor(n / 3), Math.floor((2 * n) / 3)])]) samples.push(await frameAt(i));
    const pal = buildPalette(samples, 255);
    lut = paletteLut(pal);
    const plte = new Uint8Array(256 * 3);
    pal.forEach((c, i) => plte.set(c, (i + 1) * 3));
    parts.push(chunk('PLTE', plte), chunk('tRNS', new Uint8Array([0])));
  }
  parts.push(chunk('acTL', u32be(n, 0)));
  let seq = 0, prev = null;
  for (let i = 0; i < n; i++) {
    if (cancelled?.()) return null;
    const px = await frameAt(i);
    const useOver = opaque && !!prev;
    let rc, raw;
    if (quant) {
      const idx = toIndices(px, lut, false);
      rc = prev ? diffRect8(prev, idx, w, h) : { x: 0, y: 0, w, h };
      raw = crop8(idx, w, rc, useOver ? prev : null);
      prev = idx;
    } else {
      rc = prev ? diffRect32(prev, px, w, h) : { x: 0, y: 0, w, h };
      raw = filterRows(crop(px, w, rc, useOver ? prev : null), rc.w, rc.h, 4);
      prev = px;
    }
    const data = await zlib(raw);
    const fc = new Uint8Array(26), dv = new DataView(fc.buffer);
    dv.setUint32(0, seq++); dv.setUint32(4, rc.w); dv.setUint32(8, rc.h); dv.setUint32(12, rc.x); dv.setUint32(16, rc.y);
    dv.setUint16(20, delays[i]); dv.setUint16(22, 1000); fc[24] = 0; fc[25] = useOver ? 1 : 0;
    parts.push(chunk('fcTL', fc));
    if (i === 0) parts.push(chunk('IDAT', data));
    else { const fd = new Uint8Array(4 + data.length); new DataView(fd.buffer).setUint32(0, seq++); fd.set(data, 4); parts.push(chunk('fdAT', fd)); }
    onProgress?.((i + 1) / n);
    await nextTick();
  }
  parts.push(chunk('IEND', new Uint8Array(0)));
  return new Blob(parts, { type: 'image/png' });
}
