// 알림(토스트)과 결과 창(움짤·영상 만드는 진행과 완성본)
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { download } from '../lib/util.js';

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
const ResultCtx = createContext(null);
export const useResult = () => useContext(ResultCtx);

export function FeedbackProvider({ children }) {
  const [msg, setMsg] = useState('');
  const [shown, setShown] = useState(false);
  const timer = useRef(0);
  const toast = useCallback((m) => {
    setMsg(m); setShown(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(false), 2400);
  }, []);

  // 결과 창
  const [res, setRes] = useState(null); // { title, progress, info, url, kind, name, blob }
  const job = useRef(0);
  const api = useRef(null);
  if (!api.current) {
    api.current = {
      // 새 작업 시작 → 작업 번호. 창을 닫으면 cancelled(번호)가 참이 된다.
      start(title) {
        job.current++;
        setRes({ title, progress: 0, info: '' });
        return job.current;
      },
      cancelled: (id) => id !== job.current,
      progress(id, p, info) {
        if (id !== job.current) return;
        setRes((r) => r && { ...r, progress: p, info: info ?? `${Math.round(p * 100)}%` });
      },
      done(id, blob, name, kind, info) {
        if (id !== job.current) return;
        const url = URL.createObjectURL(blob);
        setRes({ title: '완성', progress: 1, info: `${info} · ${(blob.size / 1048576).toFixed(1)}MB`, url, kind, name, blob });
        download(blob, name);
      },
      note(id, extra) {
        if (id !== job.current) return;
        setRes((r) => r && { ...r, info: r.info + extra });
      },
      close() { job.current++; setRes(null); },
    };
  }
  useEffect(() => () => res?.url && URL.revokeObjectURL(res.url), [res?.url]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && res) api.current.close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [res]);

  const ext = res?.name?.split('.').pop().toUpperCase();
  return (
    <ToastCtx.Provider value={toast}>
      <ResultCtx.Provider value={api.current}>
        {children}
        {res && (
          <div className="modal" onClick={(e) => e.target === e.currentTarget && api.current.close()}>
            <div className="modalBox">
              <div className="modalHead"><b>{res.title}</b><button className="small" onClick={() => api.current.close()}>닫기</button></div>
              <div className="progress"><i style={{ width: res.progress * 100 + '%' }} /></div>
              <div className="mView">
                {res.url && res.kind === 'video' && <video src={res.url} controls loop muted autoPlay playsInline />}
                {res.url && res.kind !== 'video' && <img src={res.url} alt="결과" />}
              </div>
              <div className="modalFoot">
                <span className="hint">{res.info}</span>
                <span className="hint grow" style={{ textAlign: 'right' }}>{res.url && res.kind !== 'video' ? "이미지에서 우클릭 → '이미지를 다른 이름으로 저장'도 됩니다" : ''}</span>
                <button className="primary" disabled={!res.blob} onClick={() => download(res.blob, res.name)}>{ext ? `${ext} 저장` : '저장'}</button>
              </div>
            </div>
          </div>
        )}
        <div className={'toast' + (shown ? ' show' : '')}>{msg}</div>
      </ResultCtx.Provider>
    </ToastCtx.Provider>
  );
}
