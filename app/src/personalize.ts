// 리더십 다면진단 문항의 '(나는, 대상)' 표기를 평가 관계에 맞게 바꿉니다.
//   본인 평가  → 나는 / 내가 / 나와
//   상사·동료·구성원 평가 → 우리 조직의 리더인 홍길동 님은 / 님이 / 님과
// 저장되는 응답은 문항 ID 기준이라 결과 파일·연도 비교에는 영향이 없습니다.

const MARK = /우리 조직의\s*리더\s*\(나는,\s*대상\)|우리 조직의\s*\(나는,\s*대상\)\s*리더/g;

export function personalize(text: string, target: { name: string; relation: string } | null): string {
  if (!target || !text.includes('(나는, 대상)')) return text;
  const self = target.relation === '본인';

  if (self) {
    // eNPS 문항: "나는 앞으로도 현재 우리 조직의 리더(나는, 대상)와 … 이 리더를 강력히 추천할 수 있다."
    if (/\(나는,\s*대상\)\s*와/.test(text) && text.includes('추천')) {
      return '구성원들은 앞으로도 나와 계속 함께 일하고 싶어 하며, 다른 구성원에게도 나를 강력히 추천할 것이다.';
    }
    return text
      .replace(new RegExp(`(${MARK.source})\\s*는`, 'g'), '나는')
      .replace(new RegExp(`(${MARK.source})\\s*가`, 'g'), '내가')
      .replace(new RegExp(`(${MARK.source})\\s*와`, 'g'), '나와')
      .replace(MARK, '나');
  }

  const who = `우리 조직의 리더인 ${target.name} 님`;
  return text
    .replace(new RegExp(`(${MARK.source})\\s*는`, 'g'), `${who}은`)
    .replace(new RegExp(`(${MARK.source})\\s*가`, 'g'), `${who}이`)
    .replace(new RegExp(`(${MARK.source})\\s*와`, 'g'), `${who}과`)
    .replace(MARK, who);
}

/** 분석 화면용: '(나는, 대상)' 표기를 빼고 '우리 조직의 리더는'처럼 읽히게 */
export const plainLeaderText = (text: string) => text.replace(/\s*\(나는,\s*대상\)\s*/g, (m, off: number, all: string) => (/\s/.test(all[off + m.length] || '') || /[는가와]/.test(all[off + m.length] || '') ? '' : ' '));
