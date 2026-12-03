// 진단 분석 — 순수 함수만(화면·서버와 무관). 산식·규칙은 프로젝트 문서 '2027-진단분석기능-개발명세' §2~§6, §11
import type { Assignment, Question, SurveyResult, SurveySession } from './types';
import { plainLeaderText } from './personalize';
import { corr, mean, ols, percentile, twoPredictor, verdict, type Corr } from './stats';

export const TOMO_WEIGHTS: Record<string, number> = { 즐거움: 10, 의미: 5, 성장: 1.66, '정서적 압박': -1.66, '경제적 압박': -5, 타성: -10 };

export const ANALYSIS_RULES = {
  version: '2027.1',
  /** 리더 순위·백분위는 구성원 응답이 이 인원 이상일 때만 표기 */
  rankMinMembers: 3,
  /** 가설 ④ 대상 리더의 구성원 최소 인원('26 보고서 재현 기준: 구성원 응답이 있는 리더 전체) */
  h4MinMembers: 1,
  /** 예외 팀·리더 선별 최소 인원 */
  exceptionMin: 5,
  exceptionTop: 3,
  /** 자기인식 유형 경계(본인 − 구성원) */
  selfGap: 0.5,
  /** 회사별 핵심 문항은 응답 이 인원 이상 회사만 */
  driverMinCompany: 30,
  /** 이 개수보다 적은 표본에서 유의하지 않으면 '기각' 대신 '판단 보류' */
  verdictMinN: 20,
  /** 일자형: 점수 문항 중 같은 점수 비율이 이 값 이상(결과 엑셀 품질 표시와 같은 기준) */
  straightRatio: 0.9,
  /** 인구통계 직위 정렬 순서(없는 직위는 뒤에 가나다순) */
  positionOrder: ['회장', '부회장', '사장', '부사장', '전무', '전무이사', '상무', '상무이사', '이사', '고문', '수석', '부장', '차장', '과장', '책임', '대리', '선임', '주임', '사원', '연구원', '인턴'],
  driverTop: 5,
  /** 직책에 이 말이 들어가면 직책자('26 보고서 재현 기준) */
  managerKeywords: ['대표', 'CEO', '임원', '본부장', '실장', '팀장', '지점장', '센터장', '부문장'],
  /** 리더 담당 조직 판별: 회사 단위 */
  companyLeadKeywords: ['대표', 'CEO'],
  /** 리더 담당 조직 판별: 본부 단위(나머지는 팀) */
  hqLeadKeywords: ['본부장', '실장', '센터장', '부문장', '임원'],
};

export const CULTURE_OHI_AREAS = ['방향성', '문화와 분위기', '책임', '역량', '동기부여', '혁신과 학습', '외부 지향성'];
export const LEADER_OHI_AREAS = ['리더십', '조정과 통제'];
const isCV = (a?: string) => !!a && a.startsWith('핵심가치');

// ---------- 공통 ----------
const s = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
export const normKey = (v: unknown) => s(v).replace(/\s+/g, '');
const normId = (v: unknown) => s(v).toUpperCase();
const num = (v: unknown): number | null => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 && n <= 6 ? n : null;
};
const has = (title: string, kws: string[]) => kws.some((k) => title.includes(k));
export const isManager = (title: unknown) => has(s(title), ANALYSIS_RULES.managerKeywords);
/** '-'·빈 값 조직명을 읽기 쉽게 */
export const hqLabel = (v: string) => (!s(v) || /^[-–—]+$/.test(s(v)) ? '(본부 없음)' : s(v));
export const teamLabel = (v: string) => (!s(v) || /^[-–—]+$/.test(s(v)) ? '(본부 직속)' : s(v));
export const orgLabel = (co: string, hq?: string, team?: string) =>
  [co, hq !== undefined ? hqLabel(hq) : '', team !== undefined ? teamLabel(team) : ''].filter(Boolean).join(' ');

/** 일자형 응답(같은 점수 비율 ≥ straightRatio, 점수 문항 5개 이상일 때만 판정) */
export function isStraight(ans: Record<string, unknown>, ids: string[]): boolean {
  const v = ids.map((id) => num(ans[id])).filter((x): x is number => x !== null);
  if (v.length < 5) return false;
  const f = new Map<number, number>();
  v.forEach((x) => f.set(x, (f.get(x) || 0) + 1));
  return Math.max(...f.values()) / v.length >= ANALYSIS_RULES.straightRatio;
}

const TRIVIAL = /^(없(음|습니다|어요|다)?|해당\s*(사항\s*)?없음|모르겠(음|습니다|다)|n\/?a|x|[-.·…\s])[.!\s]*$/i;
/** 서술형에서 '없음'·'-' 같은 응답 */
export const isTrivialText = (t: string) => !t.trim() || t.trim().length < 2 || TRIVIAL.test(t.trim());

const genderOf = (v: unknown) => { const g = s(v); return g.startsWith('남') ? '남' : g.startsWith('여') ? '여' : g || '미기재'; };
const ageBand = (v: unknown) => { const n = parseInt(s(v), 10); return Number.isFinite(n) && n > 0 ? `${Math.floor(n / 10) * 10}대` : '미기재'; };
const avgOf = (ans: Record<string, unknown>, ids: string[]) => mean(ids.map((id) => num(ans[id])));

function idsBy(qs: Question[], pred: (q: Question) => boolean) { return qs.filter((q) => q.type === 'score' && pred(q)).map((q) => q.id); }

