/**
 * Voice to Value — 상상인그룹 진단 플랫폼 API (Google Apps Script 웹 앱)
 *
 * 시트 탭(최초 setup() 실행 시 자동 생성)
 *   sessions     진단 세션(문항·소배너는 JSON 열)
 *   assignments  진단 배정 명단(대상자 엑셀 업로드분)
 *   accounts     임직원 비밀번호(솔트+해시만 저장)
 *   results      제출 결과(응답은 JSON 열)
 *   admins       관리자 계정(솔트+해시)
 *   log          관리자 작업 기록
 *
 * 보안 원칙
 *   - 응답 결과는 관리자 토큰으로만 조회됩니다. 임직원에게는 '제출 여부'만 돌려줍니다.
 *   - 비밀번호는 평문으로 저장하지 않습니다.
 *   - 로그인 5회 실패 시 10분 잠금.
 */

const TZ = 'Asia/Seoul';
const RELATIONS_ = ['본인', '상사', '동료', '구성원'];
const TOKEN_TTL = 21600; // 6시간(CacheService 최대치)
const HASH_ROUNDS = 300;
const MAX_FAIL = 5;
const LOCK_MINUTES = 10;

const SHEETS = {
  sessions: ['id', 'title', 'description', 'guidanceText', 'type', 'surveyType', 'startDate', 'endDate', 'createdAt', 'questions', 'sectionHeaders'],
  assignments: ['sessionId', '사번', '이름', '그룹사명', '본부(실)', '팀', '직위', '직책', '입사일', '직군', '한국나이', '성별', '고용형태', '생년월일', '진단 구분', '피진단자와의 관계', '피진단자 성명', '피진단자 사번'],
  accounts: ['사번', 'salt', 'hash', 'updatedAt', 'failCount', 'lockedUntil'],
  results: ['resultId', 'timestamp', 'sessionId', 'empId', 'name', 'targetEmpId', 'targetEmpName', 'relation', 'employeeInfo', 'answers', 'startedAt'],
  admins: ['adminId', 'salt', 'hash', 'failCount', 'lockedUntil'],
  log: ['timestamp', 'actor', 'action', 'detail'],
  snapshots: ['id', 'createdAt', 'adminId', 'label', 'part', 'data'],
};

/* =========================================================
 * 1. 최초 설정 — 편집기에서 한 번 실행
 * ========================================================= */

/** 시트 탭을 만들고 머리글을 넣습니다. 여러 번 실행해도 안전합니다. */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    } else {
      ensureHeader_(name);
    }
    // 사번·생년월일이 숫자로 바뀌어 앞자리 0이 사라지지 않도록 전체를 텍스트 형식으로
    sh.getRange(1, 1, sh.getMaxRows(), SHEETS[name].length).setNumberFormat('@');
  });
  const def = ss.getSheetByName('Sheet1') || ss.getSheetByName('시트1');
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  Logger.log('시트 준비 완료. 스프레드시트 메뉴 [진단 플랫폼 → 관리자 비밀번호 설정]에서 관리자 비밀번호를 정해 주세요.');
}

/** 스프레드시트 상단에 '진단 플랫폼' 메뉴를 만듭니다. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('진단 플랫폼')
    .addItem('관리자 비밀번호 설정', 'promptAdminPassword')
    .addItem('시트 초기 설정(setup)', 'setup')
    .addToUi();
}

/**
 * 관리자 비밀번호 설정 — 스프레드시트 메뉴 [진단 플랫폼 → 관리자 비밀번호 설정]에서 실행.
 * 입력한 비밀번호는 해시로만 저장되고 코드·시트 어디에도 평문으로 남지 않습니다.
 */
function promptAdminPassword() {
  const ui = SpreadsheetApp.getUi();
  const idRes = ui.prompt('관리자 비밀번호 설정', '관리자 ID를 입력해 주세요. (ssiadmin 또는 hr_master)', ui.ButtonSet.OK_CANCEL);
  if (idRes.getSelectedButton() !== ui.Button.OK) return;
  const adminId = str_(idRes.getResponseText()).toLowerCase();
  if (['ssiadmin', 'hr_master'].indexOf(adminId) < 0) { ui.alert('관리자 ID는 ssiadmin 또는 hr_master만 쓸 수 있습니다.'); return; }
  const pwRes = ui.prompt('관리자 비밀번호 설정', '[' + adminId + '] 새 비밀번호를 입력해 주세요. (12자 이상)', ui.ButtonSet.OK_CANCEL);
  if (pwRes.getSelectedButton() !== ui.Button.OK) return;
  const pw = pwRes.getResponseText();
  if (!pw || pw.length < 12) { ui.alert('관리자 비밀번호는 12자 이상으로 정해 주세요. 다시 실행해 주세요.'); return; }
  saveAdmin_(adminId, pw);
  ui.alert('[' + adminId + '] 관리자 비밀번호를 저장했습니다.');
}

