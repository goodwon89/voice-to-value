import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { api, auth, IS_PREVIEW } from './api';
import type { Assignment, LoginResult, SurveySession } from './types';
import { Icon, LoadBar, useUI, todayKST } from './ui';
import { clearDraftsFor, sweepDrafts } from './drafts';
import Login from './views/Login';
import Dashboard, { type StartTarget } from './views/Dashboard';
import Survey from './views/Survey';
const AdminHome = lazy(() => import('./views/admin/AdminHome'));
const SessionEdit = lazy(() => import('./views/admin/SessionEdit'));
const SessionResults = lazy(() => import('./views/admin/SessionResults'));
const Analysis = lazy(() => import('./views/admin/Analysis'));

type View =
  | { name: 'login' }
  | { name: 'dashboard' }
  | { name: 'survey'; sessionId: string; target: StartTarget | null }
  | { name: 'success' }
  | { name: 'admin' }
  | { name: 'edit'; session: SurveySession }
  | { name: 'results'; session: SurveySession }
  | { name: 'analysis' };

const THEME_KEY = 'v2v-theme';

const PRIVACY = [
  '1. 수집 항목: 사번, 이름, 소속(그룹사·본부·팀), 직위·직책, 입사일, 직군, 나이, 성별, 고용형태, 생년월일(최초 본인 확인용), 비밀번호(복원 불가능한 암호화 값으로만 저장), 진단 응답',
  '2. 이용 목적: 조직문화·리더십 진단 운영, 참여 현황 관리, 결과의 통계 분석',
  '3. 공개 범위: 개별 응답은 인재경영실 담당자만 열람하며, 결과는 집단 단위 통계로만 보고합니다.',
  '4. 보유 기간: 진단 종료일로부터 3년(연도별 추이 분석 목적). 기간이 지나면 지체 없이 파기하며, 생년월일과 비밀번호는 퇴사 또는 진단 대상 제외 시 함께 삭제합니다.',
].join('\n\n');

function ThemeButton() {
  const [dark, setDark] = useState(() => {
    const t = document.documentElement.getAttribute('data-theme');
    return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* noop */ }
    setDark(!dark);
  };
  const label = dark ? '라이트 모드' : '다크 모드';
  return <button className="icon-btn" onClick={toggle} aria-label={label} title={label}><Icon name={dark ? 'sun' : 'moon'} /></button>;
}

const SCREEN_TITLES: Record<View['name'], string> = {
  login: '로그인', dashboard: '내 진단', survey: '진단 참여', success: '제출 완료', admin: '관리자', edit: '진단 상세 설정', results: '참여 현황', analysis: '진단 분석',
};

