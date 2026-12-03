// 분석 결과 엑셀(대외비) — 시트 구성은 개발 명세 §4
import * as XLSX from 'xlsx';
import { orgLabel, type AnalysisResult, type TrendRow } from './analysis';
import { stamp, textify } from './excel';

const n2 = (v: number | null | undefined) => (v === null || v === undefined ? '' : Math.round(v * 100) / 100);
const n3 = (v: number | null | undefined) => (v === null || v === undefined ? '' : Math.round(v * 1000) / 1000);
const pv = (v: number | null | undefined) => (v === null || v === undefined ? '' : v < 0.001 ? v.toExponential(2) : Math.round(v * 1000) / 1000);
export const fmtP = (v: number | null | undefined) => (v === null || v === undefined ? '-' : v < 0.001 ? '< .001' : v.toFixed(3).replace(/^0/, ''));

export function exportAnalysis(r: AnalysisResult, trend: TrendRow[] | null, prevLabel = '', alt: AnalysisResult | null = null, snapshotLabel = '') {
  const wb = XLSX.utils.book_new();
  const add = (name: string, rows: Record<string, unknown>[], textCols: string[] = []) => {
    if (!rows.length) rows = [{ 안내: '해당 데이터가 없습니다.' }];
    XLSX.utils.book_append_sheet(wb, textify(XLSX.utils.json_to_sheet(rows), rows, textCols), name);
  };
  const c = r.group.culture, l = r.group.leader;

  add('그룹요약', [
    { 지표: '조직문화 응답 수', 값: c?.n ?? '' },
    { 지표: '조직문화 종합', 값: n2(c?.total), ...(alt ? { '일자형 포함 시': n2(alt.group.culture?.total) } : {}) },
    { 지표: 'OHI', 값: n2(c?.ohi) },
    ...r.areaNames.culture.map((a) => ({ 지표: `  OHI · ${a}`, 값: n2(c?.areas[a]) })),
    { 지표: '핵심가치', 값: n2(c?.cv) },
    ...r.areaNames.cultureCV.map((a) => ({ 지표: `  ${a}`, 값: n2(c?.cvAreas[a]) })),
    { 지표: '총동기지수(ToMo)', 값: n2(c?.tomo), ...(alt ? { '일자형 포함 시': n2(alt.group.culture?.tomo) } : {}) },
    { 지표: `직책자 종합 (${c?.mgrN ?? 0}명)`, 값: n2(c?.mgr) },
    { 지표: `구성원 종합 (${c?.memN ?? 0}명)`, 값: n2(c?.mem) },
    { 지표: '직책자 − 구성원 Gap', 값: n2(c?.gap) },
    { 지표: '리더십 타인 응답 수', 값: l?.othersN ?? '' },
    { 지표: '리더십 타인 종합', 값: n2(l?.others), ...(alt ? { '일자형 포함 시': n2(alt.group.leader?.others) } : {}) },
    { 지표: '리더십 OHI(리더십·조정과 통제)', 값: n2(l?.ohi) },
    { 지표: '리더십 핵심가치', 값: n2(l?.cv) },
    { 지표: '디레일러(높을수록 위험 낮음)', 값: n2(l?.derailer) },
    { 지표: '육성·코칭', 값: n2(l?.coaching) },
    { 지표: '추천지수', 값: n2(l?.rec) },
    { 지표: `리더 본인 평가 (${l?.selfN ?? 0}명)`, 값: n2(l?.self) },
  ]);

  add('회사별', [
    ...r.companies.map((x) => ({
      그룹사: x.co, '조직문화 응답': x.cultureN, '조직문화 종합': n2(x.total), OHI: n2(x.ohi),
      ...Object.fromEntries(r.areaNames.culture.map((a) => [a, n2(x.areas[a])])),
      핵심가치: n2(x.cv), 총동기지수: n2(x.tomo), '리더 수': x.leaderN, '리더십 타인 응답': x.othersN,
      '리더십 타인 종합': n2(x.leadership), 추천지수: n2(x.rec), '육성·코칭': n2(x.coaching), 디레일러: n2(x.derailer),
    })),
    ...(r.companyCorr && r.companyCorr.r !== null ? [{ 그룹사: `회사 단위 상관(조직문화 종합 × 리더십 타인 종합) 참고치: r = ${n3(r.companyCorr.r)}, n = ${r.companyCorr.n}개사` }] : []),
  ]);

  add('가설검증', r.hypotheses.map((h) => ({
    가설: h.id, 내용: h.title, 수준: h.level, x: h.x, y: h.y, n: h.c.n, r: n3(h.c.r), 'r²': n3(h.c.r2), p: pv(h.c.p), '스피어만 ρ': n3(h.c.rho), 판정: h.verdict, 비고: h.extra || '',
  })).concat([{ 가설: '주', 내용: '상관은 함께 움직이는 정도이며 인과를 뜻하지 않습니다. r ≥ .26은 조직 연구에서 큰 효과(Bosco et al., 2015). 판정: p < .05이고 r ≥ .5 강하게 확인 · p < .05이고 r > 0 확인 · 그 외 기각' } as never]));

  add('핵심문항', r.drivers.map((d) => ({ 목표지표: d.target, 범위: d.scope, 순위: d.rank, 문항ID: d.qid, 구분: d.area, 측정요소: d.factor, 문항: d.text, n: d.c.n, r: n3(d.c.r), '스피어만 ρ': n3(d.c.rho), p: pv(d.c.p) })));

  add('예외', r.exceptions.map((e) => ({ 구분: e.kind, 방향: e.dir, 대상: e.name, 그룹사: e.co, n: e.n, x: n2(e.x), '실제 y': n2(e.y), '예상 y': n2(e.predicted), '표준화 잔차(z)': n2(e.z) }))
    .concat([{ 구분: '주', 방향: '팀: 조직문화 종합 → 총동기지수(응답 5명 이상 팀) / 리더: 리더십 종합(추천지수 제외, 구성원) → 추천지수(구성원 5명 이상). 개인 판정이 아니라 인터뷰 우선순위입니다.' } as never]));

  add('자기인식', r.selfTypes.map((t) => ({ 유형: t.type, 인원: t.n, '구성원 평가 리더십 종합': n2(t.member), '구성원의 조직문화 종합': n2(t.orgCulture), '구성원의 총동기지수': n2(t.orgTomo) }))
    .concat([{ 유형: '주', 인원: '본인 − 구성원 리더십 종합 > +0.5 과대평가, < −0.5 과소평가, 그 외 일치' } as never]));

  add('조직별', r.orgs.map((o) => ({
    단위: o.level, 그룹사: o.co, '본부(실)': o.level === '회사' ? '' : orgLabel('', o.hq).trim(), 팀: o.level === '팀' ? orgLabel('', undefined, o.team).trim() : '', 응답: o.n, 종합: n2(o.total), OHI: n2(o.ohi),
    ...Object.fromEntries(r.areaNames.culture.map((a) => [a, n2(o.areas[a])])), 핵심가치: n2(o.cv),
    ...Object.fromEntries(r.areaNames.cultureCV.map((a) => [a, n2(o.cvAreas[a])])),
    총동기지수: n2(o.tomo), '직책자 수': o.mgrN, 직책자: n2(o.mgrTotal), '구성원 수': o.memN, 구성원: n2(o.memTotal), Gap: n2(o.gap),
    '회사 내 순위': o.rank ? `${o.rank}/${o.rankOf}` : '',
  })));

  add('리더별', r.leaders.map((x) => ({
    사번: x.empId, 성명: x.name, 그룹사: x.co, '본부(실)': x.hq, 팀: x.team, 직책: x.직책, '정보 출처': x.infoFrom,
    '본인 n': x.rel.본인.n, 본인: n2(x.rel.본인.total), '상사 n': x.rel.상사.n, 상사: n2(x.rel.상사.total), '동료 n': x.rel.동료.n, 동료: n2(x.rel.동료.total),
    '구성원 n': x.rel.구성원.n, 구성원: n2(x.rel.구성원.total), '타인 n': x.othersN, '타인 종합': n2(x.others),
    OHI: n2(x.ohi), 핵심가치: n2(x.cv), 디레일러: n2(x.derailer), '육성·코칭': n2(x.coaching), 추천지수: n2(x.rec),
    '본인−구성원 Gap': n2(x.gap), 자기인식: x.selfType || '', '만점 부여 건수': x.perfect,
    '구성원의 조직문화(응답 n)': x.raterN, '구성원의 조직문화 종합': n2(x.raterCulture), '구성원의 총동기지수': n2(x.raterTomo),
    '담당 조직': x.ledName, '담당 단위': x.ledLevel || '', '담당 조직 응답': x.orgN ?? '', '담당 조직 조직문화': n2(x.orgCulture), '담당 조직 총동기지수': n2(x.orgTomo),
    '매칭 메모': [x.matchNote, x.candidates.length ? `후보: ${x.candidates.join(', ')}` : ''].filter(Boolean).join(' / '),
    '회사 내 순위': x.rankInCo ? `${x.rankInCo}/${x.rankOf}` : '', '회사 내 백분위': n2(x.pctInCo), '그룹 백분위': n2(x.pctInGroup),
  })), ['사번']);

  const tq = new Map(r.leaderQuestions.map((q) => [q.id, q.factor || q.id]));
  add('서술형', r.leaders.flatMap((x) => x.texts.map((t) => ({ 사번: x.empId, 리더: x.name, 그룹사: x.co, 문항: tq.get(t.qid) || t.qid, 관계: t.relation, 응답: t.text })))
    .concat([{ 사번: '주', 리더: "응답자 이름은 넣지 않았습니다. '없음'·'-'·'모르겠음' 같은 응답은 뺐습니다." } as never]), ['사번']);
  add('인구통계', r.demographics.map((d) => ({ 범위: d.scope, 구분: d.dim, 값: d.value, 응답: d.n, '조직문화 종합': n2(d.total), 총동기지수: n2(d.tomo) })));
  if (trend) add('전년대비', trend.map((t) => ({ 단위: t.scope, 대상: t.name, 지표: t.metric, [`이전(${prevLabel})`]: n2(t.prev), 이번: n2(t.cur), 변화: t.delta === null ? '' : Math.round(t.delta * 100) / 100 || 0 })));
  add('데이터점검', [
    ...r.checks.titleMap.map((t) => ({ 항목: '직책 → 담당 단위', 값: `${t.직책} → ${t.level}`, 인원: t.n })),
    ...r.leaders.filter((x) => x.matchNote).map((x) => ({ 항목: '담당 조직 매칭', 값: `${x.name}(${x.empId}) ${x.co} ${x.hq} ${x.team} ${x.직책}`, 인원: x.matchNote + (x.candidates.length ? ` · 후보: ${x.candidates.join(', ')}` : '') })),
  ]);
  add('기록', [...(snapshotLabel ? [{ item: '스냅샷', value: snapshotLabel }] : []), { item: '실행 시각', value: new Date(r.ranAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) }, ...r.log].map((x) => ({ 항목: x.item, 값: x.value })));

  const label = [r.cultureSession?.id, r.leaderSession?.id].filter(Boolean).join('_');
  XLSX.writeFile(wb, `[대외비]_진단분석_${label}${r.company ? `_${r.company}` : ''}_${stamp()}.xlsx`);
}
