// 256색 줄이기: 15비트 칸으로 모은 뒤 median cut (색 범위 가운데에서 나눈다 → 배경 한 색이 대부분이어도 글자 색이 살아남는다)
export function buildPalette(frames, max) {
  const cnt = new Uint32Array(32768), sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
  for (const px of frames) {
    for (let p = 0; p < px.length; p += 4) {
      const r = px[p], g = px[p + 1], b = px[p + 2], key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      cnt[key]++; sr[key] += r; sg[key] += g; sb[key] += b;
    }
  }
  const keys = [];
  for (let i = 0; i < 32768; i++) if (cnt[i]) keys.push(i);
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
  const boxes = [{ keys, ...stat(keys) }];
  while (boxes.length < max) {
    let bi = -1, bs = 0;
    boxes.forEach((b, i) => { if (b.range > 0 && b.score > bs) { bs = b.score; bi = i; } });
    if (bi < 0) break;
    const b = boxes[bi];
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

// 15비트 색 → 가장 가까운 팔레트 번호(1부터. 0번은 '투명/안 바뀜' 자리)
export function paletteLut(pal) {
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

// RGBA → 팔레트 번호. transparentBelow128이면 반투명 픽셀은 0(투명)
export function toIndices(px, lut, transparentBelow128) {
  const idx = new Uint8Array(px.length / 4);
  for (let p = 0, q = 0; q < idx.length; p += 4, q++) {
    idx[q] = transparentBelow128 && px[p + 3] < 128 ? 0 : lut[((px[p] >> 3) << 10) | ((px[p + 1] >> 3) << 5) | (px[p + 2] >> 3)];
  }
  return idx;
}

// 앞 프레임과 달라진 곳을 감싸는 사각형
export function diffRect8(a, b, W, H) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const r = y * W;
    for (let x = 0; x < W; x++) if (a[r + x] !== b[r + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  }
  if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
export function diffRect32(a, b, W, H) {
  const a32 = new Uint32Array(a.buffer, a.byteOffset, W * H), b32 = new Uint32Array(b.buffer, b.byteOffset, W * H);
  return diffRect8(a32, b32, W, H);
}

// 지연 시간을 누적으로 나눠 한 바퀴 길이를 정확히 맞춘다 (unit: 1초를 몇으로 나누나 — GIF 100, APNG 1000)
export function splitDelays(L, n, unit, min = 1) {
  const out = []; let acc = 0;
  for (let i = 1; i <= n; i++) { const e = Math.round((L * unit * i) / n); out.push(Math.max(min, e - acc)); acc = e; }
  return out;
}