function saveAdmin_(adminId, password) {
  const salt = Utilities.getUuid();
  const row = [adminId, salt, hashSecret_(password, salt), '0', ''];
  const sh = sheet_('admins');
  const idx = readAll_('admins').findIndex(function (r) { return r.adminId === adminId; });
  if (idx >= 0) sh.getRange(idx + 2, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  log_(adminId, 'setAdminPassword', '');
}

/* =========================================================
 * 2. 웹 요청 진입점
 * ========================================================= */

function doGet() {
  return json_({ ok: true, service: 'voice-to-value', time: now_() });
}

function doPost(e) {
  positionCache_ = null;
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: '요청 형식이 올바르지 않습니다.' });
  }
  try {
    const fn = ROUTES[req.action];
    if (!fn) throw userError_('알 수 없는 요청입니다.');
    const data = fn(req);
    return json_({ ok: true, data: data });
  } catch (err) {
    const msg = err && err.userFacing ? err.message : '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';
    if (!(err && err.userFacing)) console.error(req.action, err && err.stack ? err.stack : err);
    return json_({ ok: false, error: msg, code: err && err.code });
  }
}

const ROUTES = {
  // 공개
  companies: function () { return companies_(); },
  login: login_,
  setPassword: setPassword_,
  // 임직원
  dashboard: function (req) { return dashboard_(auth_(req, 'user')); },
  getSession: function (req) { return getSessionForUser_(auth_(req, 'user'), req.sessionId); },
  submit: function (req) { return submit_(auth_(req, 'user'), req); },
  logout: function (req) { CacheService.getScriptCache().remove('t_' + req.token); return true; },
  // 관리자
  adminLoad: function (req) { auth_(req, 'admin'); return { sessions: listSessions_(), assignments: readAll_('assignments') }; },
  saveSession: function (req) { return saveSession_(auth_(req, 'admin'), req.session); },
  deleteSession: function (req) { return deleteSession_(auth_(req, 'admin'), req.sessionId); },
  uploadAssignments: function (req) { return uploadAssignments_(auth_(req, 'admin'), req.sessionId, req.rows); },
  deleteAssignment: function (req) { return deleteAssignment_(auth_(req, 'admin'), req); },
  submissions: function (req) { auth_(req, 'admin'); return submissions_(req.sessionId); },
  exportResults: function (req) { const a = auth_(req, 'admin'); log_(a.adminId, 'exportResults', req.sessionId); return resultsFor_(req.sessionId); },
  deleteResult: function (req) { return deleteResult_(auth_(req, 'admin'), req); },
  resetPassword: function (req) { return resetPassword_(auth_(req, 'admin'), req.empId); },
  resetAll: function (req) { return resetAll_(auth_(req, 'admin'), req.confirmText); },
  saveSnapshot: function (req) { return saveSnapshot_(auth_(req, 'admin'), req.label, req.parts); },
  listSnapshots: function (req) { auth_(req, 'admin'); return listSnapshots_(); },
  getSnapshot: function (req) { const a = auth_(req, 'admin'); log_(a.adminId, 'getSnapshot', req.id); return getSnapshot_(req.id); },
  deleteSnapshot: function (req) { return deleteSnapshot_(auth_(req, 'admin'), req.id); },
  importResults: function (req) { return importResults_(auth_(req, 'admin'), req.sessionId, req.results); },
};

/* =========================================================
 * 3. 로그인 · 비밀번호
 * ========================================================= */

