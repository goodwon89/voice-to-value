import { useMemo, useState, type ChangeEvent } from 'react';
import { api, ApiError } from '../../api';
import { downloadEmployeeTemplate, parseAssignments } from '../../excel';
import type { Assignment, SurveySession } from '../../types';
import { Icon, fmtDay, useUI } from '../../ui';

interface Props {
  sessions: SurveySession[];
  assignments: Assignment[];
  setSessions: (s: SurveySession[]) => void;
  setAssignments: (a: Assignment[]) => void;
  onEdit: (s: SurveySession) => void;
  onNew: () => void;
  onResults: (s: SurveySession) => void;
}

export default function AdminHome({ sessions, assignments, setSessions, setAssignments, onEdit, onNew, onResults }: Props) {
  const ui = useUI();
  const [uploadSessionId, setUploadSessionId] = useState('');
  const [manual, setManual] = useState(false);
  const [manualId, setManualId] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [resetId, setResetId] = useState('');

  const targetKey = manual ? manualId.trim() : uploadSessionId;
  const filtered = useMemo(() => assignments.filter((a) => filter === 'all' || (filter === '__none__' ? !a.sessionId : a.sessionId === filter)), [assignments, filter]);

  const removeSession = async (s: SurveySession) => {
    const ok = await ui.confirm({
      title: '진단 세션 삭제',
      message: '정말 삭제하시겠습니까? 관련 데이터는 유지되지만 목록에서는 보이지 않게 됩니다. (운영 환경에서는 삭제보다 종료일 수정을 권장합니다)',
      confirmText: '삭제', cancelText: '취소', danger: true, typeToConfirm: s.id,
    });
    if (!ok) return;
    try { setSessions(await api.deleteSession(s.id)); ui.toast('해당 진단 세션이 성공적으로 삭제되었습니다.'); }
    catch (e) { ui.alert('오류', `삭제 중에 오류가 발생했습니다: ${(e as Error).message}`); }
  };

  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!targetKey) { ui.alert('알림', '업로드하기 전에 대상자를 참여시킬 진단 고유 키를 먼저 선택하거나 입력해 주세요.'); return; }
    const parsed = await parseAssignments(file, assignments).catch(() => null);
    if (!parsed) { ui.alert('오류', '파일 처리 중 오류가 발생했습니다.'); return; }
    if (!parsed.ok) { ui.alert('업로드 실패', parsed.message); return; }
    const prev = assignments.filter((a) => a.sessionId === targetKey).length;
    const ok = await ui.confirm({
      title: '명단 업로드 확인',
      message: `[${targetKey}] 진단의 기존 배정 ${prev}건을 지우고 새 명단 ${parsed.rows.length}건(사번 기준 ${parsed.people}명)으로 바꿉니다.\n이미 제출된 응답은 그대로 유지됩니다.`,
      confirmText: '업로드', cancelText: '취소',
    });
    if (!ok) return;
    setBusy(true);
    try {
      setAssignments(await api.uploadAssignments(targetKey, parsed.rows));
      ui.alert('업로드 성공', `${parsed.rows.length}건의 명단(사번 기준 ${parsed.people}명)이 진단 키 [${targetKey}]에 배정되어 성공적으로 저장되었습니다.`);
    } catch (err) { ui.alert('업로드 실패', err instanceof ApiError ? err.message : '명단을 저장하지 못했습니다.'); }
    finally { setBusy(false); }
  };

  const resetPw = async () => {
    const id = resetId.trim().toUpperCase();
    if (!id) return;
    const ok = await ui.confirm({ title: '비밀번호 초기화', message: `사번 ${id}의 비밀번호를 지웁니다.\n해당 임직원은 다음 로그인 때 생년월일 6자리로 들어와 비밀번호를 다시 정합니다.`, confirmText: '초기화', cancelText: '취소' });
    if (!ok) return;
    try { await api.resetPassword(id); ui.toast(`${id} 비밀번호를 초기화했습니다.`); setResetId(''); }
    catch (e) { ui.alert('초기화 실패', (e as Error).message); }
  };

  return (
    <>
      <section className="card admin-section">
        <div className="row between">
          <h2>진단 세션 관리</h2>
          <button className="btn sm" onClick={onNew}>+ 신규 진단 생성</button>
        </div>
        <div className="list">
          {sessions.map((s) => (
            <div className="list-item" key={s.id}>
              <div className="grow stack s8">
                <div className="row">
                  <span className="chip line mono">키값: {s.id}</span>
                  <span className="chip acc">{s.type}</span>
                  <span className="chip">{s.surveyType === '다면' ? '다면진단' : '일반진단'}</span>
                  <span className="small faint mono">{fmtDay(s.startDate)} ~ {fmtDay(s.endDate)}</span>
                </div>
                <b>{s.title}</b>
              </div>
              <div className="btns">
                <button className="btn sm sec2" onClick={() => onResults(s)}>참여 현황</button>
                <button className="btn sm line" onClick={() => onEdit(s)}>수정 / 문항관리</button>
                <button className="btn sm ghost" style={{ color: 'var(--bad)' }} onClick={() => removeSession(s)}>삭제</button>
              </div>
            </div>
          ))}
          {sessions.length === 0 && <div className="empty">등록된 진단이 없습니다.</div>}
        </div>
      </section>

      <section className="card admin-section">
        <div className="row between">
          <h2>진단 대상자 명단 업로드 (공통)</h2>
          <button className="btn sm line" onClick={downloadEmployeeTemplate}><Icon name="download" className="icon sm" />양식 다운로드</button>
        </div>

        <div className="grid g2" style={{ gap: 24 }}>
          <div className="stack s16">
            <p>엑셀 파일을 통해 진단 배정 명단을 대량 업로드할 수 있습니다.</p>
            <div className="banner info" style={{ flexDirection: 'column', gap: 4 }}>
              <b>최근 업데이트된 파일 형식 (총 17개 열 필수)</b>
              <span style={{ fontWeight: 500 }}>그룹사명 | 사번 | 이름 | 본부(실) | 팀 | 직위 | 직책 | 입사일 | 직군 | 한국나이 | 성별 | 고용형태 | <u>생년월일</u> | <u>진단 구분</u> | <u>피진단자와의 관계</u> | <u>피진단자 성명</u> | <u>피진단자 사번</u></span>
            </div>

            <div className="well stack s8 small">
              <b>일반 / 다면 진단별 업로드 유의사항</b>
              <div><span className="chip">일반진단</span> <b>본인 자가 진단 평가 대상자</b>
                <p className="muted">- [진단 구분] 열에 <b>'일반'</b>을 입력합니다.<br />- 피진단자 관련 열(관계/성명/사번)은 빈칸(선택입력)으로 두시면 됩니다.</p>
              </div>
              <div><span className="chip acc">다면진단</span> <b>피진단자 배정 방식 평가 대상자</b>
                <p className="muted">- [진단 구분] 열에 반드시 <b>'다면'</b>을 정확히 기재해야 합니다.<br />
                  - <b>[피진단자와의 관계] [피진단자 성명] [피진단자 사번]</b> 열은 <b style={{ color: 'var(--bad)' }}>절대 누락 없이 필수</b>로 채우셔야 합니다.<br />
                  - 피진단자와의 관계 입력 구분: <b>본인 / 상사 / 동료 / 구성원</b> (총 4가지 중 정확히 일치하게 입력)<br />
                  - 한 명의 평가자가 여러 명을 다면 진단할 경우, <b>사번을 반복하여 여러 개 행(평가 대상당 1개 행)</b>으로 입력해야 합니다.</p>
              </div>
              <div><span className="chip warn">공통</span> <b>생년월일</b>
                <p className="muted">- 6자리(예: 900115)로 입력합니다. 임직원 최초 로그인 확인에 쓰이며, 결과 파일에는 들어가지 않습니다.</p>
              </div>
            </div>

            <div className="stack s8">
              <span className="flabel"><span className="steps-num">1</span>대상자를 참여시킬 진단 세션 지정</span>
              <div className="field">
                <label htmlFor="up-sess" className="small">진단 세션 선택</label>
                <select id="up-sess" value={manual ? '__manual__' : uploadSessionId} onChange={(e) => {
                  if (e.target.value === '__manual__') { setManual(true); setUploadSessionId(''); }
                  else { setManual(false); setUploadSessionId(e.target.value); }
                }}>
                  <option value="">-- 진단 고유 키를 선택해 주세요 --</option>
                  {sessions.map((s) => <option key={s.id} value={s.id}>[{s.id}] {s.title} ({s.surveyType})</option>)}
                  <option value="__manual__">-- 직접 고유 키 입력 --</option>
                </select>
              </div>
              {(manual || uploadSessionId) && (
                <div className="field">
                  <label htmlFor="up-key" className="small">지정된 진단 고유 키 (매핑용)</label>
                  <input id="up-key" type="text" className="mono" value={manual ? manualId : uploadSessionId} disabled={!manual}
                    onChange={(e) => setManualId(e.target.value.replace(/[^a-zA-Z0-9\-_]/g, '').toUpperCase())}
                    placeholder="배정할 진단의 고유 키를 직접 입력해 주세요 (영문/숫자)" />
                  <span className="help">{manual ? '※ 입력하신 임의의 고유 키를 평가자 대상들에게 할당 매핑시킵니다.' : '※ 선택한 세션의 고유 식별키가 명단에 자동 입력되어 업로드됩니다.'}</span>
                </div>
              )}
            </div>

            <div className="stack s8">
              <span className="flabel"><span className="steps-num">2</span>진단 대상자 명단 엑셀 업로드 (.xlsx, .xls)</span>
              <label className="drop">
                <input type="file" accept=".xlsx,.xls" onChange={upload} disabled={busy} />
                <Icon name="upload" /><br />{busy ? '업로드 중…' : '클릭하거나 업로드할 엑셀 파일을 드래그하세요'}
              </label>
            </div>
          </div>

          <div className="stack s16">
            <div className="row between">
              <b>기등록 대상자 목록 ({filtered.length}건)</b>
            </div>
            <div className="field">
              <label htmlFor="flt" className="small">진단 키 필터링</label>
              <select id="flt" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">전체 기등록 대상자 보기</option>
                <option value="__none__">지정된 진단 고유 키 없음</option>
                {sessions.map((s) => <option key={s.id} value={s.id}>[{s.id}] {s.title} ({s.surveyType})</option>)}
              </select>
            </div>
            <div className="scroll-box list">
              {filtered.slice(0, 500).map((a, i) => (
                <div className="list-item" key={i} style={{ padding: '10px 12px' }}>
                  <div className="grow">
                    <div className="row" style={{ gap: 6 }}>
                      <b className="small">{a.이름}{a.직위 ? ` (${a.직위})` : ''}</b>
                      <span className="chip">{a['진단 구분'] || '일반'}</span>
                      {a.sessionId && <span className="chip line mono">키: {a.sessionId}</span>}
                    </div>
                    {a['피진단자 성명'] && <p className="tiny" style={{ color: 'var(--accent-strong)', fontWeight: 700 }}>피진단자: {a['피진단자 성명']} ({a['피진단자와의 관계']})</p>}
                  </div>
                  <span className="chip mono">{a.사번}</span>
                </div>
              ))}
              {filtered.length > 500 && <p className="tiny faint" style={{ textAlign: 'center' }}>처음 500건만 보입니다. 진단 키로 걸러 보세요.</p>}
              {filtered.length === 0 && <div className="empty">등록된 대상자가 없습니다.</div>}
            </div>
          </div>
        </div>
      </section>

      <section className="card admin-section">
        <div className="row between"><h2>임직원 비밀번호 초기화</h2></div>
        <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
          <div className="field" style={{ flex: '1 1 220px', maxWidth: 320 }}>
            <label htmlFor="rst">사번</label>
            <span className="help">비밀번호를 잊은 임직원은 초기화 후 생년월일로 다시 로그인합니다.</span>
            <input id="rst" type="text" value={resetId} onChange={(e) => setResetId(e.target.value)} placeholder="예: 2027001" />
          </div>
          <button className="btn line" onClick={resetPw} disabled={!resetId.trim()}><Icon name="key" className="icon sm" />비밀번호 초기화</button>
        </div>
      </section>
    </>
  );
}
