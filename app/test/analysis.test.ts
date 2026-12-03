// 분석 모듈 검사 — 통계 기준값(scipy) + 가상 시나리오
import { corr, ols, pearson, percentile, pValue, spearman, twoPredictor, verdict } from '../src/stats';
import { ANALYSIS_RULES, compareYears, hqLabel, isManager, isStraight, isTrivialText, teamLabel, unmatchedOrgs, leaderLayout, ledLevelOf, runAnalysis } from '../src/analysis';
import { convertLegacyRows, dedupeResults, excelDate, koDateTime } from '../src/legacy';
import { PRESETS, withMeta } from '../src/seed';
import type { SurveyResult, SurveySession } from '../src/types';

let pass = 0, fail = 0;
const ok = (cond: unknown, name: string, extra?: unknown) => {
  if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra ?? ''); }
};
const near = (a: number | null | undefined, b: number, d = 6) => a !== null && a !== undefined && Math.abs(a - b) < 0.5 * 10 ** -d;

console.log('통계 기준값(scipy 1.18, 소수 6자리)');
const x = [3.2, 4.1, 3.8, 4.6, 2.9, 4.4, 3.5, 4.9, 3.9, 4.2];
const y = [18.0, 27.5, 22.1, 35.0, 10.4, 30.2, 20.0, 41.3, 24.8, 26.0];
const z = [4.0, 4.3, 3.6, 4.8, 3.9, 4.1, 3.7, 5.0, 4.4, 4.0];
ok(near(pearson(x, y), 0.978656), 'pearson', pearson(x, y));
const p = pValue(pearson(x, y), 10)!;
ok(Math.abs(p - 8.848744e-07) / 8.848744e-07 < 1e-5, 'p값', p);
ok(near(spearman(x, y), 0.987879), 'spearman', spearman(x, y));
const tp = twoPredictor(y, x, z);
ok(near(tp.R2, 0.976271) && near(tp.unique1, 0.330673) && near(tp.unique2, 0.018503), '두 변수 R²·고유 설명력', tp);
const fit = ols(x, y);
ok(near(fit.a, -28.817718) && near(fit.b, 13.758916), '단순회귀 계수', fit);
const zr = [1.547, -0.052, -0.7577, 0.2921, -0.3789, -0.8439, 0.3669, 1.497, -0.0233, -1.6471];
ok(fit.z.every((v, i) => Math.abs(v - zr[i]) < 0.0005), '표준화 잔차', fit.z.map((v) => v.toFixed(4)));
ok(near(spearman([1, 2, 2, 3], [2, 1, 4, 3]), 0.316228), '동순위 spearman');
ok(pearson([1, 2], [3, 4]) === null && corr([1, 2], [1, 2]).p === null, 'n < 3이면 null');
ok(percentile(3, [1, 2, 3, 4]) === 62.5, '백분위(같은 값 절반)');
ok(verdict({ n: 10, r: 0.6, p: 0.01 }) === '강하게 확인' && verdict({ n: 10, r: 0.3, p: 0.01 }) === '확인' && verdict({ n: 30, r: 0.3, p: 0.2 }) === '기각' && verdict({ n: 10, r: 0.59, p: 0.07 }) === '판단 보류' && verdict({ n: 2, r: null, p: null }) === '표본 부족', '판정 문구');

console.log('규칙');
ok(isManager('팀장') && isManager('본부장') && isManager('대표이사') && isManager('팀장(위험관리책임자)') && isManager('지점장'), '직책자 판별');
ok(!isManager('팀원') && !isManager('직원') && !isManager('파트장') && !isManager('') && !isManager('Tech Node'), '구성원 판별');
ok(ledLevelOf('대표이사') === '회사' && ledLevelOf('본부장') === '본부' && ledLevelOf('부본부장') === '본부' && ledLevelOf('실장') === '본부' && ledLevelOf('팀장') === '팀' && ledLevelOf('지점장') === '팀', '담당 조직 단위 판별');

