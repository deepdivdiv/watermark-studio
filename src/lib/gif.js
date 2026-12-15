// 움짤 GIF 만들기 (X·트위터는 GIF만 움직인다)
import { buildPalette, paletteLut, toIndices, diffRect8, splitDelays } from './quantize.js';
import { nextTick } from './util.js';

// GIF LZW 압축. 사전은 (앞 코드 × 256 + 색 번호) 칸에 넣고, 쓴 칸만 기억했다가 지운다.
const TAB = new Int16Array(4096 * 256).fill(-1);
function lzw(indices) {
  const MIN = 8, CLEAR = 256, EOI = 257;
  const out = [];
  let size = MIN + 1, next = EOI + 1, cur = 0, bits = 0;
  const used = [];
  const emit = (code) => {
    cur |= code << bits; bits += size;
    while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; }
  };
  const reset = () => { for (const k of used) TAB[k] = -1; used.length = 0; size = MIN + 1; next = EOI + 1; };
  emit(CLEAR);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i], key = prefix * 256 + c, v = TAB[key];
    if (v >= 0) { prefix = v; continue; }
    emit(prefix);
    if (next < 4096) {
      TAB[key] = next++; used.push(key);
      if (next > 1 << size && size < 12) size++;
    } else { emit(CLEAR); reset(); }
    prefix = c;
  }
  emit(prefix); emit(EOI);
  if (bits > 0) out.push(cur & 255);
  reset();
  return out;
}
function blocks(bytes) {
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
const u16 = (v) => [v & 255, (v >> 8) & 255];

/**
 * frameAt(i) → RGBA(w×h). n=1이면 정지 GIF.
 * opaque: 배경이 불투명하면 바뀐 픽셀만 그리고(0번 = 안 바뀜), 아니면 매 프레임 통째로.
 */
export async function encodeGif({ w, h, n, L, frameAt, opaque, onProgress, cancelled }) {
  const delays = splitDelays(L, n, 100, 2);
  const sampleIdx = [...new Set([0, Math.floor(n / 3), Math.floor((2 * n) / 3)])];
  const samples = [];
  for (const i of sampleIdx) samples.push(await frameAt(i));
  const pal = buildPalette(samples, 255);
  const lut = paletteLut(pal);
  const ct = new Uint8Array(256 * 3);
  pal.forEach((c, i) => ct.set(c, (i + 1) * 3));

  const enc = new TextEncoder();
  const parts = [enc.encode('GIF89a'), new Uint8Array([...u16(w), ...u16(h), 0xf7, 0, 0]), ct];
  if (n > 1) parts.push(new Uint8Array([0x21, 0xff, 0x0b, ...enc.encode('NETSCAPE2.0'), 3, 1, 0, 0, 0])); // 무한 반복
  let prev = null;
  for (let i = 0; i < n; i++) {
    if (cancelled?.()) return null;
    const idx = toIndices(await frameAt(i), lut, !opaque);
    const delta = opaque && prev;
    const rc = delta ? diffRect8(prev, idx, w, h) : { x: 0, y: 0, w, h };
    const sub = new Uint8Array(rc.w * rc.h);
    for (let y = 0; y < rc.h; y++) {
      const s = (rc.y + y) * w + rc.x;
      for (let x = 0; x < rc.w; x++) sub[y * rc.w + x] = delta && prev[s + x] === idx[s + x] ? 0 : idx[s + x];
    }
    prev = idx;
    const disposal = opaque ? 1 : 2;
    const transparent = delta || !opaque ? 1 : 0;
    parts.push(new Uint8Array([0x21, 0xf9, 4, (disposal << 2) | transparent, ...u16(n > 1 ? delays[i] : 0), 0, 0]));
    parts.push(new Uint8Array([0x2c, ...u16(rc.x), ...u16(rc.y), ...u16(rc.w), ...u16(rc.h), 0]));
    parts.push(blocks(lzw(sub)));
    onProgress?.((i + 1) / n);
    await nextTick();
  }
  parts.push(new Uint8Array([0x3b]));
  return new Blob(parts, { type: 'image/gif' });
}