function login_(req) {
  const company = str_(req.company);
  const empIdRaw = str_(req.empId);
  const secret = str_(req.secret);
  if (!empIdRaw || !secret) throw userError_('사번과 비밀번호(또는 생년월일)를 입력해 주세요.');

  // 관리자
  if (['ssiadmin', 'hr_master'].indexOf(empIdRaw.toLowerCase()) >= 0) {
    const adminId = empIdRaw.toLowerCase();
    const rows = readAll_('admins');
    const idx = rows.findIndex(function (r) { return r.adminId === adminId; });
    if (idx < 0) throw userError_('비밀번호가 일치하지 않습니다.');
    const a = rows[idx];
    checkLock_(a);
    if (hashSecret_(secret, a.salt) !== a.hash) {
      bumpFail_('admins', idx, a);
      throw userError_('비밀번호가 일치하지 않습니다.');
    }
    clearFail_('admins', idx);
    log_(adminId, 'login', '');
    return { status: 'ok', role: 'admin', adminId: adminId, token: issueToken_({ role: 'admin', adminId: adminId }) };
  }

  if (!company) throw userError_('그룹사를 선택해 주세요.');
  const empId = empIdRaw.toUpperCase();
  const mine = readAll_('assignments').filter(function (r) { return normId_(r['사번']) === empId; });
  if (!mine.length) throw userError_('등록되지 않은 사번입니다. HR 팀에 문의해주세요.');
  const myCompany = mine[0]['그룹사명'] || '상상인';
  if (myCompany !== company) throw userError_('선택한 그룹사와 사번 정보가 일치하지 않습니다.');
  const profile = { empId: empId, name: mine[0]['이름'], company: myCompany };

  const accRows = readAll_('accounts');
  const accIdx = accRows.findIndex(function (r) { return normId_(r['사번']) === empId; });
  const acc = accIdx >= 0 ? accRows[accIdx] : null;

  if (acc && acc.hash) {
    checkLock_(acc);
    if (hashSecret_(secret, acc.salt) !== acc.hash) {
      bumpFail_('accounts', accIdx, acc);
      throw userError_('비밀번호가 일치하지 않습니다. 비밀번호를 잊으셨다면 인재경영실에 초기화를 요청해 주세요.');
    }
    clearFail_('accounts', accIdx);
    return { status: 'ok', role: 'user', profile: profile, token: issueToken_({ role: 'user', empId: empId, name: profile.name, company: myCompany }) };
  }

  // 최초 로그인: 생년월일 확인
  const births = mine.map(function (r) { return normBirth_(r['생년월일']); }).filter(String);
  if (!births.length) throw userError_('생년월일 정보가 등록되어 있지 않습니다. 인재경영실에 문의해 주세요.');
  if (births.indexOf(normBirth_(secret)) < 0) {
    // 최초 로그인 실패도 잠금 대상으로 집계
    if (acc) { checkLock_(acc); bumpFail_('accounts', accIdx, acc); }
    else sheet_('accounts').appendRow([empId, '', '', now_(), '1', '']);
    throw userError_('생년월일이 일치하지 않습니다. 최초 로그인은 생년월일 6자리(예: 900115)를 입력해 주세요.');
  }
  const setupToken = Utilities.getUuid();
  CacheService.getScriptCache().put('s_' + setupToken, JSON.stringify({ empId: empId, birth: normBirth_(secret), profile: profile }), 900);
  return { status: 'needPassword', setupToken: setupToken, profile: profile };
}

function setPassword_(req) {
  const raw = CacheService.getScriptCache().get('s_' + str_(req.setupToken));
  if (!raw) throw userError_('비밀번호 설정 시간이 지났습니다. 처음부터 다시 로그인해 주세요.');
  const s = JSON.parse(raw);
  const pw = str_(req.password);
  validatePassword_(pw, s.birth);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const salt = Utilities.getUuid();
    const row = [s.empId, salt, hashSecret_(pw, salt), now_(), '0', ''];
    const rows = readAll_('accounts');
    const idx = rows.findIndex(function (r) { return normId_(r['사번']) === s.empId; });
    if (idx >= 0 && rows[idx].hash) throw userError_('이미 비밀번호가 설정되어 있습니다. 다시 로그인해 주세요.');
    if (idx >= 0) sheet_('accounts').getRange(idx + 2, 1, 1, row.length).setValues([row]);
    else sheet_('accounts').appendRow(row);
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove('s_' + req.setupToken);
  return { status: 'ok', role: 'user', profile: s.profile, token: issueToken_({ role: 'user', empId: s.empId, name: s.profile.name, company: s.profile.company }) };
}

function validatePassword_(pw, birth) {
  if (pw.length < 8) throw userError_('비밀번호는 8자 이상으로 정해 주세요.');
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) throw userError_('비밀번호에는 영문과 숫자를 함께 넣어 주세요.');
  if (birth && pw.indexOf(birth) >= 0) throw userError_('비밀번호에 생년월일을 넣을 수 없습니다.');
}