// ---------- 가상 시나리오 ----------
const mk = (id: string, p: typeof PRESETS.조직문화 | typeof PRESETS.리더십): SurveySession =>
  ({ id, title: id, description: '', type: p.type, surveyType: p.surveyType, startDate: '', endDate: '', createdAt: '', questions: [...p.questions], sectionHeaders: [] });
const CS = mk('C', PRESETS.조직문화), LS = mk('L', PRESETS.리더십);
const info = (co: string, hq: string, team: string, 직책: string) => ({ 그룹사명: co, '본부(실)': hq, 팀: team, 직책, 직위: '과장', 성별: '남', 한국나이: '35' });
const cAns = (v: number, tomo?: (number | '')[]) => {
  const a: Record<string, number | string> = {};
  CS.questions.forEach((q, i) => { if (i < 38) a[q.id] = v; });
  (tomo || [4, 4, 4, 3, 3, 3]).forEach((t, i) => { if (t !== '') a[`q${39 + i}`] = t; });
  return a;
};
const lAns = (v: number, rec = v) => {
  const a: Record<string, number | string> = {};
  LS.questions.forEach((q) => { a[q.id] = q.type === 'text' ? '없음' : q.id === 'q28' ? rec : v; });
  return a;
};
const cr = (empId: string, inf: Record<string, string>, v: number, tomo?: (number | '')[]): SurveyResult =>
  ({ timestamp: '', sessionId: 'C', empId, name: empId, employeeInfo: inf, answers: cAns(v, tomo) });
const lr = (empId: string, target: string, relation: string, v: number, rec?: number, inf?: Record<string, string>): SurveyResult =>
  ({ timestamp: '', sessionId: 'L', empId, name: empId, targetEmpId: target, targetEmpName: `리더${target}`, relation, employeeInfo: inf || {}, answers: lAns(v, rec) });

const A = '가나', T1 = info(A, '경영본부', '인사팀', '팀원'), T2 = info(A, '경영본부', '재무팀', '팀원');
const culture = [
  cr('M1', T1, 4), cr('M2', T1, 5), cr('M3', T1, 3), cr('TL1', info(A, '경영본부', '인사팀', '팀장'), 5),
  cr('M4', T2, 2, [3, 3, 3, 4, '', 4]), cr('M5', T2, 3), cr('TL2', info(A, '경영본부', '재무팀', '팀장'), 4),
  cr('HQ1', info(A, '경영본부', '경영본부', '본부장'), 6),
  cr('CEO', info('다라', '대표이사', '대표이사', '대표이사'), 6),
];
const leader = [
  lr('TL1', 'TL1', '본인', 6, 6, info(A, '경영본부', '인사팀', '팀장')),
  lr('M1', 'TL1', '구성원', 4, 5), lr('M2', 'TL1', '구성원', 5, 6), lr('M3', 'TL1', '구성원', 3, 2),
  lr('HQ1', 'TL1', '상사', 5), lr('TL2', 'TL1', '동료', 4),
  lr('TL2', 'TL2', '본인', 3, 3, info(A, '경영본부', '재무팀', '팀장')),
  lr('M4', 'TL2', '구성원', 6, 6), lr('M5', 'TL2', '구성원', 6, 6),
  lr('HQ1', 'HQ1', '본인', 5, 5, info(A, '경영본부', '경영본부', '본부장')),
  lr('TL1', 'HQ1', '구성원', 5), lr('TL2', 'HQ1', '구성원', 4),
  lr('X1', 'NOINFO', '구성원', 4),
];
const assignments = [{ sessionId: 'L', 사번: 'NOINFO', 이름: '배정', 그룹사명: '다라', '본부(실)': '대표이사', 팀: '대표이사', 직책: '대표이사', '진단 구분': '다면' as const }];
const r = runAnalysis({ culture: { session: CS, results: culture }, leader: { session: LS, results: leader }, assignments });

