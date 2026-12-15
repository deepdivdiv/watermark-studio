export const clone = (o) => JSON.parse(JSON.stringify(o));

// 저장해 둔 설정을 기본값 위에 덮는다 (기본값에 없는 키는 버린다)
export function mergeDeep(base, saved) {
  for (const k in saved || {}) {
    if (!(k in base)) continue;
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) mergeDeep(base[k], saved[k]);
    else base[k] = saved[k];
  }
  return base;
}

// 'a.b.c' 경로의 값만 바꾼 새 객체
export function setIn(obj, path, value) {
  const keys = path.split('.');
  const out = Array.isArray(obj) ? [...obj] : { ...obj };
  let cur = out;
  for (let i = 0; i < keys.length - 1; i++) {
    cur[keys[i]] = Array.isArray(cur[keys[i]]) ? [...cur[keys[i]]] : { ...cur[keys[i]] };
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
  return out;
}

export const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a / 100})`;
};

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const nextTick = () => new Promise((r) => setTimeout(r, 0));

export function canvasBlob(c, type = 'image/png') {
  return new Promise((res) => c.toBlob(res, type));
}

// 클립보드에서 첫 이미지 꺼내기
export async function readClipboardImage() {
  for (const it of await navigator.clipboard.read()) {
    const t = it.types.find((x) => x.startsWith('image/'));
    if (t) return it.getType(t);
  }
  return null;
}
