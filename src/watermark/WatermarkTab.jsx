// 워터마크 탭: 이미지 위에 닉네임·손글씨를 한 개 또는 가득 찍고, 정지 그림이나 움짤로 저장
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePersisted, useLatest } from '../lib/usePersisted.js';
import { canvasBlob, clone, download, readClipboardImage, setIn } from '../lib/util.js';
import { loadFrames, framesOpaque } from '../lib/decode.js';
import { WM_DEFAULT, drawScene, getUnit, isAnimated, layoutFor, loadSignImage, loopInfo, resetUnitCache, signImage } from '../lib/watermark.js';
import { encodeGif } from '../lib/gif.js';
import { encodeApng } from '../lib/apng.js';
import { useResult, useToast } from '../components/feedback.jsx';
import { Check, ColorAlphaRow, Note, RangeRow, Section, Seg, SegRow } from '../components/controls.jsx';
import FontPicker from './FontPicker.jsx';
import StrokeList from './StrokeList.jsx';
import DrawPad, { DrawThumb } from './DrawPad.jsx';

const SIGN_KEY = 'wm.signImg'; // 불러온 손글씨 PNG { id, url } (설정과 따로 둔다)

const migrate = (s) => {
  if (!['0.5', '1', '2'].includes(String(s.anim.speed))) s.anim.speed = '1';
  s.anim.speed = String(s.anim.speed);
  return s;
};