// ---------- 문항 구성 ----------
export function cultureLayout(session: SurveySession) {
  const qs = session.questions;
  const areas = CULTURE_OHI_AREAS.map((a) => ({ area: a, ids: idsBy(qs, (q) => q.area === a) })).filter((x) => x.ids.length);
  const cvAreas = [...new Set(qs.filter((q) => q.type === 'score' && isCV(q.area)).map((q) => q.area!))].map((a) => ({ area: a, ids: idsBy(qs, (q) => q.area === a) }));
  const tomo = qs.filter((q) => q.type === 'score' && q.area === '총동기지수' && q.factor && q.factor in TOMO_WEIGHTS);
  const ohi = areas.flatMap((a) => a.ids), cv = cvAreas.flatMap((a) => a.ids);
  return { areas, cvAreas, ohi, cv, total: [...ohi, ...cv], tomo, questions: qs };
}
export function leaderLayout(session: SurveySession) {
  const qs = session.questions;
  const rec = idsBy(qs, (q) => q.area === '종합평가');
  const all = idsBy(qs, () => true);
  return {
    ohi: idsBy(qs, (q) => LEADER_OHI_AREAS.includes(q.area || '')),
    cv: idsBy(qs, (q) => isCV(q.area)),
    derailer: idsBy(qs, (q) => q.area === '디레일러'),
    coaching: idsBy(qs, (q) => q.area === '회사 강조 역할'),
    rec, total: all, exRec: all.filter((id) => !rec.includes(id)), questions: qs,
    text: qs.filter((q) => q.type === 'text').map((q) => q.id),
  };
}

function tomoOf(ans: Record<string, unknown>, items: Question[]): number | null {
  if (items.length !== 6) return null;
  let sum = 0;
  for (const q of items) { const v = num(ans[q.id]); if (v === null) return null; sum += v * TOMO_WEIGHTS[q.factor!]; }
  return sum;
}

// ---------- 결과 타입 ----------
export interface CultureRow {
  empId: string; name: string; co: string; hq: string; team: string; coK: string; hqK: string; teamK: string | null;
  직위: string; 직책: string; isMgr: boolean; 성별: string; 연령대: string;
  total: number | null; ohi: number | null; cv: number | null; tomo: number | null;
  areas: Record<string, number | null>; cvAreas: Record<string, number | null>; answers: Record<string, unknown>;
}
export interface OrgAgg {
  level: '회사' | '본부' | '팀'; key: string; co: string; hq: string; team: string;
  n: number; total: number | null; ohi: number | null; cv: number | null; tomo: number | null; tomoN: number;
  areas: Record<string, number | null>; cvAreas: Record<string, number | null>;
  mgrN: number; mgrTotal: number | null; memN: number; memTotal: number | null; gap: number | null;
  rank: number | null; rankOf: number;
}
export interface RelScore { n: number; total: number | null }
export interface LeaderRow {
  empId: string; name: string; co: string; hq: string; team: string; 직책: string; infoFrom: string;
  rel: Record<'본인' | '상사' | '동료' | '구성원', RelScore>;
  othersN: number; others: number | null; ohi: number | null; cv: number | null; derailer: number | null; coaching: number | null; rec: number | null;
  member: number | null; memberExRec: number | null; memberRec: number | null; self: number | null;
  gap: number | null; selfType: '과대평가' | '과소평가' | '일치' | null;
  ledLevel: '회사' | '본부' | '팀' | null; ledKey: string | null; ledName: string; orgN: number | null; orgCulture: number | null; orgTomo: number | null;
  /** 이 리더를 평가한 구성원 본인의 조직문화 응답(가설 ②③·자기인식에 사용) */
  raterN: number; raterCulture: number | null; raterTomo: number | null;
  /** 문항별 본인·타인 점수(리더 개인 리포트) */
  items: { qid: string; self: number | null; others: number | null }[];
  /** 서술형(관계만 표시, 응답자 이름 없음). trivial = '없음' 등 */
  texts: { qid: string; relation: string; text: string }[];
  trivialTexts: number;
  matchNote: string; candidates: string[];
  perfect: number; rankInCo: number | null; rankOf: number | null; pctInCo: number | null; pctInGroup: number | null;
}
export interface HypoRow { id: string; title: string; level: string; x: string; y: string; c: Corr; verdict: string; extra?: string }
export interface DriverRow { target: string; scope: string; qid: string; text: string; area: string; factor: string; c: Corr; rank: number }
export interface ExceptionRow { kind: '팀' | '리더'; dir: '기대 이상' | '기대 이하'; name: string; co: string; n: number; x: number; y: number; predicted: number; z: number }
export interface DemoRow { scope: string; dim: string; value: string; n: number; total: number | null; tomo: number | null }
export interface CompanyRow {
  co: string; cultureN: number; total: number | null; ohi: number | null; cv: number | null; tomo: number | null; areas: Record<string, number | null>;
  leaderN: number; othersN: number; leadership: number | null; rec: number | null; coaching: number | null; derailer: number | null;
}
export interface AnalysisResult {
  ranAt: string; version: string; label: string; company: string; excludeStraight: boolean;
  cultureSession?: { id: string; title: string }; leaderSession?: { id: string; title: string };
  checks: {
    cultureN: number; leaderResponses: number; othersResponses: number; leaders: number; matched: number; unmatched: number;
    partialCV: number; tomoMissing: number; leadersNoMembers: number; titleMap: { 직책: string; level: string; n: number }[];
    /** 일자형 응답 수(제외 여부와 관계없이 센 값)와 실제 제외 여부 */
    straight: { culture: number; leader: number; excluded: boolean };
  };
  group: {
    culture: { n: number; total: number | null; ohi: number | null; cv: number | null; tomo: number | null; mgrN: number; mgr: number | null; memN: number; mem: number | null; gap: number | null; areas: Record<string, number | null>; cvAreas: Record<string, number | null> } | null;
    leader: { othersN: number; others: number | null; rec: number | null; coaching: number | null; derailer: number | null; ohi: number | null; cv: number | null; selfN: number; self: number | null } | null;
  };
  areaNames: { culture: string[]; cultureCV: string[] };
  /** 리더십 문항(개인 리포트·서술형 화면용) */
  leaderQuestions: { id: string; type: string; text: string; area: string; factor: string }[];
  companies: CompanyRow[]; companyCorr: Corr | null;
  orgs: OrgAgg[]; leaders: LeaderRow[]; hypotheses: HypoRow[]; drivers: DriverRow[]; exceptions: ExceptionRow[];
  selfTypes: { type: string; n: number; orgCulture: number | null; orgTomo: number | null; member: number | null }[];
  demographics: DemoRow[];
  log: { item: string; value: string | number }[];
}

