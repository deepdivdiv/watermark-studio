// 테두리 여러 겹: 겹마다 색·두께·투명도
const PALETTE = ['#000000', '#ffffff', '#5b8cff', '#ff5c8a', '#ffd166'];

export default function StrokeList({ strokes, onChange }) {
  const upd = (i, patch) => onChange(strokes.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  return (
    <>
      <div className="subhead">
        <span>테두리 <small>(안쪽부터 1겹, 2겹…)</small></span>
        <button className="small" onClick={() => onChange([...strokes, { w: 3, c: PALETTE[strokes.length % PALETTE.length], a: 100 }])}>＋ 테두리 추가</button>
      </div>
      <div>
        {!strokes.length && <div className="emptyStroke">테두리 없음</div>}
        {strokes.map((k, i) => (
          <div className="strokeRow" key={i} style={{ marginBottom: 6 }}>
            <span className="lbl">{i + 1}겹</span>
            <input type="color" value={k.c} title="색" onChange={(e) => upd(i, { c: e.target.value })} />
            <input type="number" className="num" min="0" max="80" step="0.5" value={k.w} title="두께(px)"
              onChange={(e) => upd(i, { w: Math.max(0, +e.target.value || 0) })} />
            <input type="range" min="0" max="100" value={k.a} title={`투명도 ${k.a}%`} onChange={(e) => upd(i, { a: +e.target.value })} />
            <button className="del" title="이 테두리 빼기" onClick={() => onChange(strokes.filter((_, j) => j !== i))}>✕</button>
          </div>
        ))}
      </div>
    </>
  );
}
