// 발췌 꾸미기 탭: 움직이는 배경(영상·GIF·이미지) 위에 발췌 이미지를 글자만 남겨 얹는다.
// 결과 크기·비율은 발췌 이미지를 따른다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePersisted, useLatest } from '../lib/usePersisted.js';
import { canvasBlob, download, readClipboardImage } from '../lib/util.js';
import { loadFrames } from '../lib/decode.js';
import { EX_DEFAULT, buildOverlay, bgMoving, clipLength, isDarkImage, renderExcerpt } from '../lib/excerpt.js';
import { encodeGif } from '../lib/gif.js';
import { useResult, useToast } from '../components/feedback.jsx';
import { ColorAlphaRow, Note, RangeRow, Section, Seg, SegRow } from '../components/controls.jsx';

const BLOCKED = /youtu\.?be|youtube\.com|instagram\.com|tiktok\.com|twitter\.com|\/\/x\.com|vimeo\.com|chzzk|afreeca|soop/i;
const baseName = () => '발췌_' + new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');

export default function ExcerptTab({ active }) {
  const toast = useToast();
  const result = useResult();
  const [E, setE] = usePersisted('ex.settings', EX_DEFAULT);
  const upd = useCallback((k, v) => setE((e) => ({ ...e, [k]: v })), [setE]);
  const [img, setImg] = useState(null); // 발췌 이미지 (ImageBitmap)
  const [bg, setBg] = useState(null);   // { kind:'video', video, name } | { kind:'image', frames, total, name }
  const [playing, setPlaying] = useState(true);
  const [css, setCss] = useState({ w: 0, h: 0 });
  const [url, setUrl] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const busy = useRef(false);
  const clock0 = useRef(performance.now());
  const canvasRef = useRef(null), wrapRef = useRef(null);
  const imgFile = useRef(null), vidFile = useRef(null), bgImgFile = useRef(null);
  const video = useMemo(() => { const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; return v; }, []);

  // 바탕 빼기·그림자는 설정이 바뀔 때만 다시 만든다
  const overlay = useMemo(() => (img ? buildOverlay(E, img) : null),
    [img, E.mode, E.th, E.bold, E.textColor, E.textHex, E.shadow, E.shadowBlur]); // eslint-disable-line react-hooks/exhaustive-deps
  const Eref = useLatest(E), bgRef = useLatest(bg), ovRef = useLatest(overlay), activeRef = useLatest(active), playRef = useLatest(playing);

  /* ───── 넣기 ───── */
  const loadExcerpt = useCallback(async (blob) => {
    if (!blob || !blob.type.startsWith('image/')) { toast('이미지 파일이 아니에요'); return; }
    let bmp;
    try { bmp = await createImageBitmap(blob); } catch { toast('이미지를 열 수 없어요'); return; }
    const dark = isDarkImage(bmp);
    setE((e) => ({ ...e, mode: dark ? 'light' : 'dark' }));
    setImg((old) => { old?.close?.(); return bmp; });
    toast(dark ? '검은 바탕이라 밝은 글자만 살렸어요' : '흰 바탕이라 어두운 글자만 살렸어요');
  }, [setE, toast]);

  const loadVideo = useCallback(async (src, name) => {
    video.pause();
    video.src = src;
    try {
      await new Promise((res, rej) => { video.onloadeddata = res; video.onerror = () => rej(new Error('video')); });
    } catch { toast('이 영상을 열 수 없어요 (브라우저가 못 읽는 형식일 수 있어요. MP4를 써 주세요)'); return; }
    const dur = video.duration || 0;
    setE((e) => ({ ...e, start: 0, len: Math.max(0.5, Math.min(8, Math.floor(dur * 2) / 2 || 6)) }));
    setBg({ kind: 'video', video, name });
    video.currentTime = 0;
    if (playRef.current && activeRef.current) video.play().catch(() => {});
  }, [video, setE, toast, playRef, activeRef]);

  const loadBgImage = useCallback(async (blob, name) => {
    try {
      const src = await loadFrames(blob);
      video.pause(); video.removeAttribute('src'); video.load();
      setBg({ kind: 'image', ...src, name });
    } catch { toast('배경 이미지를 열 수 없어요'); }
  }, [video, toast]);

  const loadUrl = async () => {
    const u = url.trim();
    if (!u) return;
    if (BLOCKED.test(u)) { toast('유튜브·SNS 링크는 브라우저가 영상을 가져올 수 없어요. 영상을 내려받아 파일로 넣어 주세요'); return; }
    toast('불러오는 중…');
    try {
      const r = await fetch(u);
      if (!r.ok) throw new Error(r.status);
      const blob = await r.blob();
      const name = decodeURIComponent(u.split('/').pop().split('?')[0] || '링크');
      if (blob.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(name)) await loadVideo(URL.createObjectURL(blob), name);
      else if (blob.type.startsWith('image/')) await loadBgImage(blob, name);
      else toast('링크가 영상이나 이미지 파일이 아니에요');
    } catch { toast('이 링크는 사이트가 막아 둬서 가져올 수 없어요. 파일로 내려받아 넣어 주세요'); }
  };

  const pasteClipboard = async () => {
    try {
      const b = await readClipboardImage();
      if (b) loadExcerpt(b); else toast('클립보드에 이미지가 없어요');
    } catch { toast('클립보드를 읽지 못했어요. Ctrl+V로 붙여넣어 보세요'); }
  };
  useEffect(() => {
    if (!active) return;
    const onPaste = (e) => {
      const it = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (it) { e.preventDefault(); loadExcerpt(it.getAsFile()); }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [active, loadExcerpt]);

  /* ───── 재생 ───── */
  useEffect(() => {
    if (bg?.kind !== 'video') return;
    if (active && playing) video.play().catch(() => {}); else video.pause();
  }, [active, playing, bg, video]);
  useEffect(() => { if (bg?.kind === 'video') video.currentTime = E.start; }, [E.start]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ───── 캔버스 크기 ───── */
  useEffect(() => {
    if (!img) return;
    const c = canvasRef.current;
    c.width = img.width; c.height = img.height;
    const fit = () => {
      const wr = wrapRef.current; if (!wr) return;
      const PAD = parseFloat(getComputedStyle(wr).paddingLeft) * 2;
      const aw = Math.max(50, wr.clientWidth - PAD), ah = Math.max(50, wr.clientHeight - PAD);
      const s = Math.min(aw / img.width, ah / img.height, 1);
      setCss({ w: Math.round(img.width * s), h: Math.round(img.height * s) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [img, active]);

  /* ───── 그리기 루프 ───── */
  useEffect(() => {
    let raf;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      const E = Eref.current, bg = bgRef.current, ov = ovRef.current;
      if (!activeRef.current || busy.current || !ov) return;
      const L = clipLength(E, bg);
      if (bg?.kind === 'video' && !video.paused) {
        const end = E.start + L;
        if (video.currentTime >= end - 0.03 || video.ended || video.currentTime < E.start - 0.2) { video.currentTime = E.start; video.play().catch(() => {}); }
      }
      const c = canvasRef.current;
      const t = playRef.current ? ((now - clock0.current) / 1000) % L : 0;
      renderExcerpt(c.getContext('2d'), E, bg, ov, c.width, c.height, t);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [Eref, bgRef, ovRef, activeRef, playRef, video]);

  /* ───── 저장 ───── */
  const outSize = (even) => {
    const k = +E.scale / 100;
    let w = Math.max(2, Math.round(img.width * k)), h = Math.max(2, Math.round(img.height * k));
    if (even) { w -= w % 2; h -= h % 2; } // 영상은 짝수 크기여야 한다
    return { w, h };
  };
  const seek = (t) => new Promise((res) => {
    if (Math.abs(video.currentTime - t) < 0.001) return res();
    video.addEventListener('seeked', () => res(), { once: true });
    video.currentTime = t;
  });
  const afterExport = () => {
    busy.current = false; clock0.current = performance.now();
    if (bg?.kind === 'video') { video.currentTime = E.start; if (playing) video.play().catch(() => {}); }
  };

  const savePng = async () => {
    if (!img) return toast('먼저 발췌 이미지를 넣어 주세요');
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    renderExcerpt(c.getContext('2d'), E, bg, overlay, c.width, c.height, 0);
    download(await canvasBlob(c), baseName() + '.png');
    toast('지금 장면을 PNG로 저장했어요');
  };

  const saveVideo = async () => {
    if (!img) return toast('먼저 발췌 이미지를 넣어 주세요');
    if (busy.current) return;
    const mime = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
      .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    if (!mime) return toast('이 브라우저는 영상 저장을 못 해요. Chrome이나 Edge를 써 주세요');
    const { w, h } = outSize(true);
    const rc = document.createElement('canvas'); rc.width = w; rc.height = h;
    const rg = rc.getContext('2d');
    const L = clipLength(E, bg);
    const id = result.start('영상 녹화 중… (창을 가리지 마세요)');
    busy.current = true;
    const rec = new MediaRecorder(rc.captureStream(30), {
      mimeType: mime,
      videoBitsPerSecond: Math.round({ low: 4e6, mid: 8e6, high: 16e6 }[E.quality] * Math.max(0.3, (w * h) / (1200 * 1200))),
    });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => (rec.onstop = r));
    try {
      if (bg?.kind === 'video') { video.pause(); await seek(E.start); }
      renderExcerpt(rg, E, bg, overlay, w, h, 0);
      if (bg?.kind === 'video') await video.play();
      rec.start(200);
      const t0 = performance.now();
      await new Promise((res) => {
        const step = () => {
          if (result.cancelled(id)) return res();
          const el = (performance.now() - t0) / 1000;
          renderExcerpt(rg, E, bg, overlay, w, h, el % L);
          result.progress(id, Math.min(1, el / L));
          if (el >= L) return res();
          requestAnimationFrame(step);
        };
        step();
      });
    } finally {
      if (rec.state !== 'inactive') rec.stop();
      await stopped;
      afterExport();
    }
    if (result.cancelled(id)) return;
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    result.done(id, new Blob(chunks, { type: mime.split(';')[0] }), `${baseName()}.${ext}`, 'video', `${w} × ${h} · ${L.toFixed(1)}초 · ${ext.toUpperCase()}`);
    if (ext === 'webm') toast('이 브라우저는 MP4 녹화를 못 해서 WebM으로 저장했어요');
  };

  const saveGif = async () => {
    if (!img) return toast('먼저 발췌 이미지를 넣어 주세요');
    if (busy.current) return;
    const L = clipLength(E, bg);
    const n = bgMoving(bg) ? Math.max(2, Math.round(L * +E.fps)) : 1;
    const { w, h } = outSize(false);
    const oc = document.createElement('canvas'); oc.width = w; oc.height = h;
    const g = oc.getContext('2d', { willReadFrequently: true });
    const id = result.start('GIF 만드는 중…');
    busy.current = true; video.pause();
    try {
      const blob = await encodeGif({
        w, h, n, L, opaque: true,
        frameAt: async (i) => {
          const t = (L * i) / n;
          if (bg?.kind === 'video') await seek(E.start + t);
          renderExcerpt(g, E, bg, overlay, w, h, t);
          return g.getImageData(0, 0, w, h).data;
        },
        onProgress: (p) => result.progress(id, p),
        cancelled: () => result.cancelled(id),
      });
      if (!blob) return;
      result.done(id, blob, baseName() + '.gif', 'image', `${w} × ${h} · ${n}프레임 · ${L.toFixed(1)}초`);
      if (blob.size > 15 * 1048576) result.note(id, ' · X에 올리기엔 커요 (15MB까지). 저장 크기나 길이를 줄여 보세요');
    } finally { afterExport(); }
  };

  /* ───── 화면 ───── */
  const L = clipLength(E, bg);
  const dur = bg?.kind === 'video' ? video.duration || 0 : 0;
  const info = [
    img && `${img.width} × ${img.height}`,
    bg?.kind === 'video' && `영상 ${video.videoWidth}×${video.videoHeight} · ${dur.toFixed(1)}초`,
    bg?.kind === 'image' && (bg.frames.length > 1 ? `움짤 ${bg.frames.length}프레임` : '정지 이미지'),
  ].filter(Boolean).join(' · ');

  return (
    <div className="app" hidden={!active}>
      <main className="work">
        <header className="topbar">
          <button className="primary" onClick={() => imgFile.current.click()}>발췌 이미지 넣기</button>
          <button onClick={pasteClipboard}>클립보드에서</button>
          <span className="hint">Ctrl+V로 발췌 이미지 붙여넣기 · 영상 파일은 끌어다 놓으면 배경이 됩니다</span>
          <input type="file" ref={imgFile} accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; if (f) loadExcerpt(f); e.target.value = ''; }} />
          <input type="file" ref={vidFile} accept="video/*" hidden onChange={(e) => { const f = e.target.files[0]; if (f) loadVideo(URL.createObjectURL(f), f.name); e.target.value = ''; }} />
          <input type="file" ref={bgImgFile} accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; if (f) loadBgImage(f, f.name); e.target.value = ''; }} />
        </header>
        <div ref={wrapRef} className={'stageWrap' + (dragOver ? ' dragover' : '')}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
          onDrop={(e) => {
            e.preventDefault(); setDragOver(false);
            const f = e.dataTransfer.files[0];
            if (!f) return;
            // 영상·GIF는 배경, 그 밖의 이미지는 발췌 이미지
            if (f.type.startsWith('video/')) loadVideo(URL.createObjectURL(f), f.name);
            else if (f.type === 'image/gif') loadBgImage(f, f.name);
            else if (f.type.startsWith('image/')) loadExcerpt(f);
          }}>
          {!img && (
            <div className="drop">
              <div className="dropIcon">❝</div>
              <p><b>발췌 이미지를 먼저 넣어 주세요</b><br />결과는 발췌 이미지와 같은 크기·비율로 만들어집니다</p>
            </div>
          )}
          <div className="stage" hidden={!img}><canvas ref={canvasRef} id="exCanvas" style={{ width: css.w, height: css.h }} /></div>
        </div>
        <footer className="bottombar">
          <span className="info">{info}</span>
          <button className="small" onClick={() => { setPlaying((p) => !p); clock0.current = performance.now(); }}>{playing ? '❚❚ 멈춤' : '▶ 재생'}</button>
          <span className="grow" />
          <button onClick={savePng}>지금 장면 PNG</button>
          <button onClick={saveGif}>GIF 저장</button>
          <button className="primary" onClick={saveVideo}>영상 저장 (MP4)</button>
        </footer>
      </main>

      <aside className="panel">
        <Section title="배경" sub={bg ? bg.name : '없음'}>
          <div className="btnRow">
            <button onClick={() => vidFile.current.click()}>영상 파일</button>
            <button onClick={() => bgImgFile.current.click()}>이미지·GIF</button>
          </div>
          <div className="fontTools">
            <input type="url" placeholder="영상 링크 붙여넣기 (.mp4 주소)" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadUrl()} />
            <button onClick={loadUrl}>불러오기</button>
          </div>
          <Note>유튜브·인스타 같은 사이트 링크는 브라우저가 영상을 가져올 수 없어요. 영상 파일 주소(.mp4)나 내려받은 파일로 넣어 주세요.</Note>
          {bg?.kind === 'video' && (
            <>
              <RangeRow label="시작(초)" min={0} max={Math.max(0, Math.floor(dur * 10) / 10)} step={0.1} value={E.start} onChange={(v) => upd('start', Math.max(0, v))} />
              <RangeRow label="길이(초)" min={1} max={Math.max(1, Math.min(60, Math.floor(dur * 2) / 2))} step={0.5} value={E.len} onChange={(v) => upd('len', Math.max(0.5, v))} />
            </>
          )}
          <RangeRow label="확대" min={100} max={300} value={E.zoom} onChange={(v) => upd('zoom', v)} />
          <RangeRow label="가로 위치" min={-100} max={100} value={E.posX} onChange={(v) => upd('posX', v)} />
          <RangeRow label="세로 위치" min={-100} max={100} value={E.posY} onChange={(v) => upd('posY', v)} />
        </Section>

        <Section title="발췌 합성">
          <Seg small value={E.mode} onChange={(v) => upd('mode', v)} options={[['light', '밝은 글자 살리기'], ['dark', '어두운 글자 살리기'], ['normal', '그대로']]} />
          <Note>검은 바탕·흰 글자면 '밝은 글자', 흰 바탕·검은 글자면 '어두운 글자'. 바탕은 빠지고 글자 가장자리까지 깨끗하게 남습니다.</Note>
          {E.mode !== 'normal' && (
            <>
              <RangeRow label="바탕 빼기" min={0} max={60} value={E.th} onChange={(v) => upd('th', v)} />
              <RangeRow label="글자 진하게" min={0} max={80} value={E.bold} onChange={(v) => upd('bold', v)} />
              <div className="row"><span>글자 색</span>
                <Seg small value={E.textColor} onChange={(v) => upd('textColor', v)} options={[['orig', '원래대로'], ['white', '흰색'], ['custom', '고르기']]} />
                {E.textColor === 'custom' && <input type="color" value={E.textHex} onChange={(e) => upd('textHex', e.target.value)} />}
              </div>
            </>
          )}
          <RangeRow label="발췌 투명도" min={0} max={100} value={E.op} onChange={(v) => upd('op', v)} />
        </Section>

        <Section title="배경 효과" sub="글자 잘 보이게">
          <RangeRow label="어둡게" min={0} max={90} value={E.dim} onChange={(v) => upd('dim', v)} />
          <RangeRow label="흐리게" min={0} max={40} value={E.blur} onChange={(v) => upd('blur', v)} />
          <RangeRow label="채도" min={0} max={200} value={E.sat} onChange={(v) => upd('sat', v)} />
          <ColorAlphaRow label="색 덧입히기" color={E.tint} alpha={E.tintA} onColor={(v) => upd('tint', v)} onAlpha={(v) => upd('tintA', Math.min(80, v))} />
        </Section>

        <Section title="글자 돋보이게">
          <RangeRow label="그림자 진하기" min={0} max={100} value={E.shadow} onChange={(v) => upd('shadow', v)} />
          <RangeRow label="그림자 번짐" min={0} max={60} value={E.shadowBlur} onChange={(v) => upd('shadowBlur', v)} />
        </Section>

        <Section title="저장 설정">
          <SegRow label="영상 화질" value={E.quality} onChange={(v) => upd('quality', v)} options={[['low', '가볍게'], ['mid', '보통'], ['high', '선명하게']]} />
          <SegRow label="GIF 프레임" value={E.fps} onChange={(v) => upd('fps', v)} options={['10', '15', '20', '25'].map((v) => [v, v])} />
          <SegRow label="저장 크기" value={E.scale} onChange={(v) => upd('scale', v)} options={[['100', '100%'], ['75', '75%'], ['50', '50%']]} />
          <Note>{bgMoving(bg)
            ? `${L.toFixed(1)}초 · 영상은 실제 시간만큼 녹화돼요(창을 가리지 마세요) · X에는 MP4나 GIF로`
            : '배경이 멈춘 그림이면 영상은 길이(초)만큼 같은 장면으로 저장돼요'}</Note>
        </Section>
      </aside>
    </div>
  );
}
