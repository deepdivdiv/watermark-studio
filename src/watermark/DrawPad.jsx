// 손글씨 그리기 창과 패널의 작은 미리보기
import { useEffect, useRef, useState } from 'react';
import { drawBounds, paintLines } from '../lib/watermark.js';

const PW = 1200, PH = 480;

export function DrawThumb({ draw, img, onClick }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current, x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    if (draw.src === 'image') {
      if (!img) {
        x.fillStyle = '#9aa0ab'; x.font = '22px "Malgun Gothic", sans-serif'; x.textAlign = 'center';
        x.fillText('눌러서 배경 투명 PNG 불러오기', c.width / 2, c.height / 2 + 8);
        return;
      }
      // 투명한 곳이 보이게 바둑판 무늬 위에
      for (let yy = 0; yy < c.height; yy += 12) for (let xx = 0; xx < c.width; xx += 12) {
        x.fillStyle = ((xx + yy) / 12) % 2 ? '#e4e6ea' : '#ffffff'; x.fillRect(xx, yy, 12, 12);
      }
      const s = Math.min((c.width - 40) / img.width, (c.height - 30) / img.height);
      x.drawImage(img, (c.width - img.width * s) / 2, (c.height - img.height * s) / 2, img.width * s, img.height * s);
      return;
    }
    const { lines, pen } = draw;
    if (!lines.length) {
      x.fillStyle = '#9aa0ab'; x.font = '22px "Malgun Gothic", sans-serif'; x.textAlign = 'center';
      x.fillText('아직 그린 손글씨가 없어요', c.width / 2, c.height / 2 + 8);
      return;
    }
    const b = drawBounds(lines, pen);
    const s = Math.min((c.width - 40) / b.w, (c.height - 30) / b.h);
    const mx = b.x0 + b.w / 2, my = b.y0 + b.h / 2;
    paintLines(x, lines, pen * s, (px, py) => [c.width / 2 + (px - mx) * s, c.height / 2 + (py - my) * s], '#1c1d22');
  }, [draw, img]);
  return <canvas id="drawThumb" ref={ref} width={616} height={180} title="눌러서 고치기" onClick={onClick} />;
}

export default function DrawPad({ initial, onDone, onCancel }) {
  const ref = useRef(null);
  const [lines, setLines] = useState(() => initial.lines.map((l) => [...l]));
  const [pen, setPen] = useState(+initial.pen || 10);
  const cur = useRef(null);
  const [, force] = useState(0);

  const paint = () => {
    const c = ref.current; if (!c) return;
    const g = c.getContext('2d');
    g.clearRect(0, 0, PW, PH);
    g.strokeStyle = '#e4e6ea'; g.lineWidth = 2; g.setLineDash([10, 10]);
    g.beginPath(); g.moveTo(40, PH * 0.7); g.lineTo(PW - 40, PH * 0.7); g.stroke();
    g.setLineDash([]);
    const all = cur.current ? [...lines, cur.current] : lines;
    if (all.length) paintLines(g, all, pen, (x, y) => [x, y], '#1c1d22');
    else {
      g.fillStyle = '#b5b9c2'; g.font = '28px "Malgun Gothic", sans-serif'; g.textAlign = 'center';
      g.fillText('여기에 그려 주세요', PW / 2, PH / 2); g.textAlign = 'start';
    }
  };
  useEffect(paint);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); setLines((l) => l.slice(0, -1)); }
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const pt = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * PW * 10) / 10, Math.round(((e.clientY - r.top) / r.height) * PH * 10) / 10];
  };
  const down = (e) => {
    if (e.button !== 0) return;
    ref.current.setPointerCapture(e.pointerId);
    cur.current = [...pt(e)];
    force((n) => n + 1);
  };
  const move = (e) => {
    if (!cur.current) return;
    for (const ev of e.nativeEvent.getCoalescedEvents?.() || [e]) {
      const [x, y] = pt(ev), l = cur.current, n = l.length;
      if (Math.hypot(x - l[n - 2], y - l[n - 1]) >= 1.5) l.push(x, y);
    }
    paint();
  };
  const up = () => {
    if (!cur.current) return;
    const l = cur.current; cur.current = null;
    setLines((ls) => [...ls, l]);
  };

  return (
    <div className="modal">
      <div className="modalBox drawBoxM">
        <div className="modalHead"><b>손글씨 그리기</b><span className="hint">마우스나 펜으로 사인하듯 그려 주세요 · Ctrl+Z 되돌리기</span></div>
        <div className="padWrap">
          <canvas id="pad" ref={ref} width={PW} height={PH} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        </div>
        <div className="modalFoot">
          <label className="row penRow">
            <span>펜 굵기</span>
            <input type="range" min="2" max="40" value={pen} onChange={(e) => setPen(+e.target.value)} />
            <input type="number" className="num" min="1" max="80" value={pen} onChange={(e) => e.target.value !== '' && setPen(Math.max(1, +e.target.value))} />
          </label>
          <button onClick={() => setLines((l) => l.slice(0, -1))}>되돌리기</button>
          <button onClick={() => setLines([])}>모두 지우기</button>
          <span className="grow" />
          <button onClick={onCancel}>취소</button>
          <button className="primary" onClick={() => onDone({ pen, lines })}>완료</button>
        </div>
      </div>
    </div>
  );
}