console.log('조직 집계');
const org = (level: string, key: string) => r.orgs.find((o) => o.level === level && o.key === key);
const t1 = org('팀', '가나|경영본부|인사팀')!;
ok(t1 && t1.n === 4 && near(t1.total, 4.25, 9), '팀 n·종합', t1);
ok(t1.mgrN === 1 && t1.memN === 3 && near(t1.gap, 1, 9), '직책자–구성원 Gap');
ok(org('팀', '가나|경영본부|경영본부')?.n === 1, '팀 이름 = 본부 이름도 하나의 팀으로 집계');
ok(org('팀', '가나|경영본부|재무팀')!.tomoN === 2, '총동기지수 6문항 중 빈 값 → 그 응답자 제외');
ok(near(r.orgs.find((o) => o.key === '가나')!.tomo, 4 * 10 + 4 * 5 + 4 * 1.66 - 3 * 1.66 - 3 * 5 - 3 * 10, 9), '총동기지수 산식');
ok(org('본부', '가나|경영본부')!.rank === 1 && org('팀', '가나|경영본부|인사팀')!.rankOf === 3, '회사 내 순위(같은 단위끼리)');
ok(r.group.culture!.n === 9 && r.group.culture!.mgrN === 4, '그룹 집계·직책자 수');

console.log('리더 집계');
const L = (id: string) => r.leaders.find((l) => l.empId === id)!;
ok(L('TL1').rel.본인.n === 1 && L('TL1').rel.구성원.n === 3 && L('TL1').rel.상사.n === 1 && L('TL1').rel.동료.n === 1, '관계 매핑(본인·상사·동료·구성원)');
ok(L('TL1').othersN === 5, '타인 응답 수(본인 제외)');
const memberLeader = (4 * 27 + 5) / 28 + (5 * 27 + 6) / 28 + (3 * 27 + 2) / 28;
ok(near(L('TL1').member, memberLeader / 3, 9), '리더십 종합 = 서술형 뺀 28문항(추천지수 포함)');
ok(near(L('TL1').memberExRec, 4, 9) && near(L('TL1').memberRec, 13 / 3, 9), '가설 ④용 x는 q28 제외, y는 q28');
ok(!leaderLayout(LS).exRec.includes('q28') && leaderLayout(LS).total.length === 28, '추천지수 제외 문항 구성');
ok(L('TL1').selfType === '과대평가' && L('TL2').selfType === '과소평가', '자기인식 유형(±0.5)');
ok(L('TL1').rankInCo === 1 && L('TL1').pctInGroup !== null, '구성원 3명 이상 → 순위·백분위 표기');
ok(L('TL2').rankInCo === null && L('TL2').pctInGroup === null && L('HQ1').rankInCo === null, '구성원 3명 미만 → 순위·백분위 미표기');
ok(L('TL1').ledLevel === '팀' && L('TL1').orgN === 4, '팀장 → 팀 담당 조직');
ok(L('HQ1').ledLevel === '본부' && L('HQ1').orgN === 8, '본부장 → 본부 담당 조직');
ok(L('NOINFO').infoFrom === '배정 명단' && L('NOINFO').ledLevel === '회사' && L('NOINFO').orgN === 1, '본인 응답 없음 → 배정 명단 → 대표 = 회사');
ok(L('TL1').raterN === 3 && near(L('TL1').raterCulture, 4, 9), '리더를 평가한 구성원의 조직문화 응답 연결');
ok(L('HQ1').perfect === 0 && L('TL2').perfect === 2, '만점 부여 건수');

