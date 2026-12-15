// 설정 패널에서 쓰는 작은 입력들

export function Section({ title, sub, children, className, hidden }) {
  if (hidden) return null;
  return (
    <section className={className}>
      {title && <h3>{title} {sub && <small>{sub}</small>}</h3>}
      {children}
    </section>
  );
}

// 슬라이더 + 숫자 칸
export function RangeRow({ label, value, onChange, min, max, step = 1, unit, hidden }) {
  if (hidden) return null;
  const set = (v) => { if (v !== '' && !Number.isNaN(+v)) onChange(+v); };
  return (
    <label className="row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(e.target.value)} />
      <input type="number" className="num" step={step} value={value} onChange={(e) => set(e.target.value)} />
      {unit && <span className="unit">{unit}</span>}
    </label>
  );
}

// 여러 단추 중 하나 고르기. options: [[값, 글자, 풀이?], …]
export function Seg({ value, options, onChange, small }) {
  return (
    <div className={'seg' + (small ? ' small' : '')}>
      {options.map(([v, label, title]) => (
        <button key={v} type="button" title={title} className={String(v) === String(value) ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}
export function SegRow({ label, hidden, ...rest }) {
  if (hidden) return null;
  return (
    <div className="row">
      <span>{label}</span>
      <Seg small {...rest} />
    </div>
  );
}

export function Check({ label, checked, onChange, hidden, className = 'check', title }) {
  if (hidden) return null;
  return (
    <label className={className} title={title}>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

// 색 + 투명도
export function ColorAlphaRow({ label, color, alpha, onColor, onAlpha }) {
  return (
    <div className="row">
      <span>{label}</span>
      <input type="color" value={color} onChange={(e) => onColor(e.target.value)} />
      <input type="range" min={0} max={100} value={alpha} onChange={(e) => onAlpha(+e.target.value)} title="투명도" />
      <input type="number" className="num" value={alpha} onChange={(e) => e.target.value !== '' && onAlpha(+e.target.value)} />
    </div>
  );
}

export function Note({ children, hidden }) {
  if (hidden) return null;
  return <p className="note">{children}</p>;
}
