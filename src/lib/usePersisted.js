import { useEffect, useRef, useState } from 'react';
import { clone, mergeDeep } from './util.js';

// 기본값 + 브라우저에 저장해 둔 값. 바뀌면 잠시 뒤 저장한다.
export function usePersisted(key, defaults, migrate) {
  const [state, setState] = useState(() => {
    const base = clone(defaults);
    try { mergeDeep(base, JSON.parse(localStorage.getItem(key) || '{}')); } catch { /* 망가진 값은 버린다 */ }
    return migrate ? migrate(base) : base;
  });
  const t = useRef(0);
  useEffect(() => {
    clearTimeout(t.current);
    t.current = setTimeout(() => localStorage.setItem(key, JSON.stringify(state)), 250);
  }, [key, state]);
  return [state, setState];
}

// 최신 값을 rAF 루프 같은 곳에서 읽기 위한 ref
export function useLatest(v) {
  const r = useRef(v);
  r.current = v;
  return r;
}
