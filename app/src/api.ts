// API 클라이언트 — 운영: Apps Script 웹 앱 / 미리보기: 브라우저 안에서 같은 Code.gs 실행
import type { Assignment, DashboardItem, LoginResult, SubmissionKey, SurveyResult, SurveySession } from './types';

export interface SnapshotMeta { id: string; createdAt: string; adminId: string; label: string; size: number }

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim() || '';
export const IS_PREVIEW = !API_URL;

export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

type Body = Record<string, unknown> & { action: string };

let mockCall: ((b: Body) => Promise<{ ok: boolean; data?: unknown; error?: string; code?: string }>) | null = null;

async function call<T>(body: Body): Promise<T> {
  let res: { ok: boolean; data?: unknown; error?: string; code?: string };
  if (IS_PREVIEW) {
    if (!mockCall) mockCall = (await import('./mock/mockBackend')).mockCall;
    res = await mockCall(body);
  } else {
    let r: Response;
    try {
      // text/plain → CORS 사전 요청 없이 Apps Script로 전송
      r = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    } catch {
      throw new ApiError('네트워크 연결을 확인한 뒤 다시 시도해 주세요.');
    }
    if (!r.ok) throw new ApiError('서버 응답이 올바르지 않습니다. 잠시 후 다시 시도해 주세요.');
    res = await r.json();
  }
  if (!res.ok) throw new ApiError(res.error || '처리 중 오류가 발생했습니다.', res.code);
  return res.data as T;
}

// ---- 토큰 보관(탭을 닫으면 사라지도록 sessionStorage) ----
const TOKEN_KEY = 'v2v-token';
const store = {
  get(): { token: string; role: 'user' | 'admin'; name?: string; empId?: string; company?: string; adminId?: string } | null {
    try { return JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null'); } catch { return null; }
  },
  set(v: unknown) { try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  clear() { try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* noop */ } },
};
export const auth = store;
const token = () => store.get()?.token;

export const api = {
  companies: () => call<string[]>({ action: 'companies' }),
  login: (company: string, empId: string, secret: string) => call<LoginResult>({ action: 'login', company, empId, secret }),
  setPassword: (setupToken: string, password: string) => call<LoginResult>({ action: 'setPassword', setupToken, password }),
  logout: () => call<boolean>({ action: 'logout', token: token() }).catch(() => true),

  dashboard: () => call<DashboardItem[]>({ action: 'dashboard', token: token() }),
  getSession: (sessionId: string) => call<SurveySession>({ action: 'getSession', token: token(), sessionId }),
  submit: (p: { sessionId: string; targetEmpId?: string; relation?: string; answers: Record<string, string | number>; startedAt?: string }) =>
    call<{ submitted: true }>({ action: 'submit', token: token(), ...p }),

  adminLoad: () => call<{ sessions: SurveySession[]; assignments: Assignment[] }>({ action: 'adminLoad', token: token() }),
  saveSession: (session: SurveySession) => call<SurveySession[]>({ action: 'saveSession', token: token(), session }),
  deleteSession: (sessionId: string) => call<SurveySession[]>({ action: 'deleteSession', token: token(), sessionId }),
  uploadAssignments: (sessionId: string, rows: Partial<Assignment>[]) => call<Assignment[]>({ action: 'uploadAssignments', token: token(), sessionId, rows }),
  deleteAssignment: (p: { sessionId: string; empId: string; targetEmpId?: string; relation?: string }) =>
    call<Assignment[]>({ action: 'deleteAssignment', token: token(), ...p }),
  submissions: (sessionId: string) => call<SubmissionKey[]>({ action: 'submissions', token: token(), sessionId }),
  exportResults: (sessionId: string) => call<SurveyResult[]>({ action: 'exportResults', token: token(), sessionId }),
  deleteResult: (p: { sessionId: string; empId: string; targetEmpId?: string; relation?: string }) =>
    call<SubmissionKey[]>({ action: 'deleteResult', token: token(), ...p }),
  resetPassword: (empId: string) => call<boolean>({ action: 'resetPassword', token: token(), empId }),
  saveSnapshot: (label: string, parts: string[]) => call<SnapshotMeta[]>({ action: 'saveSnapshot', token: token(), label, parts }),
  listSnapshots: () => call<SnapshotMeta[]>({ action: 'listSnapshots', token: token() }),
  getSnapshot: (id: string) => call<string>({ action: 'getSnapshot', token: token(), id }),
  deleteSnapshot: (id: string) => call<SnapshotMeta[]>({ action: 'deleteSnapshot', token: token(), id }),
  importResults: (sessionId: string, results: SurveyResult[]) => call<{ added: number; skipped: number }>({ action: 'importResults', token: token(), sessionId, results }),
  resetAll: (confirmText: string) => call<boolean>({ action: 'resetAll', token: token(), confirmText }),
};
