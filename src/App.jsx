import { useEffect, useState } from 'react';
import { FeedbackProvider } from './components/feedback.jsx';
import WatermarkTab from './watermark/WatermarkTab.jsx';
import ExcerptTab from './excerpt/ExcerptTab.jsx';

const TABS = [['wm', '워터마크', '워터마크 찍기'], ['ex', '발췌 꾸미기', '발췌 꾸미기']];

export default function App() {
  const [tab, setTab] = useState(() => (localStorage.getItem('wm.tab') === 'ex' ? 'ex' : 'wm'));
  useEffect(() => {
    localStorage.setItem('wm.tab', tab);
    document.title = TABS.find((t) => t[0] === tab)[2];
  }, [tab]);

  return (
    <FeedbackProvider>
      <nav className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>
      {/* 탭을 바꿔도 각 탭의 이미지·설정이 남도록 둘 다 띄워 두고 숨긴다 */}
      <WatermarkTab active={tab === 'wm'} />
      <ExcerptTab active={tab === 'ex'} />
    </FeedbackProvider>
  );
}