function resetPassword_(admin, empId) {
  const id = normId_(empId);
  const rows = readAll_('accounts');
  const idx = rows.findIndex(function (r) { return normId_(r['사번']) === id; });
  if (idx < 0) throw userError_('비밀번호를 설정한 기록이 없는 사번입니다.');
  sheet_('accounts').deleteRow(idx + 2);
  log_(admin.adminId, 'resetPassword', id);
  return true;
}

/* =========================================================
 * 4. 임직원 기능
 * ========================================================= */

function dashboard_(user) {
  const today = today_();
  const mine = readAll_('assignments').filter(function (r) { return normId_(r['사번']) === user.empId; });
  const subs = readAll_('results').filter(function (r) { return r.empId === user.empId; });
  return listSessions_()
    .filter(function (s) { return s.startDate <= today && s.endDate >= today; })
    .map(function (s) {
      const meta = sessionMeta_(s);
      const rows = mine.filter(function (r) { return r.sessionId === s.id; });
      if (!rows.length) return null;
      if (s.surveyType === '다면') {
        const targets = rows.filter(function (r) { return r['진단 구분'] === '다면'; }).map(function (r) {
          return {
            empId: normId_(r['피진단자 사번']),
            name: r['피진단자 성명'],
            relation: r['피진단자와의 관계'],
            position: positionOf_(r['피진단자 사번']),
            submitted: subs.some(function (x) { return x.sessionId === s.id && x.targetEmpId === normId_(r['피진단자 사번']) && x.relation === r['피진단자와의 관계']; }),
          };
        });
        return targets.length ? { session: meta, targets: targets } : null;
      }
      return { session: meta, general: { submitted: subs.some(function (x) { return x.sessionId === s.id && !x.targetEmpId; }) } };
    })
    .filter(Boolean);
}

function getSessionForUser_(user, sessionId) {
  const s = findSession_(sessionId);
  const today = today_();
  if (!s || s.startDate > today || s.endDate < today) throw userError_('현재 참여할 수 없는 진단입니다.');
  const assigned = readAll_('assignments').some(function (r) { return r.sessionId === s.id && normId_(r['사번']) === user.empId; });
  if (!assigned) throw userError_('본 진단의 진단 대상자(배정)가 아닙니다.');
  if (!s.questions || !s.questions.length) throw userError_('선택하신 진단 세션에 등록된 문항이 없습니다. 관리자에게 문의하여 문항을 업로드해 주세요.');
  return s;
}

function submit_(user, req) {
  const s = getSessionForUser_(user, req.sessionId);
  const answers = req.answers || {};
  const isMulti = s.surveyType === '다면';
  const targetEmpId = isMulti ? normId_(req.targetEmpId) : '';
  const relation = isMulti ? str_(req.relation) : '';

  // 배정 확인
  const myRows = readAll_('assignments').filter(function (r) { return r.sessionId === s.id && normId_(r['사번']) === user.empId; });
  const row = isMulti
    ? myRows.filter(function (r) { return normId_(r['피진단자 사번']) === targetEmpId && r['피진단자와의 관계'] === relation; })[0]
    : myRows[0];
  if (!row) throw userError_('본 진단의 진단 대상자(배정)가 아닙니다.');

  // 문항 검증 — 미응답 자동 채움 없음
  const clean = {};
  for (let i = 0; i < s.questions.length; i++) {
    const q = s.questions[i];
    const v = answers[q.id];
    if (v === undefined || v === null || String(v).trim() === '') {
      throw userError_('진단 제출을 위해서는 모든 문항에 응답해야 합니다.\n아직 답변하지 않은 문항이 있습니다. 모두 응답한 후 다시 시도해 주세요.');
    }
    if (q.type === 'score') {
      const n = Number(v);
      if (!(n >= 1 && n <= 6 && Math.floor(n) === n)) throw userError_('점수 응답 값이 올바르지 않습니다.');
      clean[q.id] = n;
    } else if (q.type === 'choice') {
      if ((q.options || []).indexOf(String(v)) < 0) throw userError_('선택형 응답 값이 올바르지 않습니다.');
      clean[q.id] = String(v);
    } else {
      clean[q.id] = String(v).slice(0, 500);
    }
  }

  const resultId = isMulti ? [s.id, user.empId, targetEmpId, relation].join('_') : [s.id, user.empId].join('_');
  const info = {};
  SHEETS.assignments.forEach(function (k) {
    if (['sessionId', '생년월일'].indexOf(k) >= 0) return;
    if (!isMulti && ['피진단자와의 관계', '피진단자 성명', '피진단자 사번'].indexOf(k) >= 0) return;
    if (row[k] !== '') info[k] = row[k];
  });
  info['진단 구분'] = isMulti ? '다면' : '일반';

  // 응답 시작 시각(서약 완료 시점): 형식이 맞고 지금보다 이전일 때만 저장
  let startedAt = '';
  const st = new Date(str_(req.startedAt));
  if (!isNaN(st.getTime()) && st.getTime() <= Date.now() + 60000 && Date.now() - st.getTime() < 7 * 86400000) startedAt = st.toISOString();

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureHeader_('results');
    const exists = readColumn_('results', 'resultId').indexOf(resultId) >= 0;
    if (exists) throw userError_('이미 제출이 완료된 진단입니다.');
    sheet_('results').appendRow([
      resultId, now_(), s.id, user.empId, row['이름'] || user.name,
      targetEmpId, isMulti ? row['피진단자 성명'] : '', relation,
      JSON.stringify(info), JSON.stringify(clean), startedAt,
    ]);
  } finally {
    lock.releaseLock();
  }
  return { submitted: true };
}

