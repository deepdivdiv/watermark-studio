// 이미지 파일을 프레임으로 푼다. 움짤(GIF·움직이는 WebP·APNG)은 프레임마다, 정지 그림은 1장.
// 결과: { frames: [{ bmp, t0(ms), d(ms) }], total(ms) }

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
  } finally {
    dec.close();
  }
}

export async function loadFrames(blob) {
  let frames = null;
  try { frames = await decodeAnimated(blob); } catch { frames = null; }
  if (!frames) frames = [{ bmp: await createImageBitmap(blob), t0: 0, d: 0 }];
  return { frames, total: frames.reduce((s, f) => s + f.d, 0) };
}

export function frameAtTime(src, ms) {
  const f = src.frames;
  if (f.length === 1) return f[0].bmp;
  ms = ((ms % src.total) + src.total) % src.total;
  let lo = 0, hi = f.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (f[mid].t0 <= ms) lo = mid; else hi = mid - 1; }
  return f[lo].bmp;
}

// 모든 프레임이 불투명한지 (겹쳐 그리기 압축을 쓸 수 있는지)
export function framesOpaque(src) {
  if (src.opaque !== undefined) return src.opaque;
  const { width: w, height: h } = src.frames[0].bmp;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  src.opaque = src.frames.every((f) => {
    g.clearRect(0, 0, w, h); g.drawImage(f.bmp, 0, 0);
    const d = g.getImageData(0, 0, w, h).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return false;
    return true;
  });
  return src.opaque;
}
