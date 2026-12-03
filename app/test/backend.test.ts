// Code.gs 시나리오 검사 — 실제 코드를 메모리 시트 위에서 실행
import { readFileSync } from 'node:fs';
import { createGasRuntime, type Store } from '../src/mock/gasShim';
import { PRESETS } from '../src/seed';

let pass = 0, fail = 0;
const ok = (cond: unknown, name: string, extra?: unknown) => {
  if (cond) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗', name, extra ?? ''); }
};

const store: Store = { sheets: [] };
const gas = createGasRuntime(store, () => {}).load(readFileSync(new URL('../../apps-script/Code.gs', import.meta.url), 'utf8'));
gas.setup();
gas.sheet_('admins').appendRow(['ssiadmin', 's', gas.hashSecret_('admin-pass-12345', 's'), '0', '']);

const kst = (o: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + o * 86400000));
const C = gas.call as (b: Record<string, unknown>) => { ok: boolean; data?: any; error?: string; code?: string };

console.log('관리자');
const al = C({ action: 'login', empId: 'SSIADMIN', secret: 'admin-pass-12345' });
ok(al.ok && al.data.role === 'admin', '관리자 로그인(대소문자 무관)');
const AT = al.data.token;
ok(!C({ action: 'login', empId: 'ssiadmin', secret: '1357' }).ok, '옛 비밀번호 1357 거부');

const mk = (id: string, title: string, p: typeof PRESETS.조직문화 | typeof PRESETS.리더십, start = kst(-1), end = kst(10)) =>
  C({ action: 'saveSession', token: AT, session: { id, title, ...p, startDate: start, endDate: end, createdAt: '' } });
ok(mk('C27', '조직문화', PRESETS.조직문화).ok, '세션 저장(조직문화)');
ok(mk('L27', '리더십', PRESETS.리더십).ok, '세션 저장(리더십)');
mk('OLD', '지난 진단', PRESETS.조직문화, kst(-30), kst(-5));

const person = (사번: string, 이름: string, 그룹사명: string, 생년월일: string) => ({ 사번, 이름, 그룹사명, 직위: '과장', 팀: '인사팀', 생년월일 });
const up1 = C({ action: 'uploadAssignments', token: AT, sessionId: 'C27', rows: [
  { ...person('a001', '가나다', '상상인', '900115'), '진단 구분': '일반' },
  { ...person('B002', '라마바', '엠아이텍', '10115'), '진단 구분': '일반' }, // 2001년생, 앞 0 빠짐
] });
ok(up1.ok && up1.data.length === 2, '명단 업로드');
ok(up1.data[0]['사번'] === 'A001', '사번 대문자 정규화');
ok(up1.data[1]['생년월일'] === '010115', '생년월일 앞자리 0 복원');
C({ action: 'uploadAssignments', token: AT, sessionId: 'L27', rows: [
  { ...person('A001', '가나다', '상상인', '900115'), '진단 구분': '다면', '피진단자와의 관계': '구성원', '피진단자 성명': '사바아', '피진단자 사번': 'C003' },
  { ...person('A001', '가나다', '상상인', '900115'), '진단 구분': '다면', '피진단자와의 관계': '본인', '피진단자 성명': '가나다', '피진단자 사번': 'A001' },
] });
C({ action: 'uploadAssignments', token: AT, sessionId: 'OLD', rows: [{ ...person('A001', '가나다', '상상인', '900115'), '진단 구분': '일반' }] });

console.log('임직원 로그인');
ok(C({ action: 'login', company: '상상인', empId: 'ZZZ', secret: '900115' }).error?.includes('등록되지 않은 사번'), '미등록 사번');
ok(C({ action: 'login', company: '엠아이텍', empId: 'A001', secret: '900115' }).error?.includes('그룹사와 사번'), '그룹사 불일치');
ok(C({ action: 'login', company: '상상인', empId: 'a001', secret: '900116' }).error?.includes('생년월일이 일치하지'), '생년월일 불일치');
const l1 = C({ action: 'login', company: '상상인', empId: 'a001', secret: '1990-01-15' });
ok(l1.ok && l1.data.status === 'needPassword', '생년월일(다른 표기) 확인 → 비밀번호 설정 단계');
ok(C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'short1' }).error?.includes('8자'), '짧은 비밀번호 거부');
ok(C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'onlyletters' }).error?.includes('영문과 숫자'), '숫자 없는 비밀번호 거부');
ok(C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'pw900115x' }).error?.includes('생년월일'), '생년월일 포함 거부');
const sp = C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'Hello2027' });
ok(sp.ok && sp.data.token, '비밀번호 설정 후 바로 로그인');
ok(!C({ action: 'setPassword', setupToken: l1.data.setupToken, password: 'Again2027' }).ok, '설정 토큰 재사용 불가');
ok(C({ action: 'login', company: '상상인', empId: 'A001', secret: '900115' }).error?.includes('비밀번호가 일치하지'), '설정 후에는 생년월일로 로그인 불가');
const l2 = C({ action: 'login', company: '상상인', empId: 'A001', secret: 'Hello2027' });
ok(l2.ok && l2.data.status === 'ok', '설정한 비밀번호로 로그인');
const UT = l2.data.token;

