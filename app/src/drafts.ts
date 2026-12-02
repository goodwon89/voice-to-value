// 응답 임시저장 — 이 브라우저에만 저장, 제출하거나 [로그아웃]하면 지움, 14일 지나면 자동 삭제
const PREFIX = 'v2v-draft:';
const TTL = 14 * 86400000;

export interface Draft {
  answers: Record<string, string | number>;
  startedAt: string;
  savedAt: number;
}

export const draftKey = (empId: string, sessionId: string, targetEmpId?: string, relation?: string) =>
  `${PREFIX}${empId}:${sessionId}:${targetEmpId || '-'}:${relation || '-'}`;

export function loadDraft(key: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) || 'null') as Draft | null;
    if (!d || Date.now() - d.savedAt > TTL) { localStorage.removeItem(key); return null; }
    return d;
  } catch { return null; }
}

export function saveDraft(key: string, d: Omit<Draft, 'savedAt'>) {
  try { localStorage.setItem(key, JSON.stringify({ ...d, savedAt: Date.now() })); } catch { /* 저장 공간 부족 등 */ }
}

export function clearDraft(key: string) {
  try { localStorage.removeItem(key); } catch { /* noop */ }
}

/** 로그아웃 시: 해당 사번의 임시저장 모두 삭제 (공용 PC 대비) */
export function clearDraftsFor(empId: string) {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(`${PREFIX}${empId}:`)).forEach((k) => localStorage.removeItem(k));
  } catch { /* noop */ }
}

/** 오래된 임시저장 정리 */
export function sweepDrafts() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => loadDraft(k));
  } catch { /* noop */ }
}