export default function App() {
  const ui = useUI();
  const [who, setWho] = useState(auth.get());
  const [view, setView] = useState<View>(() => (who ? (who.role === 'admin' ? { name: 'admin' } : { name: 'dashboard' }) : { name: 'login' }));
  const [sessions, setSessions] = useState<SurveySession[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => { document.title = `${SCREEN_TITLES[view.name]} · Voice to Value`; window.scrollTo(0, 0); }, [view]);

  useEffect(() => { sweepDrafts(); }, []);

  const logout = useCallback(async () => {
    const cur = auth.get();
    if (cur?.empId) clearDraftsFor(cur.empId); // 직접 로그아웃하면 임시저장도 지움(공용 PC 대비)
    await api.logout();
    auth.clear();
    setWho(null);
    setSessions([]); setAssignments([]);
    setView({ name: 'login' });
  }, []);

  const authLost = useCallback(async () => {
    auth.clear();
    setWho(null);
    await ui.alert('다시 로그인해 주세요', '로그인이 만료되었습니다. 다시 로그인해 주세요.');
    setView({ name: 'login' });
  }, [ui]);

  const loadAdmin = useCallback(async (notify = false) => {
    setSyncing(true);
    try {
      const d = await api.adminLoad();
      setSessions(d.sessions); setAssignments(d.assignments);
      if (notify) ui.toast('최신 내용으로 새로 고쳤습니다.');
    } catch (e) {
      if ((e as { code?: string }).code === 'AUTH') authLost();
      else ui.alert('불러오기 오류', `데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.\n(${(e as Error).message})`);
    } finally { setSyncing(false); }
  }, [ui, authLost]);

  useEffect(() => { if (who?.role === 'admin') loadAdmin(); }, [who, loadAdmin]);

  const onLoggedIn = (r: Extract<LoginResult, { status: 'ok' }>) => {
    const w = auth.get();
    setWho(w);
    setView(r.role === 'admin' ? { name: 'admin' } : { name: 'dashboard' });
  };

  const resetAll = async () => {
    const ok = await ui.confirm({
      title: '전체 데이터 초기화 실행',
      message: '모든 진단 세션, 대상자 명단, 제출 결과, 임직원 비밀번호를 지웁니다.\n되돌릴 수 없습니다. 먼저 결과 엑셀을 내려받아 두세요.',
      confirmText: '전체 초기화', cancelText: '취소', danger: true, typeToConfirm: '전체 초기화',
    });
    if (!ok) return;
    try { await api.resetAll('전체 초기화'); await loadAdmin(); ui.alert('초기화 완료', '전체 데이터를 지웠습니다.'); }
    catch (e) { ui.alert('초기화 오류', `초기화 과정 중 오류가 발생했습니다: ${(e as Error).message}`); }
  };

  const newSession = (): SurveySession => {
    const t = todayKST();
    const end = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    return { id: 'S' + Math.random().toString(36).substring(2, 8).toUpperCase(), title: '', description: '', guidanceText: '', type: '조직문화', surveyType: '일반', startDate: t, endDate: end, createdAt: '', questions: [], sectionHeaders: [] };
  };

  if (view.name === 'login') return <><a className="skip" href="#main">본문 바로가기</a><Login onLoggedIn={onLoggedIn} /></>;

  const isAdmin = who?.role === 'admin';
  const adminViews = ['admin', 'edit', 'results'];

  return (
    <>
      <a className="skip" href="#main">본문 바로가기</a>
      {IS_PREVIEW && <div className="preview-strip">미리보기 모드 · 데이터는 이 브라우저에만 저장됩니다</div>}
      <LoadBar on={syncing} />
      <header className="hdr">
        <div className="wrap hdr-in">
          <a className="brand" href="./" onClick={(e) => { e.preventDefault(); setView(isAdmin ? { name: 'admin' } : { name: 'dashboard' }); }}>
            <b>Voice <i>to</i> Value</b><span>상상인그룹 진단 플랫폼</span>
          </a>
          <nav className="nav" aria-label="주 메뉴">
            {isAdmin ? (
              <>
                <a href="#" aria-current={adminViews.includes(view.name) ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setView({ name: 'admin' }); }}>진단 관리</a>
                <a href="#" aria-current={view.name === 'analysis' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setView({ name: 'analysis' }); }}>진단 분석</a>
              </>
            ) : (
              <a href="#" aria-current={view.name === 'dashboard' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); if (view.name !== 'survey') setView({ name: 'dashboard' }); }}>내 진단</a>
            )}
          </nav>
          <div className="hdr-tools">
            {isAdmin && (
              <>
                <span className="chip acc hide-sm"><Icon name="shield" className="icon sm" />관리자</span>
                <button className="icon-btn" onClick={() => loadAdmin(true)} disabled={syncing} aria-label="새로고침" title="새로고침"><Icon name="refresh" /></button>
              </>
            )}
            {!isAdmin && who?.name && <span className="small faint hide-sm">{who.name} 님</span>}
            <ThemeButton />
            <button className="icon-btn" onClick={logout} aria-label="로그아웃" title="로그아웃"><Icon name="logout" /></button>
          </div>
        </div>
      </header>

      <main id="main" className="wrap" tabIndex={-1}>
        <Suspense fallback={<div className="empty">불러오는 중…</div>}>
        {view.name === 'dashboard' && who && (
          <Dashboard name={who.name || ''} onAuthLost={authLost} onStart={(sessionId, target) => setView({ name: 'survey', sessionId, target })} />
        )}
        {view.name === 'survey' && who && (
          <Survey sessionId={view.sessionId} target={view.target} me={{ empId: who.empId || '', name: who.name || '' }}
            onBack={() => setView({ name: 'dashboard' })} onDone={() => setView({ name: 'success' })} onAuthLost={authLost} />
        )}
        {view.name === 'success' && (
          <div className="done card pad-lg stack s24">
            <div className="ok-mark"><Icon name="checkCircle" /></div>
            <div className="stack s8">
              <h1>수고하셨습니다.</h1>
              <p className="muted">{who?.name || '임직원'} 님의 진단 결과가<br />안전하게 전송되었습니다.</p>
            </div>
            <div className="btns stack-sm" style={{ justifyContent: 'center' }}>
              <button className="btn" onClick={() => setView({ name: 'dashboard' })}><Icon name="back" className="icon sm" />대시보드로 돌아가기</button>
              <button className="btn line" onClick={logout}>기기에서 로그아웃</button>
            </div>
          </div>
        )}
        {view.name === 'admin' && (
          <>
            <div className="page-head">
              <span className="label">관리자</span>
              <h1>진단 관리</h1>
            </div>
            <AdminHome sessions={sessions} assignments={assignments} setSessions={setSessions} setAssignments={setAssignments}
              onEdit={(s) => setView({ name: 'edit', session: s })} onNew={() => setView({ name: 'edit', session: newSession() })}
              onResults={(s) => setView({ name: 'results', session: s })} onResetAll={resetAll} onAnalysis={() => setView({ name: 'analysis' })} />
          </>
        )}
        {view.name === 'edit' && (
          <SessionEdit initial={view.session} sessions={sessions} onBack={() => setView({ name: 'admin' })}
            onSaved={(list) => { setSessions(list); setView({ name: 'admin' }); }} />
        )}
        {view.name === 'results' && (
          <SessionResults session={view.session} assignments={assignments} setAssignments={setAssignments} onBack={() => setView({ name: 'admin' })} />
        )}
        {view.name === 'analysis' && (
          <>
            <div className="page-head">
              <span className="label">관리자 · 대외비</span>
              <h1>진단 분석</h1>
            </div>
            <Analysis sessions={sessions} assignments={assignments} setSessions={setSessions} />
          </>
        )}
        </Suspense>
      </main>

      <footer className="no-print">
        <div className="wrap">
          <span>배움은 생존을 위한 가장 공격적인 투자다</span>
          <span>문의 · 인재경영실 · <a href="#" onClick={(e) => { e.preventDefault(); ui.alert('개인정보 수집·이용 안내', PRIVACY); }}>개인정보 수집·이용 안내</a> · © 2027 상상인그룹 인재경영실</span>
        </div>
      </footer>
    </>
  );
}