export interface AnalysisInput {
  culture?: { session: SurveySession; results: SurveyResult[] };
  leader?: { session: SurveySession; results: SurveyResult[] };
  assignments?: Assignment[];
  label?: string;
  /** 이 회사만 분석(조직문화 = 응답자 소속, 리더십 = 평가 대상 리더 소속 기준) */
  company?: string;
  /** 일자형 응답 제외 */
  excludeStraight?: boolean;
}

// ---------- 조직문화 ----------
function cultureRows(session: SurveySession, results: SurveyResult[]) {
  const L = cultureLayout(session);
  const rows: CultureRow[] = results.map((r) => {
    const info = r.employeeInfo || {};
    const co = s(info['그룹사명']), hq = s(info['본부(실)']), team = s(info['팀']);
    const coK = normKey(co), hqK = `${coK}|${normKey(hq)}`;
    // 팀 = 회사·본부·팀 조합 그대로('26 보고서 재현 기준: 팀 이름이 본부와 같거나 빈 경우도 하나의 팀)
    const teamK = `${hqK}|${normKey(team) || '-'}`;
    const a = r.answers || {};
    const areas: Record<string, number | null> = {}, cvAreas: Record<string, number | null> = {};
    L.areas.forEach((x) => (areas[x.area] = avgOf(a, x.ids)));
    L.cvAreas.forEach((x) => (cvAreas[x.area] = avgOf(a, x.ids)));
    return {
      empId: normId(r.empId), name: s(r.name), co, hq, team, coK, hqK, teamK,
      직위: s(info['직위']) || '미기재', 직책: s(info['직책']) || '미기재', isMgr: isManager(info['직책']), 성별: genderOf(info['성별']), 연령대: ageBand(info['한국나이']),
      total: avgOf(a, L.total), ohi: avgOf(a, L.ohi), cv: avgOf(a, L.cv), tomo: tomoOf(a, L.tomo), areas, cvAreas, answers: a,
    };
  });
  return { L, rows };
}

function aggregate(rows: CultureRow[], L: ReturnType<typeof cultureLayout>) {
  const m = (f: (r: CultureRow) => number | null, rs = rows) => mean(rs.map(f));
  const mgr = rows.filter((r) => r.isMgr), mem = rows.filter((r) => !r.isMgr);
  const areas: Record<string, number | null> = {}, cvAreas: Record<string, number | null> = {};
  L.areas.forEach((x) => (areas[x.area] = m((r) => r.areas[x.area])));
  L.cvAreas.forEach((x) => (cvAreas[x.area] = m((r) => r.cvAreas[x.area])));
  const mgrTotal = m((r) => r.total, mgr), memTotal = m((r) => r.total, mem);
  return {
    n: rows.length, total: m((r) => r.total), ohi: m((r) => r.ohi), cv: m((r) => r.cv), tomo: m((r) => r.tomo),
    tomoN: rows.filter((r) => r.tomo !== null).length, areas, cvAreas,
    mgrN: mgr.length, mgrTotal, memN: mem.length, memTotal, gap: mgrTotal !== null && memTotal !== null ? mgrTotal - memTotal : null,
  };
}