/* =========================================================
 * 5. 관리자 기능
 * ========================================================= */

function saveSession_(admin, session) {
  const id = str_(session && session.id);
  if (!id) throw userError_('진단 키를 입력해 주세요. (예: C2027)');
  if (!str_(session.title)) throw userError_('진단 제목을 입력해 주세요.');
  const row = [
    session.id, str_(session.title), str_(session.description), str_(session.guidanceText), str_(session.type),
    session.surveyType === '다면' ? '다면' : '일반', str_(session.startDate), str_(session.endDate),
    session.createdAt || now_(), JSON.stringify(session.questions || []), JSON.stringify(session.sectionHeaders || []),
  ];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ids = readColumn_('sessions', 'id');
    const idx = ids.indexOf(session.id);
    if (idx >= 0) sheet_('sessions').getRange(idx + 2, 1, 1, row.length).setValues([row]);
    else sheet_('sessions').appendRow(row);
  } finally {
    lock.releaseLock();
  }
  log_(admin.adminId, 'saveSession', session.id);
  return listSessions_();
}

function deleteSession_(admin, sessionId) {
  const idx = readColumn_('sessions', 'id').indexOf(sessionId);
  if (idx < 0) throw userError_('해당 진단 세션을 찾을 수 없습니다.');
  sheet_('sessions').deleteRow(idx + 2);
  log_(admin.adminId, 'deleteSession', sessionId);
  return listSessions_();
}

/** 해당 세션의 기존 배정을 모두 지우고 새 명단으로 교체 */
function uploadAssignments_(admin, sessionId, rows) {
  if (!sessionId) throw userError_('업로드하기 전에 진단 키를 먼저 선택하거나 입력해 주세요.');
  if (!rows || !rows.length) throw userError_('엑셀 파일 형식이 올바르지 않거나 유효한 데이터가 없습니다.');
  const cols = SHEETS.assignments;
  const values = rows.map(function (r) {
    return cols.map(function (k) {
      if (k === 'sessionId') return sessionId;
      if (k === '사번' || k === '피진단자 사번') return normId_(r[k]);
      if (k === '생년월일') return normBirth_(r[k]);
      return str_(r[k]);
    });
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = sheet_('assignments');
    const all = sh.getDataRange().getValues();
    const keep = all.slice(1).filter(function (r) { return String(r[0]) !== sessionId; });
    const next = keep.concat(values);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, cols.length).clearContent();
    if (next.length) {
      sh.getRange(2, 1, next.length, cols.length).setNumberFormat('@').setValues(next);
    }
  } finally {
    lock.releaseLock();
  }
  log_(admin.adminId, 'uploadAssignments', sessionId + ' / ' + values.length + '건');
  return readAll_('assignments');
}

function deleteAssignment_(admin, req) {
  const sh = sheet_('assignments');
  const rows = readAll_('assignments');
  const id = normId_(req.empId);
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.sessionId !== req.sessionId || normId_(r['사번']) !== id) continue;
    if (req.targetEmpId && (normId_(r['피진단자 사번']) !== normId_(req.targetEmpId) || r['피진단자와의 관계'] !== req.relation)) continue;
    sh.deleteRow(i + 2);
  }
  log_(admin.adminId, 'deleteAssignment', [req.sessionId, id, req.targetEmpId || '', req.relation || ''].join('/'));
  return readAll_('assignments');
}