console.log('가설·핵심 문항·인구통계');
const h4 = r.hypotheses.find((h) => h.id === '④')!;
ok(h4.c.n === r.leaders.filter((l) => l.rel.구성원.n >= ANALYSIS_RULES.h4MinMembers).length, '가설 ④ 표본 = 구성원 응답 있는 리더');
ok(r.hypotheses.filter((h) => h.id === '①').map((h) => h.level).join() === '본부,팀', '가설 ① 본부·팀');
ok(r.drivers.some((d) => d.target === '추천지수' && d.qid === 'q28') === false, '추천지수 드라이버에 q28 없음');
ok(r.demographics.some((d) => d.scope === '그룹' && d.dim === '연령대' && d.value === '30대' && d.n === 9), '인구통계(연령대)');

console.log("'26 변환");
const head = ['제출일시', '사번', '이름', '그룹사명', '본부(실)', '팀', '직위', '직책', '성별', '고용형태', '한국나이', '직군', '입사일', '진단 구분', 'sessionId'];
const row45 = (sid: string, emp: string) => {
  const o: Record<string, unknown> = { 제출일시: '2026. 7. 1. 오후 8:17:31', 사번: emp, 이름: '가', 그룹사명: '엠아이텍', '본부(실)': '생산본부', 팀: '생산팀', 직위: '사원', 직책: '팀원', 성별: '여', 고용형태: '정규직', 한국나이: 46, 직군: '', 입사일: 45054, '진단 구분': '일반', sessionId: sid };
  for (let i = 1; i <= 45; i++) o[`q${i}`] = i <= 26 ? 4 : i <= 39 ? 1 : 6;
  return o;
};
void head;
const conv = convertLegacyRows([row45('S1', 'm001'), row45('S1', 'm002'), row45('OTHER', 'm003')], CS, 'x.xlsx');
const a0 = conv.results[0];
ok(conv.report.variant === '45→44' && conv.results.length === 2 && conv.report.skippedOtherSession === 1, '45문항 → 44문항 변환, 다른 세션 행 제외');
ok(a0.answers.q26 === 4 && a0.answers.q27 === undefined && a0.answers.q38 === undefined && a0.answers.q39 === 6 && a0.answers.q44 === 6, '핵심가치 비우고 총동기지수 이동');
ok(a0.empId === 'M001' && a0.employeeInfo!['입사일'] === '2023-05-08', '사번 대문자·입사일 날짜 변환');
ok(koDateTime('2026. 7. 1. 오후 8:17:31') === '2026-07-01T11:17:31.000Z' && excelDate(45054) === '2023-05-08', '날짜 변환');
ok(dedupeResults([...conv.results, conv.results[0]]).duplicates === 1, '중복 응답 제거');
let threw = false;
try { convertLegacyRows([{ ...row45('S', 'a'), q46: 1 }], CS); } catch { threw = true; }
ok(threw, '알 수 없는 문항 수는 중단');

console.log('전년 대비');
{
  const prev = runAnalysis({ culture: { session: CS, results: culture.filter((c) => c.empId !== 'M4' && c.empId !== 'M5' && c.empId !== 'TL2') }, leader: { session: LS, results: leader.filter((l) => l.targetEmpId !== 'TL2') }, assignments });
  const t = compareYears(prev, r);
  ok(t.some((x) => x.scope === '팀' && x.name.endsWith('재무팀 (신규)') && x.prev === null), '새로 생긴 팀은 (신규)');
  ok(t.some((x) => x.scope === '리더' && x.name.startsWith('리더TL2(TL2) (신규)')), '새 리더는 (신규)');
  const back = compareYears(r, prev);
  ok(back.some((x) => x.scope === '리더' && x.name.includes('(이번 진단에 없음)') && x.cur === null), '빠진 리더는 (이번 진단에 없음)');
  ok(t.some((x) => x.scope === '팀' && x.name.endsWith('인사팀') && x.delta !== null), '같은 팀은 변화 계산');
}

