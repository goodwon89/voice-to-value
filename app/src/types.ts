export type QuestionType = 'score' | 'choice' | 'text';

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  options?: string[];
  /** 구분(예: 방향성, 디레일러) */
  area?: string;
  /** 측정요소 */
  factor?: string;
  /** 해석 방향(정방향·부정 동기 등) */
  direction?: string;
}

export interface SectionHeader {
  startIndex: number;
  title: string;
  subtitle?: string;
  questionIndices?: number[];
}

export interface SurveySession {
  id: string;
  title: string;
  description: string;
  guidanceText?: string;
  type: string; // 조직문화 | 리더십 등
  surveyType: '일반' | '다면';
  startDate: string; // YYYY-MM-DD (KST)
  endDate: string;
  createdAt: string;
  questions: Question[];
  sectionHeaders?: SectionHeader[];
}

/** 진단 배정 1행 (기존 16열 + 생년월일 + sessionId) */
export interface Assignment {
  sessionId: string;
  사번: string;
  이름: string;
  그룹사명?: string;
  '본부(실)'?: string;
  팀?: string;
  직위?: string;
  직책?: string;
  입사일?: string;
  직군?: string;
  한국나이?: string;
  성별?: string;
  고용형태?: string;
  생년월일?: string; // YYMMDD
  '진단 구분': '일반' | '다면';
  '피진단자와의 관계'?: string;
  '피진단자 성명'?: string;
  '피진단자 사번'?: string;
}

export interface SurveyResult {
  timestamp: string;
  sessionId: string;
  empId: string;
  name: string;
  targetEmpId?: string;
  targetEmpName?: string;
  relation?: string;
  employeeInfo?: Record<string, string>;
  answers: Record<string, string | number>;
  /** 응답 시작(서약 완료) 시각 */
  startedAt?: string;
}

/** 참여 현황 화면용(응답 내용 없이 제출 여부만) */
export interface SubmissionKey {
  empId: string;
  targetEmpId?: string;
  relation?: string;
  timestamp: string;
}

export interface UserProfile {
  empId: string;
  name: string;
  company: string;
}

export type LoginResult =
  | { status: 'ok'; token: string; role: 'user'; profile: UserProfile }
  | { status: 'ok'; token: string; role: 'admin'; adminId: string }
  | { status: 'needPassword'; setupToken: string; profile: UserProfile };

export interface DashboardItem {
  session: Omit<SurveySession, 'questions' | 'sectionHeaders'>;
  /** 일반: targets 비어 있음 */
  general?: { submitted: boolean };
  targets?: { empId: string; name: string; relation: string; position?: string; submitted: boolean }[];
}

export const ADMIN_IDS = ['ssiadmin', 'hr_master'];

export const GROUP_COMPANIES = [
  '상상인',
  '상상인증권',
  '상상인저축은행',
  '상상인플러스저축은행',
  '상상인선박기계',
  '시너지이노베이션',
  '엠아이텍',
  '바스노바',
  '메디카코리아',
].sort();

export const RELATIONS = ['본인', '상사', '동료', '구성원'];

export const SCORE_LABEL_MAP: Record<number, string> = {
  1: '전혀 그렇지 않다',
  2: '그렇지 않다',
  3: '다소 그렇지 않다',
  4: '다소 그렇다',
  5: '그렇다',
  6: '매우 그렇다',
};