function submissions_(sessionId) {
  return readAll_('results')
    .filter(function (r) { return r.sessionId === sessionId; })
    .map(function (r) { return { empId: r.empId, targetEmpId: r.targetEmpId || undefined, relation: r.relation || undefined, timestamp: r.timestamp }; });
}

function resultsFor_(sessionId) {
  return readAll_('results')
    .filter(function (r) { return r.sessionId === sessionId; })
    .map(function (r) {
      return {
        timestamp: r.timestamp, sessionId: r.sessionId, empId: r.empId, name: r.name,
        targetEmpId: r.targetEmpId || undefined, targetEmpName: r.targetEmpName || undefined, relation: r.relation || undefined,
        employeeInfo: parse_(r.employeeInfo, {}), answers: parse_(r.answers, {}),
        startedAt: r.startedAt || undefined,
      };
    });
}

/**
 * 지난 진단 결과 가져오기('26 예전 플랫폼 등). 화면에서 변환한 응답을 한 번에 최대 500건씩 받는다.
 * 같은 응답(세션·사번·피진단자·관계)이 이미 있으면 건너뛴다. 문항 값은 세션 문항 기준으로 다시 검사한다.
 */
function importResults_(admin, sessionId, results) {
  const s = findSession_(sessionId);
  if (!s) throw userError_('가져올 진단 세션을 먼저 만들어 주세요.');
  if (!Array.isArray(results) || !results.length) throw userError_('가져올 응답이 없습니다.');
  if (results.length > 500) throw userError_('한 번에 500건까지 가져올 수 있습니다.');
  const isMulti = s.surveyType === '다면';
  const infoKeys = SHEETS.assignments.filter(function (k) { return ['sessionId', '생년월일', '피진단자와의 관계', '피진단자 성명', '피진단자 사번'].indexOf(k) < 0; });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let added = 0, skipped = 0;
  try {
    ensureHeader_('results');
    const seen = {};
    readColumn_('results', 'resultId').forEach(function (id) { seen[id] = true; });
    const rows = [];
    results.forEach(function (r) {
      const empId = normId_(r && r.empId);
      const target = normId_(r && r.targetEmpId);
      const relation = str_(r && r.relation);
      if (!empId || (isMulti && (!target || RELATIONS_.indexOf(relation) < 0))) { skipped++; return; }
      const resultId = isMulti ? [s.id, empId, target, relation].join('_') : [s.id, empId].join('_');
      if (seen[resultId]) { skipped++; return; }
      seen[resultId] = true;
      const clean = {};
      const ans = (r && r.answers) || {};
      s.questions.forEach(function (q) {
        const v = ans[q.id];
        if (v === undefined || v === null || String(v).trim() === '') return;
        if (q.type === 'score') { const n = Number(v); if (n >= 1 && n <= 6 && Math.floor(n) === n) clean[q.id] = n; }
        else clean[q.id] = String(v).slice(0, 500);
      });
      const info = {};
      const src = (r && r.employeeInfo) || {};
      infoKeys.forEach(function (k) { if (str_(src[k])) info[k] = str_(src[k]); });
      info['진단 구분'] = isMulti ? '다면' : '일반';
      const ts = new Date(str_(r && r.timestamp));
      rows.push([
        resultId, isNaN(ts.getTime()) ? now_() : ts.toISOString(), s.id, empId, str_(r && r.name),
        isMulti ? target : '', isMulti ? str_(r && r.targetEmpName) : '', isMulti ? relation : '',
        JSON.stringify(info), JSON.stringify(clean), '',
      ]);
    });
    if (rows.length) {
      const sh = sheet_('results');
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, SHEETS.results.length).setNumberFormat('@').setValues(rows);
    }
    added = rows.length;
  } finally {
    lock.releaseLock();
  }
  log_(admin.adminId, 'importResults', sessionId + ' / ' + added + '건 추가, ' + skipped + '건 건너뜀');
  return { added: added, skipped: skipped };
}