console.log('P1~P3 개선');
{
  ok(isStraight({ q1: 5, q2: 5, q3: 5, q4: 5, q5: 5, q6: 5, q7: 5, q8: 5, q9: 5, q10: 4 }, ['q1','q2','q3','q4','q5','q6','q7','q8','q9','q10']), '일자형 판정(90%)');
  ok(!isStraight({ q1: 5, q2: 5, q3: 4 }, ['q1', 'q2', 'q3']), '점수 문항 5개 미만은 판정 안 함');
  const ex = runAnalysis({ culture: { session: CS, results: culture }, leader: { session: LS, results: leader }, assignments, excludeStraight: true });
  ok(ex.checks.straight.culture === culture.length && ex.checks.cultureN === 0, '조직문화 일자형 제외(가상 응답은 모두 같은 점수)');
  ok(ex.leaders.find((l) => l.empId === 'TL1')!.rel.본인.n === 1 && ex.checks.othersResponses === 0, '리더십은 타인 응답만 제외, 본인 평가는 유지');
  const sc = runAnalysis({ culture: { session: CS, results: culture }, leader: { session: LS, results: leader }, assignments, company: '다라' });
  ok(sc.checks.cultureN === 1 && sc.leaders.length === 1 && sc.leaders[0].empId === 'NOINFO', '회사 범위: 조직문화 응답자 소속·리더 소속(배정 명단)으로 거름');
  const tl1 = r.leaders.find((l) => l.empId === 'TL1')!;
  ok(tl1.items.length === 28 && tl1.items[0].self === 6, '리더 문항별 본인·타인 점수');
  ok(tl1.texts.length === 0 && tl1.trivialTexts === 18, "서술형 '없음'은 따로 셈");
  ok(isTrivialText('없음') && isTrivialText('없습니다.') && isTrivialText('-') && isTrivialText('해당 없음') && !isTrivialText('회의 시간을 줄여 주세요'), '의미 없는 서술형 판별');
  ok(r.leaderQuestions.length === 31 && !r.leaderQuestions.some((q) => q.text.includes('(나는')) && r.leaderQuestions[0].text.startsWith('우리 조직의 리더는'), "분석 화면 문항에 '(나는, 대상)' 없음");
  ok(hqLabel('-') === '(본부 없음)' && teamLabel('') === '(본부 직속)' && teamLabel('인사팀') === '인사팀', "'-' 조직명 표시");
  const p2 = runAnalysis({ culture: { session: CS, results: culture.map((c) => c.empId.startsWith('M1') || c.empId === 'M2' || c.empId === 'M3' || c.empId === 'TL1' ? { ...c, employeeInfo: { ...c.employeeInfo, 팀: '인재팀' } } : c) }, assignments });
  const um = unmatchedOrgs(p2, r);
  const team = um.find((u) => u.level === '팀')!;
  ok(team.prevOnly.some((o) => o.key.endsWith('인재팀')) && team.curOnly.some((o) => o.key.endsWith('인사팀')), '이름 바뀐 팀을 연결 후보로 찾음');
  const linked = compareYears(p2, r, [{ level: '팀', prevKey: '가나|경영본부|인재팀', curKey: '가나|경영본부|인사팀' }]);
  ok(linked.some((x) => x.scope === '팀' && x.name.includes('인사팀 (이전:') && x.delta !== null) && !linked.some((x) => x.name.includes('인재팀 (이번 진단에 없음)')), '연결하면 같은 조직으로 비교');
}

console.log('구분 정보 없는 예전 세션');
{
  const bare = { ...CS, questions: CS.questions.map(({ area, factor, direction, ...q }) => { void area; void factor; void direction; return q; }) };
  const fixed = withMeta(bare);
  ok(fixed.questions[38].area === '총동기지수' && fixed.questions[38].factor === '즐거움', '기본 문항 정보 채움');
  ok(withMeta({ ...bare, questions: bare.questions.slice(0, 40) }).questions[0].area === undefined, '문항 수가 다르면 그대로');
  ok(withMeta(CS) === CS, '이미 있으면 그대로');
}

console.log(`\n결과: ${pass}개 통과, ${fail}개 실패`);
process.exit(fail ? 1 : 0);