export default function WatermarkTab({ active }) {
  const toast = useToast();
  const result = useResult();
  const [S, setS] = usePersisted('wm.settings', WM_DEFAULT, migrate);
  const upd = useCallback((path, v) => setS((s) => setIn(s, path, v)), [setS]);
  const [bg, setBg] = useState(null); // { frames, total, name }
  const [view, setView] = useState(() => localStorage.getItem('wm.view') || 'fit');
  const [css, setCss] = useState({ w: 0, h: 0 });
  const [padOpen, setPadOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const canvasRef = useRef(null), wrapRef = useRef(null), fileRef = useRef(null), signRef = useRef(null);
  const [signImg, setSignImg] = useState(null); // 불러온 손글씨 PNG (잘라 낸 canvas)

  // 저장해 둔 손글씨 PNG를 다시 읽는다
  useEffect(() => {
    if (!S.draw.img) { setSignImg(null); return; }
    const have = signImage(S.draw.img);
    if (have) { setSignImg(have); return; }
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SIGN_KEY) || 'null'); } catch { /* 없음 */ }
    if (!saved || saved.id !== S.draw.img) return;
    loadSignImage(saved.id, saved.url).then((c) => { if (c) { setSignImg(c); resetUnitCache(); setS((x) => ({ ...x })); } }).catch(() => {});
  }, [S.draw.img]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadSign = async (file) => {
    if (!file || !file.type.startsWith('image/')) { toast('이미지 파일을 골라 주세요'); return; }
    const id = 'sig' + Date.now().toString(36);
    let c;
    try { c = await loadSignImage(id, file); } catch { toast('이미지를 읽지 못했어요'); return; }
    if (!c) { toast('보이는 부분이 없는 투명한 이미지예요'); return; }
    try { localStorage.setItem(SIGN_KEY, JSON.stringify({ id, url: c.toDataURL('image/png') })); }
    catch { toast('이미지가 커서 브라우저에 남기지 못했어요. 새로 열면 다시 불러와 주세요'); }
    setSignImg(c);
    setS((x) => ({ ...x, kind: 'draw', draw: { ...x.draw, src: 'image', img: id } }));
    toast(c.opaque ? '바탕이 투명하지 않은 이미지예요. 배경 투명 PNG면 더 깔끔해요' : '손글씨 이미지를 넣었어요');
  };


  const lay = useMemo(() => (bg ? layoutFor(S, bg) : null), [bg, S.pad.ratio]); // eslint-disable-line react-hooks/exhaustive-deps
  const animated = isAnimated(S, bg);
  const Sref = useLatest(S), bgRef = useLatest(bg), layRef = useLatest(lay), activeRef = useLatest(active);

  /* ───── 이미지 불러오기 ───── */
  const loadBlob = useCallback(async (blob, name) => {
    if (!blob || !blob.type.startsWith('image/')) { toast('이미지 파일이 아니에요'); return; }
    try {
      const src = await loadFrames(blob);
      src.name = (name || 'capture').replace(/\.[^.]+$/, '');
      setBg((old) => { old?.frames.forEach((f) => f.bmp.close?.()); return src; });
      if (src.frames.length > 1) toast(`움짤을 불러왔어요 (${src.frames.length}프레임)`);
    } catch { toast('이미지를 열 수 없어요'); }
  }, [toast]);

  const pasteClipboard = async () => {
    try {
      const b = await readClipboardImage();
      if (b) loadBlob(b, 'capture'); else toast('클립보드에 이미지가 없어요');
    } catch { toast('클립보드를 읽지 못했어요. Ctrl+V로 붙여넣어 보세요'); }
  };
  useEffect(() => {
    if (!active) return;
    const onPaste = (e) => {
      const items = [...(e.clipboardData?.items || [])];
      const img = items.find((i) => i.type.startsWith('image/'));
      if (e.target.matches?.('input, textarea') && !img) return;
      if (img) { e.preventDefault(); loadBlob(img.getAsFile(), 'capture'); }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [active, loadBlob]);

  /* ───── 캔버스 크기와 보기 맞춤 ───── */
  useEffect(() => {
    if (!lay) return;
    const c = canvasRef.current;
    if (c.width !== lay.W || c.height !== lay.H) { c.width = lay.W; c.height = lay.H; }
  }, [lay]);
  useEffect(() => {
    localStorage.setItem('wm.view', view);
    const fit = () => {
      if (!lay || !wrapRef.current) return;
      const wr = wrapRef.current, cs = getComputedStyle(wr), PAD = parseFloat(cs.paddingLeft) * 2;
      const aw = Math.max(50, wr.clientWidth - PAD), ah = Math.max(50, wr.clientHeight - PAD);
      const s = view === 'height' ? ah / lay.H : view === 'width' ? aw / lay.W : view === '100' ? 1 : Math.min(aw / lay.W, ah / lay.H, 1);
      setCss({ w: Math.round(lay.W * s), h: Math.round(lay.H * s) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [lay, view, active]);
  const scale = lay && css.w ? css.w / lay.W : 1;

  /* ───── 그리기 루프 ───── */
  useEffect(() => {
    let raf, last = null;
    const t0 = performance.now();
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      const S = Sref.current, bg = bgRef.current, lay = layRef.current;
      if (!activeRef.current || !bg || !lay) return;
      const c = canvasRef.current;
      if (c.width !== lay.W) return;
      const anim = isAnimated(S, bg);
      if (!anim && last && last[0] === S && last[1] === bg && last[2] === lay) return; // 바뀐 게 없으면 쉬기
      last = [S, bg, lay];
      const { L } = loopInfo(S, bg);
      drawScene(c.getContext('2d'), S, bg, lay, anim ? ((now - t0) / 1000) % L : 0);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [Sref, bgRef, layRef, activeRef]);

  /* ───── 한 개만: 끌기·크기·회전 ───── */
  const unit = bg && S.mode === 'single' ? getUnit(S) : null;
  const drag = useRef(null);
  const toImage = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };
  const insideUnit = (p) => {
    if (!unit) return false;
    const dx = p.x - S.single.x * lay.W, dy = p.y - S.single.y * lay.H;
    const a = (-S.single.rot * Math.PI) / 180;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= unit.w / 2 + 4 && Math.abs(ly) <= unit.h / 2 + 4;
  };
  const onDrag = (e) => {
    const d = drag.current; if (!d) return;
    const p = toImage(e);
    setS((s) => {
      const one = { ...s.single };
      if (d.kind === 'move') {
        one.x = d.x + (p.x - d.p.x) / lay.W;
        one.y = d.y + (p.y - d.p.y) / lay.H;
      } else if (d.kind === 'size') {
        one.size = Math.round(Math.min(2000, Math.max(4, (d.size * Math.hypot(p.x - d.c.x, p.y - d.c.y)) / d.dist)));
      } else {
        let deg = (Math.atan2(p.y - d.c.y, p.x - d.c.x) * 180) / Math.PI + 90;
        if (deg > 180) deg -= 360;
        one.rot = Math.round(e.shiftKey ? Math.round(deg / 15) * 15 : deg);
      }
      return { ...s, single: one };
    });
  };
  // 박스 안쪽은 캔버스가 직접 받는다 → 글자 위에서 우클릭해도 브라우저 '이미지 저장/복사' 메뉴가 뜬다
  const canvasDown = (e) => {
    if (e.button !== 0) return;
    const p = toImage(e);
    if (!insideUnit(p)) return;
    drag.current = { kind: 'move', p, x: S.single.x, y: S.single.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const canvasMove = (e) => {
    if (!drag.current) { e.currentTarget.style.cursor = insideUnit(toImage(e)) ? 'move' : ''; return; }
    onDrag(e);
  };
  const handleDown = (kind) => (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const c = { x: S.single.x * lay.W, y: S.single.y * lay.H }, p = toImage(e);
    drag.current = { kind, c, dist: Math.hypot(p.x - c.x, p.y - c.y) || 1, size: +S.single.size };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const endDrag = () => { drag.current = null; };
  const place = ([fx, fy]) => {
    if (!unit) return;
    const margin = Math.min(lay.W, lay.H) * 0.03;
    const hw = unit.w / 2 + margin, hh = unit.h / 2 + margin;
    setS((s) => ({ ...s, single: { ...s.single, x: (hw + fx * (lay.W - hw * 2)) / lay.W, y: (hh + fy * (lay.H - hh * 2)) / lay.H } }));
  };

  /* ───── 저장 · 복사 ───── */
  const stillBlob = () => {
    const c = document.createElement('canvas'); c.width = lay.W; c.height = lay.H;
    drawScene(c.getContext('2d'), S, bg, lay, 0);
    return canvasBlob(c);
  };
  const save = async () => {
    if (!bg) return toast('먼저 이미지를 불러와 주세요');
    if (!animated) { download(await stillBlob(), `${bg.name}_watermark.png`); toast('이미지를 저장했어요'); return; }
    const gif = S.anim.format === 'gif';
    const id = result.start(`움짤 ${gif ? 'GIF' : 'APNG'} 만드는 중…`);
    const Sx = clone(S), { L } = loopInfo(Sx, bg);
    const n = Math.max(2, Math.round(L * +Sx.anim.fps));
    const k = +Sx.anim.scale / 100;
    const w = Math.max(1, Math.floor(lay.W * k)), h = Math.max(1, Math.floor(lay.H * k));
    const oc = document.createElement('canvas'); oc.width = w; oc.height = h;
    const g = oc.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    const frameAt = async (i) => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
      g.setTransform(k, 0, 0, k, 0, 0);
      drawScene(g, Sx, bg, lay, (L * i) / n);
      return g.getImageData(0, 0, w, h).data;
    };
    const opts = { w, h, n, L, frameAt, opaque: framesOpaque(bg), colors: Sx.anim.colors, onProgress: (p) => result.progress(id, p), cancelled: () => result.cancelled(id) };
    const blob = gif ? await encodeGif(opts) : await encodeApng(opts);
    if (!blob) return;
    result.done(id, blob, `${bg.name}_watermark.${gif ? 'gif' : 'png'}`, 'image', `${w} × ${h} · ${n}프레임 · ${L.toFixed(1)}초`);
    if (gif && blob.size > 15 * 1048576) result.note(id, ' · X에 올리기엔 커요 (15MB까지). 저장 크기를 줄여 보세요');
    toast(`움짤 ${gif ? 'GIF' : 'APNG'}를 저장했어요`);
  };
  const copy = async () => {
    if (!bg) return toast('먼저 이미지를 불러와 주세요');
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': stillBlob() })]);
      toast(animated ? '클립보드에 복사했어요 (클립보드는 멈춘 그림만 돼요)' : '클립보드에 복사했어요');
    } catch { toast('복사하지 못했어요. 이미지 위에서 우클릭 → 이미지 복사를 써 보세요'); }
  };
  const reset = () => {
    if (!confirm('글자 효과, 박스, 표기 방식, 움직임 설정을 처음으로 되돌릴까요?')) return;
    setS((s) => ({ ...clone(WM_DEFAULT), text: s.text, font: s.font, kind: s.kind, draw: s.draw }));
  };

  /* ───── 화면 ───── */
  const short = lay ? Math.min(lay.W, lay.H) : 1000;
  const { L } = loopInfo(S, bg);
  const ext = S.anim.format === 'gif' ? 'GIF' : 'APNG';
  const tile = S.mode === 'tile';
  const animInfo = bg && animated
    ? `${L.toFixed(1)}초 · ${Math.max(2, Math.round(L * +S.anim.fps))}프레임 · ${Math.floor(lay.W * S.anim.scale / 100)} × ${Math.floor(lay.H * S.anim.scale / 100)}` +
      (bg.frames.length > 1 ? ' · 길이는 배경 움짤을 따릅니다' : '') +
      (S.anim.format === 'gif' ? ' · GIF는 256색, X는 15MB까지 올라가요' : ' · APNG는 X에서 멈춘 그림이 돼요') +
      (S.anim.format === 'png' && S.anim.colors === 'full' ? ' · 원본 색 APNG는 GIF보다 3~4배 커요' : '')
    : '';

  return (
    <div className="app" hidden={!active}>
      <main className="work">
        <header className="topbar">
          <button onClick={() => fileRef.current.click()}>이미지 열기</button>
          <button onClick={pasteClipboard}>클립보드에서 불러오기</button>
          <span className="hint">Ctrl+V 붙여넣기 · 파일 끌어다 놓기 · GIF 움짤도 넣을 수 있어요</span>
          <input type="file" ref={fileRef} accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; if (f) loadBlob(f, f.name); e.target.value = ''; }} />
          <div className="viewBar">
            <Seg small value={view} onChange={setView} options={[['fit', '전체 보기', '화면 안에 다 보이게'], ['height', '높이 맞춤', '높이를 꽉 채우기'], ['width', '너비 맞춤', '좌우를 꽉 채우기 (넘치면 스크롤)'], ['100', '100%', '원본 크기']]} />
            <span className="hint" id="zoomPct">{bg ? Math.round(scale * 100) + '%' : ''}</span>
          </div>
        </header>

        <div ref={wrapRef} className={'stageWrap' + (dragOver ? ' dragover' : '')}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
          onDrop={(e) => {
            e.preventDefault(); setDragOver(false);
            const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
            if (f) loadBlob(f, f.name); else toast('이미지 파일을 놓아 주세요');
          }}>
          {!bg && (
            <div className="drop">
              <div className="dropIcon">＋</div>
              <p><b>캡처 이미지를 붙여넣거나(Ctrl+V)</b><br />파일을 여기로 끌어다 놓으세요</p>
              <div className="dropBtns">
                <button onClick={() => fileRef.current.click()}>이미지 열기</button>
                <button onClick={pasteClipboard}>클립보드에서 불러오기</button>
              </div>
            </div>
          )}
          <div className={'stage' + (unit ? ' single' : '')} hidden={!bg}>
            <canvas ref={canvasRef} id="canvas" style={{ width: css.w, height: css.h }}
              onPointerDown={canvasDown} onPointerMove={canvasMove} onPointerUp={endDrag} />
            {unit && (
              <div className="hbox" style={{
                width: unit.w * scale, height: unit.h * scale,
                transform: `translate(${S.single.x * lay.W * scale}px, ${S.single.y * lay.H * scale}px) translate(-50%, -50%) rotate(${S.single.rot}deg)`,
              }}>
                {['nw', 'ne', 'sw', 'se'].map((h) => (
                  <i key={h} className="h" data-h={h} onPointerDown={handleDown('size')} onPointerMove={onDrag} onPointerUp={endDrag} />
                ))}
                <i className="rotLine" />
                <i className="h rot" data-h="rot" onPointerDown={handleDown('rot')} onPointerMove={onDrag} onPointerUp={endDrag} />
              </div>
            )}
          </div>
        </div>

        <footer className="bottombar">
          <span className="info">
            {bg && `${lay.iw} × ${lay.ih}` + (lay.W !== lay.iw || lay.H !== lay.ih ? ` → 여백 넣어 ${lay.W} × ${lay.H}` : '') +
              (bg.frames.length > 1 ? ` · 움짤 ${bg.frames.length}프레임 ${(bg.total / 1000).toFixed(1)}초` : '')}
          </span>
          <span className="hint" style={{ marginLeft: 'auto' }}>
            {animated ? '움짤은 아래 저장 단추로 · 우클릭은 지금 장면만 저장돼요' : '결과 이미지에서 우클릭해도 저장·복사할 수 있어요'}
          </span>
          <Check className="check xfit" label="X용 1:1 여백" title="X에서 좌우 검은 띠가 안 생기게 정사각형으로 여백을 넣습니다"
            checked={S.pad.ratio === '1:1'} onChange={(v) => upd('pad.ratio', v ? '1:1' : 'none')} />
          <button onClick={copy}>클립보드 복사</button>
          <button className="primary" onClick={save}>{animated ? `움짤 저장 (${ext})` : '이미지 저장'}</button>
        </footer>
      </main>

      <aside className="panel">
        <Section title="닉네임">
          <Seg value={S.kind} onChange={(v) => upd('kind', v)}
            options={[['text', '글자'], ['draw', '✍ 손글씨']]} />
          {S.kind === 'text'
            ? <input type="text" id="text" placeholder="워터마크로 넣을 글자" autoComplete="off" value={S.text} onChange={(e) => upd('text', e.target.value)} />
            : (
              <div id="drawBox">
                <Seg small value={S.draw.src} onChange={(v) => {
                  if (v === 'image' && !S.draw.img) { signRef.current.click(); return; }
                  upd('draw.src', v);
                }} options={[['pen', '✍ 직접 그리기'], ['image', '🖼 이미지(PNG)']]} />
                <DrawThumb draw={S.draw} img={S.draw.src === 'image' ? signImg : null}
                  onClick={() => (S.draw.src === 'image' ? signRef.current.click() : setPadOpen(true))} />
                {S.draw.src === 'image' ? (
                  <>
                    <button className="primary" onClick={() => signRef.current.click()}>{S.draw.img ? '다른 이미지 불러오기' : 'PNG 불러오기'}</button>
                    <div className="subhead"><b>변형</b>
                      <button className="linkBtn" onClick={() => setS((x) => ({ ...x, draw: { ...x.draw, scale: 100, rot: 0 } }))}>처음대로</button>
                    </div>
                    <RangeRow label="크기" min={10} max={500} unit="%" value={S.draw.scale} onChange={(v) => upd('draw.scale', Math.max(1, v))} />
                    <RangeRow label="회전" min={-180} max={180} unit="°" value={S.draw.rot} onChange={(v) => upd('draw.rot', Math.max(-180, Math.min(180, v)))} />
                    <div className="quick">
                      {[-90, -45, 0, 45, 90].map((d) => <button key={d} className="small" onClick={() => upd('draw.rot', d)}>{d > 0 ? '↻ ' : d < 0 ? '↺ ' : ''}{d}°</button>)}
                    </div>
                    <Check label="글자 색으로 칠하기 (끄면 그림 색 그대로)" checked={S.draw.tint} onChange={(v) => upd('draw.tint', v)} />
                    <Note>배경이 투명한 PNG를 넣어 주세요. 투명한 가장자리는 알아서 잘라 냅니다. 테두리·박스·투명도는 글자와 똑같이 먹어요.</Note>
                  </>
                ) : (
                  <button className="primary" onClick={() => setPadOpen(true)}>{S.draw.lines.length ? '손글씨 고치기' : '손글씨 그리기'}</button>
                )}
                <input type="file" ref={signRef} accept="image/png,image/webp,image/gif,image/*" hidden
                  onChange={(e) => { const f = e.target.files[0]; if (f) loadSign(f); e.target.value = ''; }} />
              </div>
            )}
        </Section>

        <Section title="표기 방식">
          <Seg value={S.mode} onChange={(v) => upd('mode', v)} options={[['single', '한 개만'], ['tile', '화면 가득 채우기']]} />
          {!tile ? (
            <>
              <Note>이미지 위 박스를 끌어 옮기고, 모서리로 크기, 위 동그라미로 회전합니다. Shift를 누르면 15°씩.</Note>
              <RangeRow label={S.kind === 'draw' ? '크기' : '글자 크기'} min={6} max={Math.max(200, Math.round(short * 0.6))} value={S.single.size} onChange={(v) => upd('single.size', v)} />
              <RangeRow label="회전" min={-180} max={180} value={S.single.rot} onChange={(v) => upd('single.rot', v)} />
              <div className="row"><span>위치</span>
                <div className="pos9">
                  {[[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]].map((p) => (
                    <button key={p.join()} onClick={() => place(p)} />
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <RangeRow label={S.kind === 'draw' ? '크기' : '글자 크기'} min={6} max={Math.max(120, Math.round(short * 0.3))} value={S.tile.size} onChange={(v) => upd('tile.size', v)} />
              <RangeRow label="회전 방향" min={-90} max={90} value={S.tile.rot} onChange={(v) => upd('tile.rot', v)} />
              <div className="quick">
                {[[-45, '↗ -45°'], [-30, '-30°'], [0, '→ 0°'], [30, '30°'], [45, '↘ 45°']].map(([v, l]) => (
                  <button key={v} onClick={() => upd('tile.rot', v)}>{l}</button>
                ))}
              </div>
              <RangeRow label="가로 간격" min={0} max={Math.max(300, Math.round(short * 0.5))} value={S.tile.gapX} onChange={(v) => upd('tile.gapX', v)} />
              <RangeRow label="세로 간격" min={0} max={Math.max(300, Math.round(short * 0.5))} value={S.tile.gapY} onChange={(v) => upd('tile.gapY', v)} />
              <Check label="줄마다 반 칸씩 엇갈리기" checked={S.tile.stagger} onChange={(v) => upd('tile.stagger', v)} />
            </>
          )}
        </Section>

        <Section title="폰트" sub={S.font} hidden={S.kind === 'draw'}>
          <FontPicker font={S.font} text={S.text} onPick={(f) => { resetUnitCache(); upd('font', f); }} />
          <label className="row"><span>굵기</span>
            <select value={S.weight} onChange={(e) => upd('weight', e.target.value)}>
              <option value="100">100 아주 가늘게</option><option value="300">300 가늘게</option>
              <option value="400">400 보통</option><option value="500">500</option>
              <option value="700">700 굵게</option><option value="900">900 아주 굵게</option>
            </select>
          </label>
          <RangeRow label="자간" min={-20} max={60} value={S.spacing} onChange={(v) => upd('spacing', v)} />
          <Check label="기울임" checked={S.italic} onChange={(v) => upd('italic', v)} />
        </Section>

        <Section title="글자 효과">
          <RangeRow label="전체 투명도" min={0} max={100} value={S.opacity} onChange={(v) => upd('opacity', v)} />
          <ColorAlphaRow label="글자 색" color={S.fill} alpha={S.fillA} onColor={(v) => upd('fill', v)} onAlpha={(v) => upd('fillA', v)} />
          <StrokeList strokes={S.strokes} onChange={(v) => upd('strokes', v)} />
          <SegRow label="테두리 모서리" value={S.join} onChange={(v) => upd('join', v)} options={[['round', '둥글게'], ['miter', '각지게']]} />
        </Section>

        <Section title="박스">
          <Seg value={S.box.type} onChange={(v) => upd('box.type', v)} options={[['none', '없음'], ['rect', '일반'], ['round', '둥글게']]} />
          {S.box.type !== 'none' && (
            <>
              <RangeRow label="모서리 둥글기" min={0} max={200} value={S.box.radius} onChange={(v) => upd('box.radius', v)} hidden={S.box.type !== 'round'} />
              <RangeRow label="안쪽 여백" min={0} max={120} value={S.box.pad} onChange={(v) => upd('box.pad', v)} />
              <ColorAlphaRow label="배경" color={S.box.bg} alpha={S.box.bgA} onColor={(v) => upd('box.bg', v)} onAlpha={(v) => upd('box.bgA', v)} />
              <label className="row"><span>테두리 두께</span>
                <input type="number" className="num wide" min="0" max="100" step="0.5" value={S.box.bw} onChange={(e) => upd('box.bw', Math.max(0, +e.target.value || 0))} />
                <span className="unit">px</span>
              </label>
              <ColorAlphaRow label="테두리 색" color={S.box.bc} alpha={S.box.ba} onColor={(v) => upd('box.bc', v)} onAlpha={(v) => upd('box.ba', v)} />
            </>
          )}
        </Section>

        <Section title="여백" sub="X 검은 띠 없애기">
          <SegRow label="비율" value={S.pad.ratio} onChange={(v) => upd('pad.ratio', v)} options={[['none', '원본'], ['1:1', '1:1'], ['4:5', '4:5'], ['16:9', '16:9']]} />
          {S.pad.ratio !== 'none' && (
            <>
              <SegRow label="여백 채우기" value={S.pad.fill} onChange={(v) => upd('pad.fill', v)}
                options={[['white', '흰색'], ['black', '검정'], ['blur', '흐리게', '이미지를 흐리게 깔기'], ['color', '색']]} />
              {S.pad.fill === 'color' && <div className="row"><span>여백 색</span><input type="color" value={S.pad.color} onChange={(e) => upd('pad.color', e.target.value)} /></div>}
            </>
          )}
          <Note>X는 비율이 안 맞는 GIF의 남는 곳을 검게 채웁니다. 비율을 맞춰 여백을 넣으면 검은 띠 대신 고른 여백이 보여요. 세로 캡처는 1:1을 먼저 써 보세요.</Note>
        </Section>

        <Section title="움직임" sub="움짤">
          <Check label="글자가 물결치며 흐르게" checked={S.anim.on} onChange={(v) => upd('anim.on', v)} />
          {S.anim.on && (
            <>
              <SegRow label="흐름 방향" hidden={!tile} value={S.anim.dir} onChange={(v) => upd('anim.dir', v)}
                options={[['alt', '⇄ 줄마다 반대', '첫째 줄과 그 아래 줄이 서로 반대로 흐릅니다'], ['same', '→ 같은 방향']]} />
              <SegRow label="속도" value={S.anim.speed} onChange={(v) => upd('anim.speed', v)} options={[['0.5', '느림'], ['1', '보통'], ['2', '빠르게']]} />
              <RangeRow label="물결 높이" min={0} max={200} value={S.anim.amp} onChange={(v) => upd('anim.amp', v)} />
              <RangeRow label="물결 길이" min={1} max={12} value={S.anim.wl} onChange={(v) => upd('anim.wl', Math.max(1, v))} hidden={!tile} />
              <Check label="줄마다 위아래 엇갈리기" checked={S.anim.phase} onChange={(v) => upd('anim.phase', v)} hidden={!tile} />
              <Note hidden={!tile}>물결 길이: 닉네임 몇 개마다 물결이 한 번 오르내리는지</Note>
            </>
          )}
          {animated && (
            <>
              <div className="subhead"><span>움짤 저장 설정</span></div>
              <SegRow label="초당 프레임" value={S.anim.fps} onChange={(v) => upd('anim.fps', v)} options={['10', '15', '20', '25', '30'].map((v) => [v, v])} />
              <SegRow label="저장 크기" value={S.anim.scale} onChange={(v) => upd('anim.scale', v)} options={[['100', '100%'], ['75', '75%'], ['50', '50%']]} />
              <SegRow label="저장 형식" value={S.anim.format} onChange={(v) => upd('anim.format', v)}
                options={[['gif', 'GIF (X·트위터용)'], ['png', 'APNG', '움직이는 PNG. X에서는 멈춘 그림이 됩니다']]} />
              <SegRow label="색" hidden={S.anim.format === 'gif'} value={S.anim.colors} onChange={(v) => upd('anim.colors', v)}
                options={[['full', '원본 그대로'], ['256', '256색 (용량 작게)']]} />
              <Note>{animInfo}</Note>
            </>
          )}
        </Section>

        <Section className="foot"><button className="linkBtn" onClick={reset}>설정 처음으로</button></Section>
      </aside>

      {padOpen && (
        <DrawPad initial={S.draw}
          onCancel={() => setPadOpen(false)}
          onDone={(d) => { setPadOpen(false); setS((s) => ({ ...s, draw: { ...s.draw, ...d, src: d.lines.length ? 'pen' : s.draw.src }, kind: d.lines.length ? 'draw' : s.kind })); }} />
      )}
    </div>
  );
}