/* ---------- 분석 스냅샷: 분석 결과(JSON)를 조각으로 나눠 저장, 보고 시점 값 고정 ---------- */
function snapSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('snapshots');
  if (!sh) {
    sh = ss.insertSheet('snapshots');
    sh.getRange(1, 1, 1, SHEETS.snapshots.length).setValues([SHEETS.snapshots]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function saveSnapshot_(admin, label, parts) {
  if (!str_(label)) throw userError_('스냅샷 이름을 입력해 주세요.');
  if (!Array.isArray(parts) || !parts.length || parts.length > 80) throw userError_('스냅샷 크기가 올바르지 않습니다.');
  parts.forEach(function (x) { if (typeof x !== 'string' || x.length > 45000) throw userError_('스냅샷 조각 크기가 올바르지 않습니다.'); });
  const id = 'SNAP' + Utilities.formatDate(new Date(), TZ, 'yyyyMMddHHmmss');
  const at = now_();
  const rows = parts.map(function (x, i) { return [id, at, admin.adminId, str_(label).slice(0, 100), i, x]; });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = snapSheet_();
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, SHEETS.snapshots.length).setNumberFormat('@').setValues(rows);
  } finally {
    lock.releaseLock();
  }
  log_(admin.adminId, 'saveSnapshot', id + ' ' + label);
  return listSnapshots_();
}

function listSnapshots_() {
  snapSheet_();
  const m = {};
  readAll_('snapshots').forEach(function (r) {
    if (!m[r.id]) m[r.id] = { id: r.id, createdAt: r.createdAt, adminId: r.adminId, label: r.label, size: 0 };
    m[r.id].size += String(r.data).length;
  });
  return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.id < b.id ? 1 : -1; });
}

function getSnapshot_(id) {
  snapSheet_();
  const rows = readAll_('snapshots').filter(function (r) { return r.id === id; });
  if (!rows.length) throw userError_('스냅샷을 찾을 수 없습니다.');
  rows.sort(function (a, b) { return Number(a.part) - Number(b.part); });
  return rows.map(function (r) { return r.data; }).join('');
}

function deleteSnapshot_(admin, id) {
  const sh = snapSheet_();
  const ids = readColumn_('snapshots', 'id');
  for (let i = ids.length - 1; i >= 0; i--) if (ids[i] === id) sh.deleteRow(i + 2);
  log_(admin.adminId, 'deleteSnapshot', id);
  return listSnapshots_();
}

function deleteResult_(admin, req) {
  const id = req.targetEmpId
    ? [req.sessionId, normId_(req.empId), normId_(req.targetEmpId), req.relation].join('_')
    : [req.sessionId, normId_(req.empId)].join('_');
  const idx = readColumn_('results', 'resultId').indexOf(id);
  if (idx < 0) throw userError_('삭제할 응답을 찾을 수 없습니다.');
  sheet_('results').deleteRow(idx + 2);
  log_(admin.adminId, 'deleteResult', id);
  return submissions_(req.sessionId);
}

function resetAll_(admin, confirmText) {
  if (confirmText !== '전체 초기화') throw userError_("확인 문구 '전체 초기화'를 정확히 입력해 주세요.");
  snapSheet_();
  ['sessions', 'assignments', 'results', 'accounts', 'snapshots'].forEach(function (n) {
    const sh = sheet_(n);
    if (sh.getLastRow() > 1) sh.deleteRows(2, sh.getLastRow() - 1);
  });
  log_(admin.adminId, 'resetAll', '');
  return true;
}

/* =========================================================
 * 6. 공통 유틸
 * ========================================================= */

function companies_() {
  const fixed = ['상상인', '상상인증권', '상상인저축은행', '상상인플러스저축은행', '상상인선박기계', '시너지이노베이션', '엠아이텍', '바스노바', '메디카코리아'];
  readColumn_('assignments', '그룹사명').forEach(function (c) { if (c && fixed.indexOf(c) < 0) fixed.push(c); });
  return fixed.sort();
}

function listSessions_() {
  return readAll_('sessions').map(function (r) {
    return {
      id: r.id, title: r.title, description: r.description, guidanceText: r.guidanceText, type: r.type,
      surveyType: r.surveyType === '다면' ? '다면' : '일반', startDate: r.startDate, endDate: r.endDate, createdAt: r.createdAt,
      questions: parse_(r.questions, []), sectionHeaders: parse_(r.sectionHeaders, []),
    };
  });
}

function findSession_(id) {
  return listSessions_().filter(function (s) { return s.id === id; })[0];
}

