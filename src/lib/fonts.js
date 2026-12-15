export const COMMON_FONTS = [
  'Malgun Gothic', 'Gulim', 'Dotum', 'Batang', 'Gungsuh', 'NanumGothic', 'NanumGothicCoding', 'NanumMyeongjo',
  'NanumBarunGothic', 'NanumSquare', 'NanumSquareRound', 'Nanum Pen Script', 'Nanum Brush Script', 'Pretendard',
  'Pretendard Variable', 'Noto Sans KR', 'Noto Serif KR', 'Spoqa Han Sans Neo', 'IBM Plex Sans KR', 'Gmarket Sans',
  'GmarketSansMedium', 'Black Han Sans', 'Do Hyeon', 'Jua', 'Gowun Dodum', 'Gowun Batang', 'SUIT', 'Wanted Sans',
  'D2Coding', 'S-Core Dream', 'Cafe24 Ssurround', 'Arial', 'Arial Black', 'Helvetica', 'Verdana', 'Tahoma',
  'Trebuchet MS', 'Segoe UI', 'Segoe UI Black', 'Segoe Print', 'Segoe Script', 'Georgia', 'Times New Roman',
  'Palatino Linotype', 'Book Antiqua', 'Garamond', 'Courier New', 'Consolas', 'Cascadia Code', 'Lucida Console',
  'Impact', 'Comic Sans MS', 'Calibri', 'Cambria', 'Candara', 'Constantia', 'Corbel', 'Franklin Gothic Medium',
  'Gabriola', 'Ink Free', 'Bahnschrift', 'Sitka Text', 'Yu Gothic', 'Meiryo', 'MS Gothic', 'Microsoft YaHei',
  'SimSun', 'Roboto', 'Open Sans', 'Montserrat', 'Lato', 'Poppins', 'Inter', 'Apple SD Gothic Neo', 'AppleMyungjo',
];

// 기본 글꼴과 폭이 다르면 깔려 있는 것으로 본다
export function fontInstalled(name) {
  const m = document.createElement('canvas').getContext('2d');
  const probe = 'mmmWWWlli가나다힣1234';
  for (const base of ['monospace', 'serif', 'sans-serif']) {
    m.font = `40px ${base}`; const a = m.measureText(probe).width;
    m.font = `40px "${name}", ${base}`; const b = m.measureText(probe).width;
    if (a !== b) return true;
  }
  return false;
}

// PC에 깔린 폰트 전체 (Chrome·Edge, 권한 필요)
export async function queryLocalFamilies() {
  if (!('queryLocalFonts' in window)) throw new Error('unsupported');
  const fonts = await window.queryLocalFonts();
  return [...new Set(fonts.map((f) => f.family))];
}
