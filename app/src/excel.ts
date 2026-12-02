import * as XLSX from 'xlsx';
import type { Assignment, Question, SurveyResult, SurveySession } from './types';

const stamp = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    .formatToParts(new Date())
    .reduce<Record<string, string>>((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.year}${p.month}${p.day}_${p.hour}${p.minute}${p.second}`;
};

function write(rows: Record<string, unknown>[], sheet: string, file: string, textCols: string[] = []) {
  const ws = XLSX.utils.json_to_sheet(rows);
  // 사번·생년월일 등은 텍스트로 (앞자리 0 보존)
  if (rows.length && textCols.length) {
    const head = Object.keys(rows[0]);
    const range = XLSX.utils.decode_range(ws['!ref'] as string);
    textCols.forEach((c) => {
      const ci = head.indexOf(c);
      if (ci < 0) return;
      for (let r = range.s.r; r <= range.e.r; r++) {
        const ref = XLSX.utils.encode_cell({ r, c: ci });
        if (ws[ref]) { ws[ref].t = 's'; ws[ref].z = '@'; ws[ref].v = String(ws[ref].v); }
      }
    });
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  XLSX.writeFile(wb, file);
}

async function readFirstSheet(file: File): Promise<Record<string, unknown>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { defval: '', raw: false });
}

/* ---------- 대상자 명단 ---------- */
export const ASSIGN_COLS = ['그룹사명', '사번', '이름', '본부(실)', '팀', '직위', '직책', '입사일', '직군', '한국나이', '성별', '고용형태', '생년월일', '진단 구분', '피진단자와의 관계', '피진단자 성명', '피진단자 사번'] as const;

export function downloadEmployeeTemplate() {
  write([
    { 그룹사명: '상상인', 사번: '2026001', 이름: '홍길동', '본부(실)': '경영지원본부', 팀: '인사팀', 직위: '과장', 직책: '팀장', 입사일: '2015-03-01', 직군: '경영지원', 한국나이: '35', 성별: '남', 고용형태: '정규직', 생년월일: '900115', '진단 구분': '일반', '피진단자와의 관계': '', '피진단자 성명': '', '피진단자 사번': '' },
    { 그룹사명: '상상인', 사번: '2026002', 이름: '이순신', '본부(실)': '경영지원본부', 팀: '인사팀', 직위: '과장', 직책: '팀장', 입사일: '2016-04-01', 직군: '경영지원', 한국나이: '36', 성별: '남', 고용형태: '정규직', 생년월일: '890402', '진단 구분': '다면', '피진단자와의 관계': '동료', '피진단자 성명': '홍길동', '피진단자 사번': '2026001' },
  ], 'Employees', 'employee_template.xlsx', ['사번', '생년월일', '피진단자 사번']);
}

export const normBirth = (v: unknown) => {
  const d = String(v ?? '').replace(/[^0-9]/g, '');
  if (d.length === 8) return d.slice(2);
  if (d.length === 5) return '0' + d;
  return d;
};

export type ParsedAssignments = { ok: true; rows: Partial<Assignment>[]; people: number } | { ok: false; message: string };

/** 기존 플랫폼의 업로드 규칙(필수값 검사·다면 사번 자동 보정)을 그대로 적용 + 생년월일 확인 */
export async function parseAssignments(file: File, known: Assignment[]): Promise<ParsedAssignments> {
  const data = await readFirstSheet(file);
  const out: Partial<Assignment>[] = [];
  const s = (v: unknown) => String(v ?? '').trim();
  let rowNum = 1;
  for (const item of data) {
    rowNum++;
    const id = s(item['사번'] ?? item['no'] ?? item['ID'] ?? item['id']).toUpperCase();
    const name = s(item['이름'] ?? item['Name'] ?? item['name']);
    if (!id || !name) continue;
    const surveyType = (s(item['진단 구분']) || '일반') as '일반' | '다면';
    const relation = s(item['피진단자와의 관계']).replace(/^부하$/, '구성원');
    const targetName = s(item['피진단자 성명']);
    let targetId = s(item['피진단자 사번']).toUpperCase();

    if (surveyType === '다면' && targetId === id && targetName && targetName !== name) {
      // 관리자가 평가자 본인 사번을 피진단자 사번에 넣은 경우 자동 보정 (기존 기능)
      const other = data.find((o) => s(o['이름'] ?? o['Name']) === targetName && s(o['사번']).toUpperCase() !== id);
      const fallback = known.find((e) => e.이름 === targetName && e.사번 !== id);
      const real = other ? s(other['사번']).toUpperCase() : fallback?.사번;
      if (real) targetId = real;
    }
    if (surveyType === '다면' && (!relation || !targetName || !targetId)) {
      return { ok: false, message: `[업로드 실패 - ${rowNum}행]\n진단 구분이 '다면'인 경우에는 '피진단자와의 관계', '피진단자 성명', '피진단자 사번'을 반드시 입력하셔야 합니다.` };
    }
    const birth = normBirth(item['생년월일']);
    if (birth.length !== 6) {
      return { ok: false, message: `[업로드 실패 - ${rowNum}행]\n'생년월일'을 6자리(예: 900115)로 입력해 주세요. 최초 로그인 확인에 사용합니다. (현재: ${s(item['생년월일']) || '빈칸'})` };
    }
    out.push({
      사번: id, 이름: name, 그룹사명: s(item['그룹사명']), '본부(실)': s(item['본부(실)']), 팀: s(item['팀']), 직위: s(item['직위']), 직책: s(item['직책']),
      입사일: s(item['입사일']), 직군: s(item['직군']), 한국나이: s(item['한국나이']), 성별: s(item['성별']), 고용형태: s(item['고용형태']), 생년월일: birth,
      '진단 구분': surveyType, '피진단자와의 관계': relation, '피진단자 성명': targetName, '피진단자 사번': targetId,
    });
  }
  if (!out.length) return { ok: false, message: '엑셀 파일 형식이 올바르지 않거나 유효한 데이터가 없습니다.' };
  return { ok: true, rows: out, people: new Set(out.map((r) => r.사번)).size };
}

/* ---------- 문항 ---------- */
export function downloadQuestionTemplate() {
  write([
    { ID: 'q1', Type: 'score', Text: '예시 문항입니다.', Options: '' },
    { ID: 'q2', Type: 'choice', Text: '선택형 문항입니다.', Options: '매우 그렇다, 그렇다, 보통이다, 그렇지 않다, 매우 그렇지 않다' },
    { ID: 'q3', Type: 'text', Text: '주관식 문항입니다 (자유 의견).', Options: '' },
  ], 'Questions', 'question_template.xlsx');
}

export async function parseQuestions(file: File): Promise<Question[]> {
  const data = await readFirstSheet(file);
  return data.map((item, idx) => {
    const t = String(item['Type'] ?? item['type'] ?? '').toLowerCase();
    const type = (['score', 'choice', 'text'].includes(t) ? t : 'text') as Question['type'];
    const opts = String(item['Options'] ?? item['options'] ?? '').trim();
    return {
      id: String(item['ID'] || item['id'] || `q${idx + 1}`),
      type,
      text: String(item['Text'] || item['text'] || '문항 내용이 없습니다.'),
      options: opts ? opts.split(',').map((o) => o.trim()) : undefined,
    };
  });
}

/* ---------- 결과 · 미참여자 ---------- */
const BASE_INFO = ['그룹사명', '본부(실)', '팀', '직위', '직책', '성별', '고용형태', '한국나이', '직군', '입사일'];

export function exportResults(session: SurveySession, results: SurveyResult[]) {
  const multi = session.surveyType === '다면';
  const rows = results.map((r) => {
    const info = r.employeeInfo || {};
    const row: Record<string, unknown> = { 제출일시: new Date(r.timestamp).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }), 사번: r.empId, 이름: r.name };
    BASE_INFO.forEach((k) => (row[k] = info[k] || ''));
    if (multi) {
      row['진단 구분'] = '다면';
      row['피진단자 사번'] = r.targetEmpId || '';
      row['피진단자 성명'] = r.targetEmpName || '';
      row['피진단자와의 관계'] = r.relation || '';
    } else row['진단 구분'] = '일반';
    session.questions.forEach((q) => (row[q.id] = r.answers[q.id] ?? ''));
    return row;
  });
  write(rows, 'Results', `${session.title}_참여결과_${stamp()}.xlsx`, ['사번', '피진단자 사번']);
}

export function exportIncomplete(session: SurveySession, list: Assignment[]) {
  const multi = session.surveyType === '다면';
  const rows = list.map((e) => {
    const row: Record<string, unknown> = { 사번: e.사번, 이름: e.이름 };
    BASE_INFO.forEach((k) => (row[k] = (e as unknown as Record<string, string>)[k] || ''));
    if (multi) {
      row['진단 구분'] = '다면';
      row['피진단자 사번'] = e['피진단자 사번'] || '';
      row['피진단자 성명'] = e['피진단자 성명'] || '';
      row['피진단자와의 관계'] = e['피진단자와의 관계'] || '';
    } else row['진단 구분'] = '일반';
    return row;
  });
  write(rows, 'Incomplete', `${session.title}_미참여자명단_${stamp()}.xlsx`, ['사번', '피진단자 사번']);
}
