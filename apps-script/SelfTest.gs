/**
 * 운영 환경 검증용 — 편집기에서 runSelfTest 실행 → 실행 로그에서 결과 확인.
 * 실제 '27년 세션(C2027·L2027)은 건드리지 않고 테스트 세션 TC27·TL27과 가상 인원(T로 시작하는 사번)만 씁니다.
 * 검증 후 남은 테스트 데이터는 cleanSelfTest 실행으로 지웁니다.
 */

const ST_ = {
  C: 'TC27',
  L: 'TL27',
  PW: 'Selftest2027',
};

function stPeople_() {
  // 가상 인원 (실제 임직원 아님). [사번, 이름, 그룹사, 직위, 직책, 생년월일, 본부, 팀]
  return [
    ['T0001', '김가람', '상상인', '부장', '팀장', '800101', '경영지원본부', '인사팀'],
    ['T0002', '이나래', '상상인', '대리', '', '930212', '경영지원본부', '인사팀'],
    ['T0003', '박다솜', '상상인증권', '차장', '팀장', '850323', '영업본부', '영업1팀'],
    ['T0004', '최라온', '상상인증권', '사원', '', '980404', '영업본부', '영업1팀'],
    ['T0005', '정마루', '상상인저축은행', '과장', '', '900505', '여신본부', '여신팀'],
    ['T0006', '강바다', '상상인플러스저축은행', '대리', '', '940606', '수신본부', '수신팀'],
    ['T0007', '조사랑', '상상인선박기계', '부장', '본부장', '780707', '생산본부', '생산팀'],
    ['T0008', '윤아름', '시너지이노베이션', '과장', '', '010808', '연구소', '개발팀'],
    ['T0009', '장자람', '엠아이텍', '차장', '팀장', '860909', '생산본부', '품질팀'],
    ['T0010', '임차오', '엠아이텍', '사원', '', '991010', '생산본부', '품질팀'],
    ['T0011', '한카라', '바스노바', '대리', '', '921111', '개발본부', '개발팀'],
    ['T0012', '오타미', '메디카코리아', '과장', '', '891212', '영업본부', '영업팀'],
  ];
}