function sessionMeta_(s) {
  return { id: s.id, title: s.title, description: s.description, guidanceText: s.guidanceText, type: s.type, surveyType: s.surveyType, startDate: s.startDate, endDate: s.endDate, createdAt: s.createdAt };
}

let positionCache_ = null;
function positionOf_(empId) {
  if (!positionCache_) {
    positionCache_ = {};
    readAll_('assignments').forEach(function (r) { if (r['직위']) positionCache_[normId_(r['사번'])] = r['직위']; });
  }
  return positionCache_[normId_(empId)] || '';
}

function issueToken_(payload) {
  const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  CacheService.getScriptCache().put('t_' + token, JSON.stringify(payload), TOKEN_TTL);
  return token;
}

function auth_(req, role) {
  const raw = req.token && CacheService.getScriptCache().get('t_' + req.token);
  if (!raw) { const e = userError_('로그인이 만료되었습니다. 다시 로그인해 주세요.'); e.code = 'AUTH'; throw e; }
  const p = JSON.parse(raw);
  if (p.role !== role) { const e2 = userError_('권한이 없습니다.'); e2.code = 'AUTH'; throw e2; }
  return p;
}

function hashSecret_(secret, salt) {
  let h = salt + '|' + secret;
  for (let i = 0; i < HASH_ROUNDS; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  }
  return h;
}

function checkLock_(row) {
  if (row.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now()) {
    throw userError_('로그인 실패가 ' + MAX_FAIL + '회 이어져 ' + LOCK_MINUTES + '분 동안 로그인이 제한됩니다. 잠시 후 다시 시도해 주세요.');
  }
}

function bumpFail_(name, idx, row) {
  const cols = SHEETS[name];
  const n = (Number(row.failCount) || 0) + 1;
  const sh = sheet_(name);
  sh.getRange(idx + 2, cols.indexOf('failCount') + 1).setValue(String(n >= MAX_FAIL ? 0 : n));
  if (n >= MAX_FAIL) sh.getRange(idx + 2, cols.indexOf('lockedUntil') + 1).setValue(new Date(Date.now() + LOCK_MINUTES * 60000).toISOString());
}

function clearFail_(name, idx) {
  const cols = SHEETS[name];
  const sh = sheet_(name);
  sh.getRange(idx + 2, cols.indexOf('failCount') + 1).setValue('0');
  sh.getRange(idx + 2, cols.indexOf('lockedUntil') + 1).setValue('');
}

/** 열이 추가된 경우(예: results.startedAt) 기존 시트의 머리글을 보충 */
function ensureHeader_(name) {
  const sh = sheet_(name);
  const want = SHEETS[name];
  const have = sh.getRange(1, 1, 1, want.length).getValues()[0];
  for (let i = 0; i < want.length; i++) {
    if (String(have[i] || '') === '') sh.getRange(1, i + 1).setValue(want[i]);
  }
}

function sheet_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('시트 [' + name + ']가 없습니다. setup()을 먼저 실행해 주세요.');
  return sh;
}

function readAll_(name) {
  const values = sheet_(name).getDataRange().getValues();
  const head = values[0];
  return values.slice(1).map(function (r) {
    const o = {};
    head.forEach(function (h, i) { o[h] = r[i] instanceof Date ? Utilities.formatDate(r[i], TZ, 'yyyy-MM-dd') : String(r[i]); });
    return o;
  });
}

function readColumn_(name, col) {
  const sh = sheet_(name);
  const c = SHEETS[name].indexOf(col) + 1;
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, c, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); });
}

function log_(actor, action, detail) {
  try { sheet_('log').appendRow([now_(), actor, action, String(detail || '')]); } catch (e) { /* 기록 실패는 무시 */ }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function userError_(msg) { const e = new Error(msg); e.userFacing = true; return e; }
function str_(v) { return v === undefined || v === null ? '' : String(v).trim(); }
function normId_(v) { return str_(v).toUpperCase(); }
function parse_(s, fb) { try { return s ? JSON.parse(s) : fb; } catch (e) { return fb; } }
function now_() { return new Date().toISOString(); }
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }

/** 900115 · 19900115 · 1990-01-15 · 1990.01.15 → 900115 */
function normBirth_(v) {
  const d = str_(v).replace(/[^0-9]/g, '');
  if (d.length === 8) return d.slice(2);
  if (d.length === 6) return d;
  if (d.length === 5) return '0' + d; // 엑셀이 앞자리 0을 지운 2000년대생(010115 → 10115) 복원
  return d;
}
