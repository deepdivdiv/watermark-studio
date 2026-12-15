// 폰트 뷰어: 입력한 닉네임을 각 폰트로 보여 주고 고른다
import { useEffect, useMemo, useState } from 'react';
import { COMMON_FONTS, fontInstalled, queryLocalFamilies } from '../lib/fonts.js';
import { useToast } from '../components/feedback.jsx';

export default function FontPicker({ font, text, onPick }) {
  const toast = useToast();
  const [fonts, setFonts] = useState({}); // 이름 → 'common' | 'local' | 'file'
  const [q, setQ] = useState('');

  const add = (names, tag) => setFonts((f) => {
    const next = { ...f };
    for (const n of names) if (!next[n]) next[n] = tag;
    return next;
  });

  useEffect(() => {
    add(COMMON_FONTS.filter(fontInstalled), 'common');
    try {
      const saved = JSON.parse(localStorage.getItem('wm.localFonts') || '[]');
      if (saved.length) add(saved, 'local');
    } catch { /* 무시 */ }
    // 예전에 권한을 허락했으면 조용히 다시 불러온다
    navigator.permissions?.query({ name: 'local-fonts' })
      .then((p) => p.state === 'granted' && queryLocalFamilies().then((f) => add(f, 'local')))
      .catch(() => {});
  }, []);

  const names = useMemo(() => {
    const all = Object.keys(fonts);
    if (!fonts[font]) all.push(font);
    all.sort((a, b) => a.localeCompare(b, 'ko'));
    const s = q.trim().toLowerCase();
    return s ? all.filter((n) => n.toLowerCase().includes(s)) : all;
  }, [fonts, font, q]);

  const loadLocal = async () => {
    try {
      const fams = await queryLocalFamilies();
      localStorage.setItem('wm.localFonts', JSON.stringify(fams));
      add(fams, 'local');
      toast(`PC 폰트 ${fams.length}개를 불러왔어요`);
    } catch (e) {
      toast(e.message === 'unsupported' ? '이 브라우저는 PC 폰트 전체 목록을 못 읽어요. Chrome이나 Edge에서 열어 주세요' : '폰트 읽기 권한이 거절됐어요');
    }
  };

  const addFiles = async (files) => {
    const added = [];
    for (const f of files) {
      const name = f.name.replace(/\.[^.]+$/, '');
      try {
        const face = new FontFace(name, await f.arrayBuffer());
        await face.load(); document.fonts.add(face);
        added.push(name);
      } catch { toast(`${f.name}: 읽을 수 없는 폰트예요`); }
    }
    if (added.length) {
      add(added, 'file');
      onPick(added[0]);
      toast(`폰트 ${added.length}개를 추가했어요 (새로고침하면 다시 추가해야 해요)`);
    }
  };

  const pick = async (n) => {
    try { await document.fonts.load(`40px "${n}"`, text || 'a'); } catch { /* 무시 */ }
    onPick(n);
  };

  return (
    <>
      <div className="fontTools">
        <input type="search" placeholder="폰트 이름 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={loadLocal} title="이 PC에 설치된 폰트 전체를 불러옵니다 (Chrome·Edge)">내 PC 폰트 전체</button>
      </div>
      <div className="fontList">
        {!names.length && <div className="fontEmpty">찾는 폰트가 없어요</div>}
        {names.map((n) => (
          <div key={n} className={'fontItem' + (n === font ? ' on' : '')} onClick={() => pick(n)}>
            <div className="fn">{n}{fonts[n] === 'file' && <span className="tag">추가한 파일</span>}</div>
            <div className="fp" style={{ fontFamily: `"${n}", sans-serif` }}>{text || n}</div>
          </div>
        ))}
      </div>
      <div className="fontMeta">
        <span>{Object.keys(fonts).length}개 폰트</span>
        <label className="linkBtn">폰트 파일 추가
          <input type="file" accept=".ttf,.otf,.woff,.woff2" multiple hidden onChange={(e) => { addFiles([...e.target.files]); e.target.value = ''; }} />
        </label>
      </div>
    </>
  );
}