function runSelfTest() {
  const out = [];
  let pass = 0, fail = 0;
  const ok = function (cond, name, extra) {
    if (cond) { pass++; out.push('  ✓ ' + name); } else { fail++; out.push('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
  };
  const call = function (body) { return JSON.parse(doPost({ postData: { contents: JSON.stringify(body) } }).getContent()); };
  const admin = { adminId: 'selftest' };
  const today = today_();
  const plus = function (n) { return Utilities.formatDate(new Date(Date.now() + n * 86400000), TZ, 'yyyy-MM-dd'); };

  cleanSelfTest(); // 이전 실행 흔적 제거

  // 1) 테스트 세션 — 운영 세션 C2027·L2027의 문항·소배너를 그대로 복사
  const base = { C: findSession_('C2027'), L: findSession_('L2027') };
  ok(base.C && base.C.questions.length === 44, '운영 세션 C2027 문항 44개 확인');
  ok(base.L && base.L.questions.length === 31, '운영 세션 L2027 문항 31개 확인');
  [['C', ST_.C, '[테스트] 조직문화'], ['L', ST_.L, '[테스트] 리더십']].forEach(function (x) {
    const s = JSON.parse(JSON.stringify(base[x[0]]));
    s.id = x[1]; s.title = x[2] + ' 진단'; s.startDate = plus(-1); s.endDate = plus(14); s.createdAt = '';
    saveSession_(admin, s);
  });
  ok(!!findSession_(ST_.C) && !!findSession_(ST_.L), '테스트 세션 TC27·TL27 생성(진행 중)');

  // 2) 더미 명단 업로드
  const P = stPeople_();
  const row = function (p, extra) {
    return Object.assign({ 사번: p[0], 이름: p[1], 그룹사명: p[2], 직위: p[3], 직책: p[4], 생년월일: p[5], '본부(실)': p[6], 팀: p[7], 입사일: '2020-03-02', 직군: '일반', 한국나이: '', 성별: '', 고용형태: '정규직' }, extra);
  };
  uploadAssignments_(admin, ST_.C, P.map(function (p) { return row(p, { '진단 구분': '일반' }); }));
  const multi = [];
  // 리더 T0001(상상인 인사팀장): 본인·구성원2·동료·상사
  multi.push(row(P[0], { '진단 구분': '다면', '피진단자와의 관계': '본인', '피진단자 성명': P[0][1], '피진단자 사번': P[0][0] }));
  multi.push(row(P[1], { '진단 구분': '다면', '피진단자와의 관계': '구성원', '피진단자 성명': P[0][1], '피진단자 사번': P[0][0] }));
  multi.push(row(P[4], { '진단 구분': '다면', '피진단자와의 관계': '구성원', '피진단자 성명': P[0][1], '피진단자 사번': P[0][0] }));
  multi.push(row(P[2], { '진단 구분': '다면', '피진단자와의 관계': '동료', '피진단자 성명': P[0][1], '피진단자 사번': P[0][0] }));
  multi.push(row(P[6], { '진단 구분': '다면', '피진단자와의 관계': '상사', '피진단자 성명': P[0][1], '피진단자 사번': P[0][0] }));
  // 리더 T0009(엠아이텍 품질팀장): 본인·구성원 — 통일 문항 적용 확인
  multi.push(row(P[8], { '진단 구분': '다면', '피진단자와의 관계': '본인', '피진단자 성명': P[8][1], '피진단자 사번': P[8][0] }));
  multi.push(row(P[9], { '진단 구분': '다면', '피진단자와의 관계': '구성원', '피진단자 성명': P[8][1], '피진단자 사번': P[8][0] }));
  uploadAssignments_(admin, ST_.L, multi);
  const asg = readAll_('assignments');
  ok(asg.filter(function (r) { return r.sessionId === ST_.C; }).length === 12, '조직문화 더미 배정 12건(9개사)');
  ok(asg.filter(function (r) { return r.sessionId === ST_.L; }).length === 7, '리더십 더미 배정 7건(본인·상사·동료·구성원)');
  ok(asg.filter(function (r) { return r.sessionId === 'C2027' || r.sessionId === 'L2027'; }).length === 0, '운영 세션 배정은 그대로(0건)');

  // 3) 임직원 로그인 (생년월일 → 비밀번호 설정 → 비밀번호 로그인)
  const tokens = {};
  const loginFlow = function (p) {
    const a = call({ action: 'login', company: p[2], empId: p[0], secret: p[5] });
    if (!a.ok || a.data.status !== 'needPassword') return 'birth:' + (a.error || a.data && a.data.status);
    const b = call({ action: 'setPassword', setupToken: a.data.setupToken, password: ST_.PW });
    if (!b.ok) return 'setPw:' + b.error;
    const c = call({ action: 'login', company: p[2], empId: p[0], secret: ST_.PW });
    if (!c.ok || c.data.status !== 'ok') return 'pwLogin:' + (c.error || '');
    tokens[p[0]] = c.data.token;
    return 'ok';
  };
  const lr = P.map(loginFlow);
  ok(lr.every(function (x) { return x === 'ok'; }), '9개사 12명 최초 로그인 → 비밀번호 설정 → 재로그인', lr.join(','));
  ok(call({ action: 'login', company: '상상인증권', empId: 'T0001', secret: ST_.PW }).error === '선택한 그룹사와 사번 정보가 일치하지 않습니다.', '그룹사 불일치 거부');
  ok(String(call({ action: 'login', company: '상상인', empId: 'T0001', secret: '800101' }).error).indexOf('비밀번호가 일치하지') >= 0, '비밀번호 설정 후 생년월일 로그인 거부');

  // 4) 대시보드 · 문항
  const d1 = call({ action: 'dashboard', token: tokens.T0001 }).data;
  const ids = d1.map(function (x) { return x.session.id; });
  ok(ids.indexOf(ST_.C) >= 0 && ids.indexOf(ST_.L) >= 0, 'T0001 대시보드: 테스트 조직문화+리더십 노출');
  ok(ids.indexOf('C2027') < 0 && ids.indexOf('L2027') < 0, '기간 전 운영 세션은 미노출');
  const lead = d1.filter(function (x) { return x.session.id === ST_.L; })[0];
  ok(lead && lead.targets.length === 1 && lead.targets[0].relation === '본인', 'T0001 다면 대상: 본인 1건');
  const d2 = call({ action: 'dashboard', token: tokens.T0008 }).data.map(function (x) { return x.session.id; });
  ok(d2.length === 1 && d2[0] === ST_.C, 'T0008(다면 미배정): 조직문화만 노출');
  const mitech = call({ action: 'getSession', token: tokens.T0010, sessionId: ST_.L }).data;
  ok(mitech.questions.length === 31 && mitech.questions[9].text.indexOf('Winning Rules') >= 0, '엠아이텍 직원도 그룹 통일 리더십 31문항');

  // 5) 제출
  const fill = function (s, seed) {
    const a = {};
    s.questions.forEach(function (q, i) { a[q.id] = q.type === 'text' ? '테스트 서술 응답 ' + (i + 1) : ((i + seed) % 6) + 1; });
    return a;
  };
  const cs = call({ action: 'getSession', token: tokens.T0001, sessionId: ST_.C }).data;
  const part = fill(cs, 0); delete part.q44;
  ok(String(call({ action: 'submit', token: tokens.T0001, sessionId: ST_.C, answers: part }).error).indexOf('모든 문항에 응답') >= 0, '미응답 1문항 → 제출 거부');
  const doneC = ['T0001', 'T0002', 'T0003', 'T0005', 'T0007', 'T0009', 'T0011'];
  const rc = doneC.map(function (id, k) { return call({ action: 'submit', token: tokens[id], sessionId: ST_.C, answers: fill(cs, k) }).ok; });
  ok(rc.every(Boolean), '조직문화 7명 제출(7/12)');
  ok(String(call({ action: 'submit', token: tokens.T0001, sessionId: ST_.C, answers: fill(cs, 0) }).error).indexOf('이미 제출') >= 0, '중복 제출 거부');
  const ls = call({ action: 'getSession', token: tokens.T0002, sessionId: ST_.L }).data;
  const subL = [
    ['T0001', 'T0001', '본인'], ['T0002', 'T0001', '구성원'], ['T0003', 'T0001', '동료'], ['T0007', 'T0001', '상사'], ['T0010', 'T0009', '구성원'],
  ].map(function (x, k) { return call({ action: 'submit', token: tokens[x[0]], sessionId: ST_.L, targetEmpId: x[1], relation: x[2], answers: fill(ls, k) }).ok; });
  ok(subL.every(Boolean), '리더십 5건 제출(본인·구성원·동료·상사, 엠아이텍 구성원)');
  ok(String(call({ action: 'submit', token: tokens.T0002, sessionId: ST_.L, targetEmpId: 'T0009', relation: '구성원', answers: fill(ls, 0) }).error).indexOf('배정') >= 0, '배정되지 않은 피진단자 제출 거부');
  const dl = call({ action: 'dashboard', token: tokens.T0001 }).data;
  ok(dl.filter(function (x) { return x.session.id === ST_.C; })[0].general.submitted, '제출 후 대시보드 참여 완료 표시');

  // 6) 권한 · 결과
  ok(call({ action: 'exportResults', token: tokens.T0001, sessionId: ST_.C }).code === 'AUTH', '임직원 토큰으로 결과 조회 불가');
  const sub = submissions_(ST_.C);
  ok(sub.length === 7 && sub.every(function (r) { return !r.answers; }), '참여 현황: 제출 7건(응답 내용 없음)');
  const ex = resultsFor_(ST_.L);
  ok(ex.length === 5 && ex.every(function (r) { return Object.keys(r.answers).length === 31 && !r.employeeInfo['생년월일']; }), '리더십 결과 5건 · 31문항 · 생년월일 미포함');
  const exC = resultsFor_(ST_.C);
  ok(exC.every(function (r) { return Object.keys(r.answers).length === 44 && typeof r.answers.q1 === 'number'; }), '조직문화 결과 44문항 · 점수 숫자형');

  // 7) 잠금 · 초기화
  for (let i = 0; i < 5; i++) call({ action: 'login', company: '메디카코리아', empId: 'T0012', secret: 'Wrong0000x' });
  ok(String(call({ action: 'login', company: '메디카코리아', empId: 'T0012', secret: ST_.PW }).error).indexOf('제한') >= 0, '5회 실패 → 10분 잠금');
  resetPassword_(admin, 'T0012');
  const re = call({ action: 'login', company: '메디카코리아', empId: 'T0012', secret: '891212' });
  ok(re.ok && re.data.status === 'needPassword', '관리자 초기화 → 생년월일로 재시작');

  out.unshift('Voice to Value 운영 검증: ' + pass + ' 통과 / ' + fail + ' 실패  (' + now_() + ')');
  Logger.log(out.join('\n'));
  return out.join('\n');
}

/** 테스트 세션·더미 배정·더미 응답·더미 계정을 지웁니다. 운영 데이터(T로 시작하지 않는 사번, TC27·TL27 외 세션)는 건드리지 않습니다. */
function cleanSelfTest() {
  const isTestSess = function (v) { return v === ST_.C || v === ST_.L; };
  const isTestEmp = function (v) { return /^T\d{4}$/.test(String(v)); };
  const sweep = function (name, pred) {
    const sh = sheet_(name);
    const vals = sh.getDataRange().getValues();
    const head = vals[0];
    for (let i = vals.length - 1; i >= 1; i--) {
      const o = {};
      head.forEach(function (h, j) { o[h] = String(vals[i][j]); });
      if (pred(o)) sh.deleteRow(i + 1);
    }
  };
  sweep('sessions', function (o) { return isTestSess(o.id); });
  sweep('assignments', function (o) { return isTestSess(o.sessionId); });
  sweep('results', function (o) { return isTestSess(o.sessionId); });
  sweep('accounts', function (o) { return isTestEmp(o['사번']); });
  Logger.log('테스트 데이터를 지웠습니다.');
}

/**
 * '27 분석 화면 확인용 더미 응답(사번 DM27로 시작)을 C2027·L2027에서 지웁니다.
 * 실제 '27 진단을 열기 전에 편집기에서 한 번 실행하세요. 실제 임직원 응답은 건드리지 않습니다.
 */
function cleanDummy27() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = sheet_('results');
    const vals = sh.getDataRange().getValues();
    const head = vals[0];
    const si = head.indexOf('sessionId'), ei = head.indexOf('empId');
    const keep = vals.slice(1).filter(function (r) {
      return !((r[si] === 'C2027' || r[si] === 'L2027') && /^DM27\d{4}$/.test(String(r[ei])));
    });
    const removed = vals.length - 1 - keep.length;
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, head.length).clearContent();
    if (keep.length) sh.getRange(2, 1, keep.length, head.length).setNumberFormat('@').setValues(keep);
    Logger.log('더미 응답 ' + removed + '건을 지웠습니다. 남은 응답 ' + keep.length + '건.');
  } finally {
    lock.releaseLock();
  }
}