function groupBy<T>(xs: T[], key: (x: T) => string | null) {
  const m = new Map<string, T[]>();
  for (const x of xs) { const k = key(x); if (k === null) continue; const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
  return m;
}

function rankDesc<T>(items: T[], val: (x: T) => number | null, set: (x: T, rank: number | null, of: number) => void) {
  const scored = items.filter((x) => val(x) !== null).sort((a, b) => (val(b) as number) - (val(a) as number));
  items.forEach((x) => set(x, null, scored.length));
  scored.forEach((x, i) => {
    const v = val(x) as number;
    const first = scored.findIndex((y) => val(y) === v);
    set(x, (first >= 0 ? first : i) + 1, scored.length);
  });
}

function buildOrgs(rows: CultureRow[], L: ReturnType<typeof cultureLayout>): OrgAgg[] {
  const out: OrgAgg[] = [];
  const add = (level: OrgAgg['level'], key: (r: CultureRow) => string | null) => {
    const list: OrgAgg[] = [];
    for (const [k, rs] of groupBy(rows, key)) {
      const f = rs[0];
      list.push({ level, key: k, co: f.co, hq: level === '회사' ? '' : f.hq, team: level === '팀' ? f.team : '', ...aggregate(rs, L), rank: null, rankOf: 0 });
    }
    // 같은 회사 안에서 같은 단위끼리 조직문화 종합 순위
    for (const [, sameCo] of groupBy(list, (o) => normKey(o.co))) rankDesc(sameCo, (o) => o.total, (o, rank, of) => { o.rank = rank; o.rankOf = of; });
    out.push(...list);
  };
  add('회사', (r) => r.coK || null);
  add('본부', (r) => (r.coK ? r.hqK : null));
  add('팀', (r) => (r.coK ? r.teamK : null));
  return out;
}

// ---------- 리더 ----------
function levenshtein(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

export function ledLevelOf(title: string): '회사' | '본부' | '팀' {
  if (has(title, ANALYSIS_RULES.companyLeadKeywords)) return '회사';
  if (has(title, ANALYSIS_RULES.hqLeadKeywords)) return '본부';
  return '팀';
}

function buildLeaders(
  session: SurveySession, results: SurveyResult[], assignments: Assignment[], cult: CultureRow[] | null, orgs: OrgAgg[] | null,
) {
  const L = leaderLayout(session);
  const byTarget = groupBy(results, (r) => (r.targetEmpId ? normId(r.targetEmpId) : null));
  const orgMap = new Map((orgs || []).map((o) => [`${o.level}:${o.key}`, o]));
  const cultById = new Map((cult || []).map((c) => [c.empId, c]));
  const leaders: LeaderRow[] = [];

  for (const [tid, rs] of byTarget) {
    const selfR = rs.find((r) => r.relation === '본인');
    let info: Record<string, string> | undefined, infoFrom = '';
    if (selfR?.employeeInfo && s(selfR.employeeInfo['그룹사명'])) { info = selfR.employeeInfo; infoFrom = '본인 응답'; }
    if (!info) {
      const a = assignments.find((x) => normId(x['사번']) === tid && s(x['그룹사명']));
      if (a) { info = a as unknown as Record<string, string>; infoFrom = '배정 명단'; }
    }
    if (!info) {
      const c = cultById.get(tid);
      if (c) { info = { 그룹사명: c.co, '본부(실)': c.hq, 팀: c.team, 직책: c.직책 === '미기재' ? '' : c.직책 }; infoFrom = '조직문화 응답'; }
    }
    if (!info && selfR?.employeeInfo) { info = selfR.employeeInfo; infoFrom = '본인 응답(소속 없음)'; }
    info = info || {};
    const co = s(info['그룹사명']), hq = s(info['본부(실)']), team = s(info['팀']), title = s(info['직책']);

    const resp = (rel: string) => rs.filter((r) => r.relation === rel);
    const relScore = (rel: string): RelScore => { const x = resp(rel); return { n: x.length, total: mean(x.map((r) => avgOf(r.answers, L.total))) }; };
    const others = rs.filter((r) => r.relation && r.relation !== '본인');
    const members = resp('구성원');
    const om = (ids: string[], list = others) => mean(list.map((r) => avgOf(r.answers, ids)));
    const self = selfR ? avgOf(selfR.answers, L.total) : null;
    const member = members.length ? om(L.total, members) : null;
    const gap = self !== null && member !== null ? self - member : null;
    const selfType = gap === null ? null : gap > ANALYSIS_RULES.selfGap ? '과대평가' : gap < -ANALYSIS_RULES.selfGap ? '과소평가' : '일치';
    const raters = members.map((r) => cultById.get(normId(r.empId))).filter((c): c is CultureRow => !!c);
    const items = L.total.map((qid) => ({ qid, self: selfR ? num(selfR.answers[qid]) : null, others: mean(others.map((r) => num(r.answers[qid]))) }));
    const texts: LeaderRow['texts'] = [];
    let trivialTexts = 0;
    for (const r of rs) for (const qid of L.text) {
      const t = s(r.answers?.[qid]);
      if (!t) continue;
      if (isTrivialText(t)) { trivialTexts++; continue; }
      texts.push({ qid, relation: s(r.relation) || '-', text: t });
    }
    const perfect = others.filter((r) => L.total.length && L.total.every((id) => num(r.answers[id]) === 6)).length;

    // 담당 조직
    let ledLevel: LeaderRow['ledLevel'] = null, ledKey: string | null = null, ledName = '', matchNote = '', candidates: string[] = [];
    let org: OrgAgg | undefined;
    if (!co) matchNote = '소속 정보 없음';
    else {
      ledLevel = ledLevelOf(title);
      const coK = normKey(co), hqK = `${coK}|${normKey(hq)}`;
      const teamK = !normKey(team) ? null : `${hqK}|${normKey(team)}`;
      if (ledLevel === '팀' && !teamK) ledLevel = '본부';
      ledKey = ledLevel === '회사' ? coK : ledLevel === '본부' ? hqK : teamK;
      ledName = ledLevel === '회사' ? co : ledLevel === '본부' ? orgLabel(co, hq) : orgLabel(co, hq, team);
      if (orgs) {
        org = orgMap.get(`${ledLevel}:${ledKey}`);
        if (!org) {
          matchNote = '조직문화 응답에서 같은 조직을 찾지 못함';
          const target = ledLevel === '회사' ? normKey(co) : ledLevel === '본부' ? normKey(hq) : normKey(team);
          candidates = orgs
            .filter((o) => o.level === ledLevel && normKey(o.co) === coK)
            .map((o) => ({ o, d: levenshtein(target, normKey(ledLevel === '본부' ? o.hq : o.team)) }))
            .filter((x) => x.d <= Math.max(2, Math.floor(target.length / 3)))
            .sort((a, b) => a.d - b.d).slice(0, 3).map((x) => (ledLevel === '본부' ? x.o.hq : `${x.o.hq} ${x.o.team}`));
        }
      } else matchNote = '조직문화 세션 미선택';
    }

    leaders.push({
      empId: tid, name: s(rs.find((r) => r.targetEmpName)?.targetEmpName) || s(selfR?.name) || tid, co, hq, team, 직책: title, infoFrom,
      rel: { 본인: relScore('본인'), 상사: relScore('상사'), 동료: relScore('동료'), 구성원: relScore('구성원') },
      othersN: others.length, others: om(L.total), ohi: om(L.ohi), cv: om(L.cv), derailer: om(L.derailer), coaching: om(L.coaching), rec: om(L.rec),
      member, memberExRec: members.length ? om(L.exRec, members) : null, memberRec: members.length ? om(L.rec, members) : null, self,
      gap, selfType, ledLevel, ledKey, ledName, orgN: org ? org.n : null, orgCulture: org ? org.total : null, orgTomo: org ? org.tomo : null,
      items, texts, trivialTexts,
      raterN: raters.length, raterCulture: mean(raters.map((c) => c.total)), raterTomo: mean(raters.map((c) => c.tomo)),
      matchNote, candidates, perfect, rankInCo: null, rankOf: null, pctInCo: null, pctInGroup: null,
    });
  }

  // 순위·백분위(구성원 3명 이상만, 기준값 = 타인 종합)
  const eligible = leaders.filter((l) => l.rel.구성원.n >= ANALYSIS_RULES.rankMinMembers && l.others !== null);
  const groupVals = eligible.map((l) => l.others as number);
  eligible.forEach((l) => { l.pctInGroup = percentile(l.others as number, groupVals); });
  // 회사 내 순위는 소속 회사를 아는 리더끼리만
  for (const [, same] of groupBy(eligible, (l) => normKey(l.co) || null)) {
    const vals = same.map((l) => l.others as number);
    rankDesc(same, (l) => l.others, (l, rank, of) => { l.rankInCo = rank; l.rankOf = of; });
    same.forEach((l) => { l.pctInCo = percentile(l.others as number, vals); });
  }
  leaders.sort((a, b) => a.co.localeCompare(b.co) || (b.others ?? -1) - (a.others ?? -1));
  return { L, leaders };
}

// ---------- 핵심 문항 ----------
function drivers(
  target: string, scope: string, items: Question[], rowsAns: Record<string, unknown>[], y: (number | null)[],
): DriverRow[] {
  const list = items.map((q) => ({ q, c: corr(rowsAns.map((a) => num(a[q.id])), y) })).filter((x) => x.c.r !== null);
  list.sort((a, b) => (b.c.r as number) - (a.c.r as number));
  return list.map((x, i) => ({ target, scope, qid: x.q.id, text: plainLeaderText(x.q.text), area: x.q.area || '', factor: x.q.factor || '', c: x.c, rank: i + 1 }));
}

// ---------- 예외 ----------
function exceptions(kind: '팀' | '리더', items: { name: string; co: string; n: number; x: number | null; y: number | null }[]): ExceptionRow[] {
  const ok = items.filter((i) => i.n >= ANALYSIS_RULES.exceptionMin && i.x !== null && i.y !== null) as { name: string; co: string; n: number; x: number; y: number }[];
  if (ok.length < 3) return [];
  const fit = ols(ok.map((i) => i.x), ok.map((i) => i.y));
  const rows = ok.map((i, k) => ({ ...i, predicted: fit.a + fit.b * i.x, z: fit.z[k] }));
  const top = [...rows].sort((a, b) => b.z - a.z).slice(0, ANALYSIS_RULES.exceptionTop).map((r) => ({ kind, dir: '기대 이상' as const, ...r }));
  const bottom = [...rows].sort((a, b) => a.z - b.z).slice(0, ANALYSIS_RULES.exceptionTop).map((r) => ({ kind, dir: '기대 이하' as const, ...r }));
  return [...top, ...bottom];
}

function demoOrder(dim: string, a: string, b: string) {
  if (dim === '직위') {
    const o = ANALYSIS_RULES.positionOrder, ia = o.indexOf(a), ib = o.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  }
  if (a === '미기재') return 1;
  if (b === '미기재') return -1;
  return a.localeCompare(b, 'ko');
}

// ---------- 범위·일자형 거르기 ----------
function prefilter(raw: AnalysisInput) {
  const filterLog: AnalysisResult['log'] = [];
  const straight = { culture: 0, leader: 0, excluded: !!raw.excludeStraight };
  const input: AnalysisInput = { ...raw };
  const coK = raw.company ? normKey(raw.company) : '';
  if (raw.culture) {
    const ids = cultureLayout(raw.culture.session).total;
    let rs = raw.culture.results;
    if (coK) rs = rs.filter((r) => normKey(r.employeeInfo?.['그룹사명']) === coK);
    straight.culture = rs.filter((r) => isStraight(r.answers || {}, ids)).length;
    if (raw.excludeStraight) rs = rs.filter((r) => !isStraight(r.answers || {}, ids));
    input.culture = { ...raw.culture, results: rs };
  }
  if (raw.leader) {
    const ids = leaderLayout(raw.leader.session).total;
    let rs = raw.leader.results;
    if (coK) {
      // 리더 소속: 본인 응답 → 배정 명단 → 평가자 다수 소속
      const leaderCo = new Map<string, string>();
      rs.filter((r) => r.relation === '본인').forEach((r) => leaderCo.set(normId(r.targetEmpId), normKey(r.employeeInfo?.['그룹사명'])));
      (raw.assignments || []).forEach((a) => { const id = normId(a['사번']); if (!leaderCo.has(id) && s(a['그룹사명'])) leaderCo.set(id, normKey(a['그룹사명'])); });
      const votes = groupBy(rs, (r) => normId(r.targetEmpId) || null);
      for (const [id, list] of votes) if (!leaderCo.get(id)) {
        const c = [...groupBy(list, (r) => normKey(r.employeeInfo?.['그룹사명']) || null)].sort((a, b) => b[1].length - a[1].length)[0];
        if (c) leaderCo.set(id, c[0]);
      }
      rs = rs.filter((r) => leaderCo.get(normId(r.targetEmpId)) === coK);
    }
    straight.leader = rs.filter((r) => r.relation !== '본인' && isStraight(r.answers || {}, ids)).length;
    // 본인 평가는 일자형이어도 남긴다(자기인식 비교용). 타인 응답만 제외
    if (raw.excludeStraight) rs = rs.filter((r) => r.relation === '본인' || !isStraight(r.answers || {}, ids));
    input.leader = { ...raw.leader, results: rs };
  }
  if (coK) filterLog.push({ item: '분석 범위', value: `${raw.company}만(조직문화: 응답자 소속, 리더십: 평가 대상 리더 소속)` });
  filterLog.push({ item: `일자형 응답(같은 점수 ${ANALYSIS_RULES.straightRatio * 100}% 이상) — 조직문화 / 리더십 타인`, value: `${straight.culture} / ${straight.leader}건${raw.excludeStraight ? ' 제외함' : ' (포함하여 계산)'}` });
  return { input, filterLog, straight };
}

// ---------- 실행 ----------
export function runAnalysis(raw: AnalysisInput): AnalysisResult {
  const log: AnalysisResult['log'] = [];
  const { input, filterLog, straight } = prefilter(raw);
  const C = input.culture ? cultureRows(input.culture.session, input.culture.results) : null;
  const orgs = C ? buildOrgs(C.rows, C.L) : [];
  const LD = input.leader ? buildLeaders(input.leader.session, input.leader.results, input.assignments || [], C?.rows || null, C ? orgs : null) : null;
  const leaders = LD?.leaders || [];
  const others = input.leader ? input.leader.results.filter((r) => r.relation && r.relation !== '본인') : [];

  // A1 그룹
  const gAgg = C ? aggregate(C.rows, C.L) : null;
  const group: AnalysisResult['group'] = {
    culture: gAgg && { n: gAgg.n, total: gAgg.total, ohi: gAgg.ohi, cv: gAgg.cv, tomo: gAgg.tomo, mgrN: gAgg.mgrN, mgr: gAgg.mgrTotal, memN: gAgg.memN, mem: gAgg.memTotal, gap: gAgg.gap, areas: gAgg.areas, cvAreas: gAgg.cvAreas },
    leader: LD && {
      othersN: others.length, others: mean(others.map((r) => avgOf(r.answers, LD.L.total))), rec: mean(others.map((r) => avgOf(r.answers, LD.L.rec))),
      coaching: mean(others.map((r) => avgOf(r.answers, LD.L.coaching))), derailer: mean(others.map((r) => avgOf(r.answers, LD.L.derailer))),
      ohi: mean(others.map((r) => avgOf(r.answers, LD.L.ohi))), cv: mean(others.map((r) => avgOf(r.answers, LD.L.cv))),
      selfN: leaders.filter((l) => l.self !== null).length, self: mean(leaders.map((l) => l.self)),
    },
  };

  // A4 회사
  const coNames = new Map<string, string>();
  C?.rows.forEach((r) => r.coK && coNames.set(r.coK, r.co));
  others.forEach((r) => { const c = s(r.employeeInfo?.['그룹사명']); if (c) coNames.set(normKey(c), c); });
  const companies: CompanyRow[] = [...coNames].map(([k, co]) => {
    const o = orgs.find((x) => x.level === '회사' && x.key === k);
    const ls = leaders.filter((l) => normKey(l.co) === k);
    const os = others.filter((r) => normKey(r.employeeInfo?.['그룹사명']) === k);
    const om = (ids: string[]) => (LD ? mean(os.map((r) => avgOf(r.answers, ids))) : null);
    return {
      co, cultureN: o?.n || 0, total: o?.total ?? null, ohi: o?.ohi ?? null, cv: o?.cv ?? null, tomo: o?.tomo ?? null, areas: o?.areas || {},
      leaderN: ls.length, othersN: os.length, leadership: LD ? om(LD.L.total) : null, rec: LD ? om(LD.L.rec) : null,
      coaching: LD ? om(LD.L.coaching) : null, derailer: LD ? om(LD.L.derailer) : null,
    };
  }).sort((a, b) => a.co.localeCompare(b.co));
  const both = companies.filter((c) => c.total !== null && c.leadership !== null);
  const companyCorr = both.length ? corr(both.map((c) => c.total), both.map((c) => c.leadership)) : null;

  // A5 가설
  const hypotheses: HypoRow[] = [];
  const H = (id: string, title: string, level: string, x: string, y: string, c: Corr, extra?: string) => hypotheses.push({ id, title, level, x, y, c, verdict: verdict(c, ANALYSIS_RULES.verdictMinN), extra });
  if (C) {
    for (const level of ['본부', '팀'] as const) {
      const os = orgs.filter((o) => o.level === level);
      H('①', '조직문화가 좋으면 총동기지수도 높다', level, '조직문화 종합', '총동기지수', corr(os.map((o) => o.total), os.map((o) => o.tomo)));
    }
  }
  if (C && LD) {
    // 리더의 조직문화·총동기지수 = 그 리더를 평가한 구성원들이 조직문화 진단에서 응답한 값('26 보고서 재현 기준)
    const ls = leaders.filter((l) => l.member !== null && l.raterCulture !== null);
    const tp = twoPredictor(ls.map((l) => l.member), ls.map((l) => l.raterCulture), ls.map((l) => l.raterTomo));
    const extra = tp.R2 === null ? undefined : `두 변수 R² ${tp.R2.toFixed(3)} · 고유 설명력: 조직문화 ${(tp.unique1! * 100).toFixed(1)}% / 총동기지수 ${(tp.unique2! * 100).toFixed(1)}%`;
    H('②', '리더십은 총동기지수보다 조직문화와 더 맞물린다', '리더', '구성원의 조직문화 종합', '리더십 종합(구성원)', corr(ls.map((l) => l.raterCulture), ls.map((l) => l.member)), extra);
    H('②', '리더십은 총동기지수보다 조직문화와 더 맞물린다', '리더', '구성원의 총동기지수', '리더십 종합(구성원)', corr(ls.map((l) => l.raterTomo), ls.map((l) => l.member)));
    for (const level of ['본부', '팀'] as const) {
      const x = leaders.filter((l) => l.ledLevel === level && l.member !== null && l.raterTomo !== null);
      H('③', '리더십이 좋으면 구성원 총동기지수도 높다', level === '본부' ? '본부장급' : '팀장급', '리더십 종합(구성원)', '구성원의 총동기지수', corr(x.map((l) => l.member), x.map((l) => l.raterTomo)));
    }
  }
  if (LD) {
    const x = leaders.filter((l) => l.rel.구성원.n >= ANALYSIS_RULES.h4MinMembers);
    H('④', '리더십 종합과 추천지수는 함께 움직인다', `리더(구성원 ${ANALYSIS_RULES.h4MinMembers}명 이상)`, '리더십 종합(추천지수 제외, 구성원)', '추천지수(구성원)', corr(x.map((l) => l.memberExRec), x.map((l) => l.memberRec)));
  }

  // A6 핵심 문항
  const driverRows: DriverRow[] = [];
  if (C) {
    const items = C.L.questions.filter((q) => C.L.total.includes(q.id));
    const run = (scope: string, rs: CultureRow[]) => driverRows.push(...drivers('조직문화 종합', scope, items, rs.map((r) => r.answers), rs.map((r) => r.total)));
    run('그룹', C.rows);
    for (const [, rs] of groupBy(C.rows, (r) => r.coK || null)) if (rs.length >= ANALYSIS_RULES.driverMinCompany) run(rs[0].co, rs);
  }
  if (LD) {
    const all = LD.L.questions.filter((q) => LD.L.total.includes(q.id));
    const ex = LD.L.questions.filter((q) => LD.L.exRec.includes(q.id));
    const run = (scope: string, rs: SurveyResult[]) => {
      driverRows.push(...drivers('리더십 종합', scope, all, rs.map((r) => r.answers), rs.map((r) => avgOf(r.answers, LD.L.total))));
      driverRows.push(...drivers('추천지수', scope, ex, rs.map((r) => r.answers), rs.map((r) => avgOf(r.answers, LD.L.rec))));
    };
    run('그룹', others);
    for (const [, rs] of groupBy(others, (r) => normKey(r.employeeInfo?.['그룹사명']) || null)) if (rs.length >= ANALYSIS_RULES.driverMinCompany) run(s(rs[0].employeeInfo?.['그룹사명']), rs);
  }

  // A7 예외
  const exc: ExceptionRow[] = [];
  if (C) exc.push(...exceptions('팀', orgs.filter((o) => o.level === '팀').map((o) => ({ name: `${hqLabel(o.hq)} ${teamLabel(o.team)}`, co: o.co, n: o.n, x: o.total, y: o.tomo }))));
  if (LD) exc.push(...exceptions('리더', leaders.map((l) => ({ name: `${l.name}(${l.empId})`, co: l.co, n: l.rel.구성원.n, x: l.memberExRec, y: l.memberRec }))));

  // A8 자기인식
  const selfTypes = (['과대평가', '일치', '과소평가'] as const).map((t) => {
    const ls = leaders.filter((l) => l.selfType === t);
    return { type: t, n: ls.length, orgCulture: mean(ls.map((l) => l.raterCulture)), orgTomo: mean(ls.map((l) => l.raterTomo)), member: mean(ls.map((l) => l.member)) };
  });

  // A9 인구통계
  const demographics: DemoRow[] = [];
  if (C) {
    const dims: [string, (r: CultureRow) => string][] = [['직위', (r) => r.직위], ['연령대', (r) => r.연령대], ['성별', (r) => r.성별], ['직책', (r) => (r.isMgr ? '직책자' : '구성원')]];
    const scopes: [string, CultureRow[]][] = [['그룹', C.rows], ...[...groupBy(C.rows, (r) => r.coK || null)].map(([, rs]) => [rs[0].co, rs] as [string, CultureRow[]])];
    for (const [scope, rs] of scopes) for (const [dim, f] of dims)
      for (const [value, g] of [...groupBy(rs, f)].sort((a, b) => demoOrder(dim, a[0], b[0])))
        demographics.push({ scope, dim, value, n: g.length, total: mean(g.map((r) => r.total)), tomo: mean(g.map((r) => r.tomo)) });
  }

  // 데이터 점검
  const titleMap = [...groupBy(leaders.filter((l) => l.ledLevel), (l) => `${l.직책 || '(빈 값)'}→${l.ledLevel}`)].map(([k, v]) => ({ 직책: k.split('→')[0], level: k.split('→')[1], n: v.length })).sort((a, b) => b.n - a.n);
  const checks: AnalysisResult['checks'] = {
    cultureN: C?.rows.length || 0, leaderResponses: input.leader?.results.length || 0, othersResponses: others.length, leaders: leaders.length,
    matched: leaders.filter((l) => l.orgCulture !== null).length, unmatched: C ? leaders.filter((l) => l.orgCulture === null).length : 0,
    partialCV: C ? C.rows.filter((r) => r.cv === null && C.L.cv.length > 0).length : 0, tomoMissing: C ? C.rows.filter((r) => r.tomo === null).length : 0,
    leadersNoMembers: leaders.filter((l) => l.rel.구성원.n === 0).length, titleMap, straight,
  };

  log.push(
    { item: '산식 버전', value: ANALYSIS_RULES.version },
    ...filterLog,
    { item: '조직문화 세션', value: input.culture ? `${input.culture.session.id} · ${input.culture.session.title}` : '선택 안 함' },
    { item: '리더십 세션', value: input.leader ? `${input.leader.session.id} · ${input.leader.session.title}` : '선택 안 함' },
    { item: '조직문화 응답', value: checks.cultureN },
    { item: '조직문화 — 핵심가치 응답 없음(종합은 OHI로 계산)', value: checks.partialCV },
    { item: '조직문화 — 총동기지수 계산 제외(6문항 중 빈 값)', value: checks.tomoMissing },
    { item: '리더십 응답(전체/타인)', value: `${checks.leaderResponses} / ${checks.othersResponses}` },
    { item: '리더 수', value: checks.leaders },
    { item: '리더 — 구성원 응답 없음(구성원 기준 분석 제외)', value: checks.leadersNoMembers },
    { item: `리더 — 구성원 ${ANALYSIS_RULES.rankMinMembers}명 미만(순위·백분위 미표기)`, value: leaders.filter((l) => l.rel.구성원.n < ANALYSIS_RULES.rankMinMembers).length },
    { item: '리더 — 담당 조직 매칭 실패(조직별 참고 값만 빈칸)', value: checks.unmatched },
    { item: '리더 — 평가한 구성원의 조직문화 응답 없음(가설 ②③·자기인식 제외)', value: leaders.filter((l) => l.raterN === 0).length },
    { item: '직책자 판별 키워드', value: ANALYSIS_RULES.managerKeywords.join(', ') },
    { item: '담당 조직 판별', value: `회사: ${ANALYSIS_RULES.companyLeadKeywords.join('·')} / 본부: ${ANALYSIS_RULES.hqLeadKeywords.join('·')} / 그 외 팀` },
    ...hypotheses.map((h) => ({ item: `가설 ${h.id} ${h.level} 표본`, value: h.c.n })),
  );

  return {
    ranAt: new Date().toISOString(), version: ANALYSIS_RULES.version, label: input.label || '', company: input.company || '', excludeStraight: !!input.excludeStraight,
    cultureSession: input.culture && { id: input.culture.session.id, title: input.culture.session.title },
    leaderSession: input.leader && { id: input.leader.session.id, title: input.leader.session.title },
    leaderQuestions: LD ? LD.L.questions.map((q) => ({ id: q.id, type: q.type, text: plainLeaderText(q.text), area: q.area || '', factor: q.factor || '' })) : [],
    checks, group, areaNames: { culture: C?.L.areas.map((a) => a.area) || [], cultureCV: C?.L.cvAreas.map((a) => a.area) || [] },
    companies, companyCorr, orgs, leaders, hypotheses, drivers: driverRows, exceptions: exc, selfTypes, demographics, log,
  };
}

// ---------- 전년 대비 ----------
export interface TrendRow { scope: string; name: string; metric: string; prev: number | null; cur: number | null; delta: number | null }
/** 조직 개편 연결: 이전 진단의 조직(prevKey)을 이번 진단의 조직(curKey)과 같은 조직으로 본다 */
export interface OrgLink { level: '본부' | '팀'; prevKey: string; curKey: string }

const orgName = (o: OrgAgg) => (o.level === '본부' ? orgLabel(o.co, o.hq) : orgLabel(o.co, o.hq, o.team));

/** 한쪽 진단에만 있는 본부·팀(연결 후보) */
export function unmatchedOrgs(prev: AnalysisResult, cur: AnalysisResult, links: OrgLink[] = []) {
  const out: { level: '본부' | '팀'; prevOnly: { key: string; name: string; co: string }[]; curOnly: { key: string; name: string; co: string }[] }[] = [];
  for (const level of ['본부', '팀'] as const) {
    const ps = prev.orgs.filter((o) => o.level === level), cs = cur.orgs.filter((o) => o.level === level);
    const linkedP = new Set(links.filter((l) => l.level === level).map((l) => l.prevKey));
    const linkedC = new Set(links.filter((l) => l.level === level).map((l) => l.curKey));
    out.push({
      level,
      prevOnly: ps.filter((o) => !cs.some((c) => c.key === o.key) && !linkedP.has(o.key)).map((o) => ({ key: o.key, name: orgName(o), co: o.co })),
      curOnly: cs.filter((o) => !ps.some((p) => p.key === o.key) && !linkedC.has(o.key)).map((o) => ({ key: o.key, name: orgName(o), co: o.co })),
    });
  }
  return out;
}

export function compareYears(prev: AnalysisResult, cur: AnalysisResult, links: OrgLink[] = []): TrendRow[] {
  const out: TrendRow[] = [];
  const push = (scope: string, name: string, metric: string, p: number | null | undefined, c: number | null | undefined) =>
    out.push({ scope, name, metric, prev: p ?? null, cur: c ?? null, delta: p != null && c != null ? c - p : null });
  const g = (r: AnalysisResult) => r.group;
  push('그룹', '그룹 전체', '조직문화 종합', g(prev).culture?.total, g(cur).culture?.total);
  push('그룹', '그룹 전체', 'OHI', g(prev).culture?.ohi, g(cur).culture?.ohi);
  push('그룹', '그룹 전체', '핵심가치', g(prev).culture?.cv, g(cur).culture?.cv);
  push('그룹', '그룹 전체', '총동기지수', g(prev).culture?.tomo, g(cur).culture?.tomo);
  push('그룹', '그룹 전체', '리더십 타인 종합', g(prev).leader?.others, g(cur).leader?.others);
  push('그룹', '그룹 전체', '추천지수', g(prev).leader?.rec, g(cur).leader?.rec);
  for (const c of cur.companies) {
    const p = prev.companies.find((x) => normKey(x.co) === normKey(c.co));
    push('회사', c.co, '조직문화 종합', p?.total, c.total);
    push('회사', c.co, '총동기지수', p?.tomo, c.tomo);
    push('회사', c.co, '리더십 타인 종합', p?.leadership, c.leadership);
    push('회사', c.co, '추천지수', p?.rec, c.rec);
  }
  // 이름이 같은 조직(또는 연결한 조직)·사번이 같은 리더끼리 비교. 한쪽에만 있으면 '(신규)' 또는 '(이번 진단에 없음)'
  for (const level of ['본부', '팀'] as const) {
    const cs = cur.orgs.filter((x) => x.level === level), ps = prev.orgs.filter((x) => x.level === level);
    const lk = links.filter((l) => l.level === level);
    const used = new Set<string>();
    for (const o of cs) {
      const link = lk.find((l) => l.curKey === o.key);
      const p = ps.find((x) => x.key === o.key) || (link ? ps.find((x) => x.key === link.prevKey) : undefined);
      if (p) used.add(p.key);
      const name = orgName(o) + (!p ? ' (신규)' : p.key !== o.key ? ` (이전: ${orgName(p)})` : '');
      push(level, name, '조직문화 종합', p?.total, o.total);
      push(level, name, '총동기지수', p?.tomo, o.tomo);
    }
    for (const p of ps.filter((x) => !used.has(x.key))) {
      push(level, orgName(p) + ' (이번 진단에 없음)', '조직문화 종합', p.total, null);
      push(level, orgName(p) + ' (이번 진단에 없음)', '총동기지수', p.tomo, null);
    }
  }
  for (const l of cur.leaders) {
    const p = prev.leaders.find((x) => x.empId === l.empId);
    const name = `${l.name}(${l.empId})${p ? '' : ' (신규)'}`;
    push('리더', name, '리더십 타인 종합', p?.others, l.others);
    push('리더', name, '추천지수', p?.rec, l.rec);
  }
  for (const p of prev.leaders.filter((x) => !cur.leaders.some((l) => l.empId === x.empId))) {
    push('리더', `${p.name}(${p.empId}) (이번 진단에 없음)`, '리더십 타인 종합', p.others, null);
    push('리더', `${p.name}(${p.empId}) (이번 진단에 없음)`, '추천지수', p.rec, null);
  }
  return out;
}