console.log('권한');
ok(C({ action: 'exportResults', token: UT, sessionId: 'C27' }).code === 'AUTH', '임직원 토큰으로 결과 조회 불가');
ok(C({ action: 'adminLoad', token: 'bogus' }).code === 'AUTH', '잘못된 토큰 거부');

console.log('대시보드 · 제출');
const d = C({ action: 'dashboard', token: UT }).data;
ok(d.length === 2, '진행 중 + 배정된 진단만 노출(지난 진단 제외)', d.map((x: any) => x.session.id));
const lead = d.find((x: any) => x.session.id === 'L27');
ok(lead.targets.length === 2 && lead.targets.every((t: any) => !t.submitted), '다면 대상 2건');
ok(C({ action: 'getSession', token: UT, sessionId: 'OLD' }).error?.includes('참여할 수 없는'), '기간 지난 진단 열기 불가');
const sess = C({ action: 'getSession', token: UT, sessionId: 'C27' }).data;
ok(sess.questions.length === 44, '조직문화 44문항');
const full: Record<string, number> = {};
sess.questions.forEach((q: any) => (full[q.id] = 4));
const partial = { ...full }; delete partial.q44;
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: partial }).error?.includes('모든 문항에 응답'), '미응답 1개 → 제출 거부(3점 자동 채움 없음)');
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: { ...full, q1: 7 } }).error?.includes('점수 응답'), '범위 밖 점수 거부');
const st = new Date(Date.now() - 7 * 60000).toISOString();
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: full, startedAt: st }).ok, '전체 응답 제출(시작 시각 포함)');
ok(C({ action: 'exportResults', token: AT, sessionId: 'C27' }).data[0].startedAt === st, '응답 시작 시각 저장');
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: full }).error?.includes('이미 제출'), '중복 제출 거부');

const ls = C({ action: 'getSession', token: UT, sessionId: 'L27' }).data;
const la: Record<string, string | number> = {};
ls.questions.forEach((q: any) => (la[q.id] = q.type === 'text' ? '의견 '.repeat(200) : 5));
ok(C({ action: 'submit', token: UT, sessionId: 'L27', targetEmpId: 'C999', relation: '구성원', answers: la }).error?.includes('대상자(배정)가 아닙니다'), '배정 안 된 피진단자 거부');
ok(C({ action: 'submit', token: UT, sessionId: 'L27', targetEmpId: 'c003', relation: '구성원', answers: la, startedAt: 'not-a-date' }).ok, '다면 제출(구성원)');
const d2 = C({ action: 'dashboard', token: UT }).data;
ok(d2.find((x: any) => x.session.id === 'C27').general.submitted, '일반 제출 표시');
ok(d2.find((x: any) => x.session.id === 'L27').targets.filter((t: any) => t.submitted).length === 1, '다면 1/2 완료 표시');

console.log('관리자 결과');
const ex = C({ action: 'exportResults', token: AT, sessionId: 'L27' }).data;
ok(ex.length === 1 && String(ex[0].answers.q29).length === 500, '서술형 500자 제한');
ok(!ex[0].startedAt, '잘못된 시작 시각은 저장하지 않음');
ok(!('생년월일' in ex[0].employeeInfo), '결과에 생년월일 미포함');
const ce = C({ action: 'exportResults', token: AT, sessionId: 'C27' }).data[0];
ok(!('피진단자 사번' in ce.employeeInfo) && ce.employeeInfo['진단 구분'] === '일반', '일반진단 결과에 피진단자 정보 없음');
const sub = C({ action: 'submissions', token: AT, sessionId: 'L27' }).data;
ok(sub.length === 1 && !('answers' in sub[0]), '참여 현황은 제출 여부만');
ok(C({ action: 'deleteResult', token: AT, sessionId: 'C27', empId: 'A001' }).ok, '응답 삭제');
ok(C({ action: 'submit', token: UT, sessionId: 'C27', answers: full }).ok, '삭제 후 재응답 가능');

