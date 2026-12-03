// 미리보기용 진단 분석 예시 데이터 — 가상 회사·가상 인물(실제 임직원 아님), 고정 난수라 매번 같은 값
import { PRESETS } from '../seed';

type Row = (string | number)[];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const ORG: [string, [string, string[]][]][] = [
  ['가상전자', [['경영본부', ['인사팀', '재무팀']], ['영업본부', ['영업1팀', '영업2팀']]]],
  ['가상바이오', [['연구본부', ['연구1팀', '연구2팀']], ['생산본부', ['생산팀', '품질팀']]]],
  ['가상금융', [['영업본부', ['리테일팀', '기업금융팀']], ['지원본부', ['기획팀', '리스크팀']]]],
];
const SUR = '김이박최정강조윤장임한오서신권황안송류홍';
const GIV = ['민준', '서연', '도윤', '하은', '시우', '지우', '예준', '수아', '주원', '지민', '하준', '채원', '건우', '다은', '현우', '소율'];

export function analysisDemoRows(year: number, sessionC: string, sessionL: string, drift = 0): Row[] {
  const rand = rng(year * 7919);
  const norm = () => { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const clamp = (x: number) => Math.max(1, Math.min(6, Math.round(x)));
  let seq = 0;
  const person = (co: string, hq: string, team: string, 직책: string, 직위: string, fixedId?: string) => {
    seq++;
    const name = SUR[seq % SUR.length] + GIV[(seq * 7) % GIV.length];
    return { empId: fixedId || `D${String(seq).padStart(4, '0')}`, name: fixedId ? SUR[Number(fixedId.slice(2)) % SUR.length] + GIV[Number(fixedId.slice(2)) % GIV.length] : name, info: { 그룹사명: co, '본부(실)': hq, 팀: team, 직위, 직책, 성별: seq % 3 ? '남' : '여', 한국나이: String(26 + ((seq * 13) % 30)), 고용형태: '정규직' } };
  };
  type P = ReturnType<typeof person> & { mood: number; leaderQ?: number };
  const culture: P[] = [];
  const rows: Row[] = [];
  const leaders: { p: P; members: P[]; peers: P[]; boss?: P }[] = [];
  const ts = `${year}-07-01T01:00:00.000Z`;

  for (const [ci, [co, hqs]] of ORG.entries()) {
    const coEffect = norm() * 0.25;
    const ceo: P = { ...person(co, '대표이사', '대표이사', '대표이사', '사장', `DL${ci + 1}00`), mood: coEffect + 0.6, leaderQ: norm() * 0.4 };
    culture.push(ceo);
    const hqLeaders: P[] = [];
    for (const [hi, [hq, teams]] of hqs.entries()) {
      const hqEffect = coEffect + norm() * 0.25;
      const hl: P = { ...person(co, hq, hq, '본부장', '상무', `DL${ci + 1}${hi + 1}0`), mood: hqEffect + 0.4, leaderQ: norm() * 0.45 };
      culture.push(hl); hqLeaders.push(hl);
      const tls: P[] = [];
      for (const [ti, team] of teams.entries()) {
        const lq = norm() * 0.5 + drift;
        const tl: P = { ...person(co, hq, team, '팀장', '차장', `DL${ci + 1}${hi + 1}${ti + 1}`), mood: hqEffect + lq * 0.6 + 0.2, leaderQ: lq };
        culture.push(tl); tls.push(tl);
        const size = 6 + Math.floor(rand() * 5);
        const members: P[] = [];
        for (let i = 0; i < size; i++) {
          const m: P = { ...person(co, hq, team, '팀원', ['사원', '대리', '과장'][i % 3]), mood: hqEffect + lq * 0.6 + norm() * 0.45 };
          culture.push(m); members.push(m);
        }
        leaders.push({ p: tl, members, peers: [], boss: hl });
      }
      tls.forEach((t) => { const L = leaders.find((x) => x.p === t)!; L.peers = tls.filter((x) => x !== t); });
      leaders.push({ p: hl, members: tls, peers: [], boss: ceo });
    }
    hqLeaders.forEach((h) => { const L = leaders.find((x) => x.p === h)!; L.peers = hqLeaders.filter((x) => x !== h); });
    leaders.push({ p: ceo, members: hqLeaders, peers: [] });
  }

  // 조직문화 응답
  const cq = PRESETS.조직문화.questions;
  for (const p of culture) {
    const answers: Record<string, number> = {};
    cq.forEach((q, i) => {
      if (i < 38) answers[q.id] = clamp(3.9 + p.mood + norm() * 0.6);
      else answers[q.id] = clamp((i < 41 ? 4 + p.mood * 1.2 : 3 - p.mood * 1.1) + norm() * 0.7);
    });
    rows.push([`${sessionC}_${p.empId}`, ts, sessionC, p.empId, p.name, '', '', '', JSON.stringify({ ...p.info, '진단 구분': '일반' }), JSON.stringify(answers), '']);
  }

  // 리더십 다면 응답
  const lq = PRESETS.리더십.questions;
  const rate = (rater: P, leader: P, relation: string, bias: number) => {
    const answers: Record<string, number | string> = {};
    const base = 4.3 + (leader.leaderQ || 0) + bias + norm() * 0.35;
    lq.forEach((q) => { answers[q.id] = q.type === 'text' ? '없음' : clamp(base + (q.id === 'q28' ? (leader.leaderQ || 0) * 0.6 : 0) + norm() * 0.5); });
    rows.push([[sessionL, rater.empId, leader.empId, relation].join('_'), ts, sessionL, rater.empId, rater.name, leader.empId, leader.name, relation,
      JSON.stringify({ ...rater.info, '진단 구분': '다면' }), JSON.stringify(answers), '']);
  };
  for (const L of leaders) {
    rate(L.p, L.p, '본인', 0.25 + norm() * 0.4);
    L.members.forEach((m) => { if (rand() < 0.92) rate(m, L.p, '구성원', 0); });
    L.peers.forEach((m) => rate(m, L.p, '동료', 0.1));
    if (L.boss) rate(L.boss, L.p, '상사', -0.1);
  }
  return rows;
}

export const DEMO_SESSIONS = [
  { id: 'C2026D', title: '[예시] 2026 조직문화 진단', preset: '조직문화' as const, start: '2026-06-23', end: '2026-07-13' },
  { id: 'L2026D', title: '[예시] 2026 리더십 다면진단', preset: '리더십' as const, start: '2026-06-23', end: '2026-07-13' },
  { id: 'C2025D', title: '[예시] 2025 조직문화 진단', preset: '조직문화' as const, start: '2025-06-23', end: '2025-07-13' },
  { id: 'L2025D', title: '[예시] 2025 리더십 다면진단', preset: '리더십' as const, start: '2025-06-23', end: '2025-07-13' },
];
