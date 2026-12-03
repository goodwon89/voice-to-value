// 예전 플랫폼('26) 결과 엑셀 → 새 플랫폼 응답 형식 변환
// 예전 내보내기 열: 제출일시, 사번, 이름, 그룹사명, 본부(실), 팀, 직위, 직책, 성별, 고용형태, 한국나이, 직군, 입사일, 진단 구분,
//                  [피진단자 사번, 피진단자 성명, 피진단자와의 관계], sessionId, q1 … qN
import type { SurveyResult, SurveySession } from './types';

export const INFO_COLS = ['그룹사명', '본부(실)', '팀', '직위', '직책', '성별', '고용형태', '한국나이', '직군', '입사일'] as const;

/**
 * '26 엠아이텍·바스노바 문항은 핵심가치가 자사 체계(13문항, 1문항 많음)라 그룹 문항과 맞출 수 없다.
 * 핵심가치 응답은 비우고 나머지는 같은 문항 번호로 옮긴다.
 *  조직문화 45 → 44: q1–26 그대로, q27–39 제외, q40–45 → q39–44
 *  리더십   32 → 31: q1–9 그대로,  q10–22 제외, q23–32 → q22–31
 */
export const VARIANT_MAPS: Record<string, { from: number; to: number; note: string; map: (n: number) => number | null }> = {
  '45→44': { from: 45, to: 44, note: "'26 엠아이텍·바스노바 조직문화(핵심가치 13문항) — 핵심가치 응답 비움", map: (n) => (n <= 26 ? n : n <= 39 ? null : n - 1) },
  '32→31': { from: 32, to: 31, note: "'26 엠아이텍·바스노바 리더십(핵심가치 13문항) — 핵심가치 응답 비움", map: (n) => (n <= 9 ? n : n <= 22 ? null : n - 1) },
};

const s = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());

/** 엑셀 날짜 일련번호(45054) → YYYY-MM-DD */
export function excelDate(v: unknown): string {
  const t = s(v);
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return t;
}

/** '2026. 7. 1. 오후 8:17:31' → ISO(KST) */
export function koDateTime(v: unknown): string {
  const t = s(v);
  const m = t.match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*(오전|오후)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return t;
  let h = Number(m[5]);
  if (m[4] === '오후' && h < 12) h += 12;
  if (m[4] === '오전' && h === 12) h = 0;
  const p = (n: number | string) => String(n).padStart(2, '0');
  return new Date(`${m[1]}-${p(m[2])}-${p(m[3])}T${p(h)}:${m[6]}:${p(m[7] || 0)}+09:00`).toISOString();
}

export interface LegacyFileReport {
  file: string; rows: number; questionCount: number; variant: string | null; sessionIds: string[];
  skippedOtherSession: number; companies: Record<string, number>; multi: boolean;
}

/** 파일 1개의 행 → 응답. 파일 안에서 다수 sessionId와 다른 행(다른 진단에서 섞여 들어온 행)은 건너뛴다. */
export function convertLegacyRows(rows: Record<string, unknown>[], session: SurveySession, file = ''): { results: SurveyResult[]; report: LegacyFileReport } {
  const head = rows.length ? Object.keys(rows[0]) : [];
  const qCount = head.filter((h) => /^q\d+$/.test(h)).length;
  const target = session.questions.length;
  let variant: string | null = null;
  if (qCount !== target) {
    const key = `${qCount}→${target}`;
    if (!VARIANT_MAPS[key]) throw new Error(`${file}: 문항 수(${qCount})가 진단 세션(${target})과 다르고, 알려진 변환 규칙도 없습니다.`);
    variant = key;
  }
  const map = variant ? VARIANT_MAPS[variant].map : (n: number) => n;
  const counts = new Map<string, number>();
  rows.forEach((r) => counts.set(s(r.sessionId), (counts.get(s(r.sessionId)) || 0) + 1));
  const major = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const multi = head.includes('피진단자 사번');
  const companies: Record<string, number> = {};
  const results: SurveyResult[] = [];
  let skipped = 0;

  for (const r of rows) {
    if (s(r.sessionId) !== major) { skipped++; continue; }
    const empId = s(r['사번']).toUpperCase();
    if (!empId) continue;
    const info: Record<string, string> = {};
    INFO_COLS.forEach((k) => { const v = k === '입사일' ? excelDate(r[k]) : s(r[k]); if (v) info[k] = v; });
    info['진단 구분'] = multi ? '다면' : '일반';
    const answers: Record<string, string | number> = {};
    for (let n = 1; n <= qCount; n++) {
      const to = map(n);
      if (to === null) continue;
      const q = session.questions[to - 1];
      const v = r[`q${n}`];
      if (!q || v === undefined || v === null || s(v) === '') continue;
      if (q.type === 'score') { const x = Number(v); if (x >= 1 && x <= 6 && Number.isInteger(x)) answers[q.id] = x; }
      else answers[q.id] = s(v).slice(0, 500);
    }
    const co = info['그룹사명'] || '(빈 값)';
    companies[co] = (companies[co] || 0) + 1;
    results.push({
      timestamp: koDateTime(r['제출일시']), sessionId: session.id, empId, name: s(r['이름']),
      targetEmpId: multi ? s(r['피진단자 사번']).toUpperCase() || undefined : undefined,
      targetEmpName: multi ? s(r['피진단자 성명']) || undefined : undefined,
      relation: multi ? s(r['피진단자와의 관계']) || undefined : undefined,
      employeeInfo: info, answers,
    });
  }
  return { results, report: { file, rows: rows.length, questionCount: qCount, variant, sessionIds: [...counts.keys()], skippedOtherSession: skipped, companies, multi } };
}

/** 같은 응답(세션·사번·피진단자·관계)이 여러 파일에 있으면 먼저 읽은 것만 남긴다 */
export function dedupeResults(results: SurveyResult[]) {
  const seen = new Set<string>();
  const out: SurveyResult[] = [];
  let dup = 0;
  for (const r of results) {
    const k = [r.sessionId, r.empId, r.targetEmpId || '', r.relation || ''].join('_');
    if (seen.has(k)) { dup++; continue; }
    seen.add(k); out.push(r);
  }
  return { results: out, duplicates: dup };
}