console.log('지난 진단 가져오기');
{
  const imp = (sessionId: string, results: unknown[], token = AT) => C({ action: 'importResults', token, sessionId, results });
  ok(!imp('NONE', [{ empId: 'x' }]).ok, '세션이 없으면 거부');
  ok(!C({ action: 'importResults', token: 'bad', sessionId: 'OLD', results: [] }).ok, '관리자 토큰 필요');
  const r1 = imp('OLD', [
    { empId: 'h001', name: '가', timestamp: '2026-07-01T11:17:31.000Z', employeeInfo: { 그룹사명: '상상인', 팀: '인사팀', 생년월일: '900101', 직책: '팀원' }, answers: { q1: 5, q2: 9, q3: '', q39: 4 } },
    { empId: 'H001', answers: { q1: 3 } },
    { empId: '', answers: { q1: 3 } },
  ]);
  ok(r1.ok && r1.data.added === 1 && r1.data.skipped === 2, '추가 1건, 중복·빈 사번 건너뜀', r1);
  const ex = C({ action: 'exportResults', token: AT, sessionId: 'OLD' }).data.find((x: any) => x.empId === 'H001');
  ok(ex && ex.answers.q1 === 5 && ex.answers.q2 === undefined && ex.answers.q39 === 4, '문항 값 재검사(범위 밖·빈 값 제외)', ex);
  ok(ex.employeeInfo['그룹사명'] === '상상인' && ex.employeeInfo['생년월일'] === undefined && ex.timestamp === '2026-07-01T11:17:31.000Z', '소속 보존·생년월일 제외·제출 시각 유지');
  ok(imp('OLD', [{ empId: 'h001', answers: { q1: 1 } }]).data.added === 0, '다시 가져와도 중복 추가 안 됨');
  const rm = imp('L27', [
    { empId: 'p1', targetEmpId: 't1', relation: '구성원', answers: { q1: 4, q29: '좋음' } },
    { empId: 'p1', targetEmpId: 't1', relation: '팀장', answers: { q1: 4 } },
  ]);
  ok(rm.data.added === 1 && rm.data.skipped === 1, '다면: 관계 값 검사');
  ok(!imp('OLD', new Array(501).fill({ empId: 'z' })).ok, '한 번에 500건 제한');
}

console.log('분석 스냅샷');
{
  const big = 'x'.repeat(90000);
  const parts = big.match(/.{1,40000}/g)!;
  ok(!C({ action: 'saveSnapshot', token: AT, label: '', parts }).ok, '이름 없으면 거부');
  ok(!C({ action: 'saveSnapshot', token: AT, label: 'a', parts: ['y'.repeat(45001)] }).ok, '조각 크기 제한');
  const sv = C({ action: 'saveSnapshot', token: AT, label: '27 오너 보고', parts });
  ok(sv.ok && sv.data.length === 1 && sv.data[0].size === 90000, '저장·목록(조각 3개 합)', sv);
  const id = sv.data[0].id;
  ok(C({ action: 'getSnapshot', token: AT, id }).data === big, '조각 순서대로 다시 합침');
  ok(!C({ action: 'getSnapshot', token: 'bad', id }).ok, '관리자 토큰 필요');
  ok(C({ action: 'deleteSnapshot', token: AT, id }).data.length === 0, '삭제');
}

console.log('잠금 · 초기화');
for (let i = 0; i < 5; i++) C({ action: 'login', company: '상상인', empId: 'A001', secret: 'Wrong0000' });
ok(C({ action: 'login', company: '상상인', empId: 'A001', secret: 'Hello2027' }).error?.includes('로그인이 제한'), '5회 실패 → 잠금');
ok(C({ action: 'resetPassword', token: AT, empId: 'a001' }).ok, '관리자 비밀번호 초기화');
const l3 = C({ action: 'login', company: '상상인', empId: 'A001', secret: '900115' });
ok(l3.ok && l3.data.status === 'needPassword', '초기화 후 생년월일로 다시 시작(잠금도 해제)');

const re = C({ action: 'uploadAssignments', token: AT, sessionId: 'C27', rows: [{ ...person('D004', '차카타', '상상인', '880808'), '진단 구분': '일반' }] });
ok(re.data.filter((r: any) => r.sessionId === 'C27').length === 1 && re.data.filter((r: any) => r.sessionId === 'L27').length === 2, '재업로드는 해당 세션만 교체');
ok(C({ action: 'resetAll', token: AT, confirmText: '초기화' }).error?.includes('정확히'), '전체 초기화는 확인 문구 필요');

console.log('열 추가 대응');
{
  const st2: Store = { sheets: [] };
  const g2 = createGasRuntime(st2, () => {}).load(readFileSync(new URL('../../apps-script/Code.gs', import.meta.url), 'utf8'));
  g2.setup();
  const rs = st2.sheets.find((x) => x.name === 'results')!;
  rs.rows[0] = rs.rows[0].slice(0, 10); // 예전 머리글(시작 시각 열 없음)
  g2.setup();
  ok(rs.rows[0][10] === 'startedAt', '기존 시트에 startedAt 머리글 자동 추가');
}

console.log(`\n${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
