import { useMemo, useState, type ChangeEvent } from 'react';
import { api, ApiError } from '../../api';
import { downloadEmployeeTemplate, parseAssignments, MULTI_RULE, type UploadPreview } from '../../excel';
import * as XLSX from 'xlsx';
import { GROUP_COMPANIES, type Assignment, type SurveySession } from '../../types';
import { Icon, fmtDay, useUI } from '../../ui';

interface Props {
  sessions: SurveySession[];
  assignments: Assignment[];
  setSessions: (s: SurveySession[]) => void;
  setAssignments: (a: Assignment[]) => void;
  onEdit: (s: SurveySession) => void;
  onNew: () => void;
  onResults: (s: SurveySession) => void;
  onResetAll: () => void;
  onAnalysis: () => void;
}

export default function AdminHome({ sessions, assignments, setSessions, setAssignments, onEdit, onNew, onResults, onResetAll, onAnalysis }: Props) {
  const ui = useUI();
  const [uploadSessionId, setUploadSessionId] = useState('');
  const [manual, setManual] = useState(false);
  const [manualId, setManualId] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [resetId, setResetId] = useState('');
  const [preview, setPreview] = useState<(UploadPreview & { key: string; file: string }) | null>(null);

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
    if (!targetKey) { ui.alert('알림', '업로드하기 전에 대상자를 참여시킬 진단 키를 먼저 선택하거나 입력해 주세요.'); return; }
    const sess = sessions.find((x) => x.id === targetKey);
    const companies = [...new Set([...GROUP_COMPANIES, ...assignments.map((a) => a.그룹사명 || '').filter(Boolean)])];
    try {
      const p = await parseAssignments(file, assignments, sess?.surveyType || '일반', companies);
      setPreview({ ...p, key: targetKey, file: file.name });
    } catch { ui.alert('오류', '파일 처리 중 오류가 발생했습니다. 엑셀 파일(.xlsx)인지 확인해 주세요.'); }
  };

  const commit = async () => {
    if (!preview || preview.errors.length) return;
    setBusy(true);
    try {
      setAssignments(await api.uploadAssignments(preview.key, preview.rows));
      ui.alert('업로드 완료', `${preview.rows.length}건(사번 기준 ${preview.people}명)을 진단 키 [${preview.key}]에 저장했습니다.`);
      setPreview(null);
    } catch (err) { ui.alert('업로드 실패', err instanceof ApiError ? err.message : '명단을 저장하지 못했습니다.'); }
    finally { setBusy(false); }
  };

  const downloadShort = () => {
    if (!preview) return;
    const ws = XLSX.utils.json_to_sheet(preview.shortTargets.map((t) => ({ 사번: t.사번, 성명: t.성명, 그룹사명: t.그룹사명, 본인: t.본인, 상사: t.상사, 동료: t.동료, 구성원: t.구성원 })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '기준미달');
    XLSX.writeFile(wb, `${preview.key}_다면기준미달_배정.xlsx`);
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
          <div className="btns">
            <button className="btn sm line" onClick={onAnalysis}><Icon name="chart" className="icon sm" />진단 분석</button>
            <button className="btn sm" onClick={onNew}>+ 신규 진단 생성</button>
          </div>
        </div>
        <div className="list">
          {sessions.map((s) => (
            <div className="list-item" key={s.id}>
              <div className="grow stack s8">
                <div className="row">
                  <span className="chip line mono">진단 키 {s.id}</span>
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
              <span className="flabel"><span className="steps-num">1</span>명단을 올릴 진단 선택</span>
              <div className="field">
                <label htmlFor="up-sess" className="small">진단 세션 선택</label>
                <select id="up-sess" value={manual ? '__manual__' : uploadSessionId} onChange={(e) => {
                  if (e.target.value === '__manual__') { setManual(true); setUploadSessionId(''); }
                  else { setManual(false); setUploadSessionId(e.target.value); }
                }}>
                  <option value="">진단을 선택해 주세요</option>
                  {sessions.map((s) => <option key={s.id} value={s.id}>[{s.id}] {s.title} ({s.surveyType})</option>)}
                  <option value="__manual__">진단 키 직접 입력</option>
                </select>
              </div>
              {(manual || uploadSessionId) && (
                <div className="field">
                  <label htmlFor="up-key" className="small">진단 키</label>
                  <input id="up-key" type="text" className="mono" value={manual ? manualId : uploadSessionId} disabled={!manual}
                    onChange={(e) => setManualId(e.target.value.replace(/[^a-zA-Z0-9\-_]/g, '').toUpperCase())}
                    placeholder="영문·숫자로 입력해 주세요" />
                  <span className="help">{manual ? '입력한 진단 키로 명단을 저장합니다. 같은 키의 진단 세션을 만들어야 임직원에게 보입니다.' : '선택한 진단의 키로 명단을 저장합니다.'}</span>
                </div>
              )}
            </div>

            <div className="stack s8">
              <span className="flabel"><span className="steps-num">2</span>명단 엑셀 올리기 (.xlsx, .xls) — 저장 전에 검토 화면이 나옵니다</span>
              <label className="drop">
                <input type="file" accept=".xlsx,.xls" onChange={upload} disabled={busy} />
                <Icon name="upload" /><br />{busy ? '업로드 중…' : '클릭하거나 업로드할 엑셀 파일을 드래그하세요'}
              </label>
            </div>

            {preview && (
              <div className="card tight stack s16" style={{ borderColor: preview.errors.length ? 'var(--bad)' : 'var(--accent)', boxShadow: `0 0 0 1px ${preview.errors.length ? 'var(--bad)' : 'var(--accent)'}` }} role="region" aria-label="업로드 검토">
                <div className="stack s8">
                  <span className="label">업로드 검토 · 아직 저장하지 않았습니다</span>
                  <b>{preview.file} → [{preview.key}]</b>
                  <p className="small muted">
                    {preview.rows.length}건 · 사번 기준 {preview.people}명
                    {preview.targets > 0 && ` · 피진단자 ${preview.targets}명`}
                    {` · 기존 배정 ${assignments.filter((a) => a.sessionId === preview.key).length}건은 이 명단으로 바뀝니다(제출된 응답은 유지).`}
                  </p>
                  <div className="row" style={{ gap: 6 }}>
                    {preview.byCompany.map(([c, n]) => <span key={c} className="chip line">{c} {n}명</span>)}
                  </div>
                  {preview.byRelation.length > 0 && (
                    <div className="row" style={{ gap: 6 }}>
                      {preview.byRelation.map(([r, n]) => <span key={r} className="chip">{r} {n}건</span>)}
                    </div>
                  )}
                </div>
                {preview.errors.length > 0 && (
                  <div className="stack s8">
                    <b className="small" style={{ color: 'var(--bad)' }}>오류 {preview.errors.length}건 — 고친 뒤 다시 올려 주세요</b>
                    <div className="scroll-box stack s8" style={{ maxHeight: 200 }}>
                      {preview.errors.map((x, i) => <p key={i} className="small" style={{ color: 'var(--bad)' }}>{x.row ? <b className="mono">{x.row}행 </b> : null}{x.msg}</p>)}
                    </div>
                  </div>
                )}
                {preview.warnings.length > 0 && (
                  <div className="stack s8">
                    <b className="small" style={{ color: 'var(--warn)' }}>확인 필요 {preview.warnings.length}건 — 저장은 가능합니다</b>
                    <div className="scroll-box stack s8" style={{ maxHeight: 200 }}>
                      {preview.warnings.map((x, i) => <p key={i} className="small" style={{ color: 'var(--warn)' }}>{x.row ? <b className="mono">{x.row}행 </b> : null}{x.msg}</p>)}
                    </div>
                  </div>
                )}
                {preview.shortTargets.length > 0 && (
                  <div className="stack s8">
                    <div className="row between">
                      <b className="small">다면 기준 미달 배정 ({preview.shortTargets.length}명 · 기준 상사 {MULTI_RULE.상사} · 동료 {MULTI_RULE.동료} · 구성원 {MULTI_RULE.구성원})</b>
                      <button className="btn xs line" onClick={downloadShort}><Icon name="download" className="icon sm" />엑셀</button>
                    </div>
                    <div className="tbl-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
                      <table>
                        <thead><tr><th>피진단자</th><th>그룹사</th><th className="r">본인</th><th className="r">상사</th><th className="r">동료</th><th className="r">구성원</th></tr></thead>
                        <tbody>
                          {preview.shortTargets.slice(0, 200).map((t) => (
                            <tr key={t.사번}><td>{t.성명} <span className="tiny faint mono">{t.사번}</span></td><td>{t.그룹사명}</td>
                              <td className="r">{t.본인}</td>
                              <td className="r" style={{ color: t.상사 < MULTI_RULE.상사 ? 'var(--warn)' : undefined }}>{t.상사}</td>
                              <td className="r" style={{ color: t.동료 < MULTI_RULE.동료 ? 'var(--warn)' : undefined }}>{t.동료}</td>
                              <td className="r" style={{ color: t.구성원 < MULTI_RULE.구성원 ? 'var(--warn)' : undefined }}>{t.구성원}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                {!preview.errors.length && !preview.warnings.length && <p className="banner ok small">문제가 없습니다.</p>}
                <div className="btns">
                  <button className="btn line" onClick={() => setPreview(null)}>취소</button>
                  <button className="btn" onClick={commit} disabled={busy || preview.errors.length > 0}>{busy ? '저장 중…' : `${preview.rows.length}건 저장`}</button>
                </div>
              </div>
            )}
          </div>

          <div className="stack s16">
            <div className="row between">
              <b>기등록 대상자 목록 ({filtered.length}건)</b>
            </div>
            <div className="field">
              <label htmlFor="flt" className="small">진단별 보기</label>
              <select id="flt" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">전체 기등록 대상자 보기</option>
                <option value="__none__">진단 키 없음</option>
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
                      {a.sessionId && <span className="chip line mono">{a.sessionId}</span>}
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
        <div className="row between"><h2>계정 · 설정</h2></div>
        <h3 style={{ marginBottom: 8 }}>임직원 비밀번호 초기화</h3>
        <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
          <div className="field" style={{ flex: '1 1 220px', maxWidth: 320 }}>
            <label htmlFor="rst">사번</label>
            <span className="help">비밀번호를 잊은 임직원은 초기화 후 생년월일로 다시 로그인합니다.</span>
            <input id="rst" type="text" value={resetId} onChange={(e) => setResetId(e.target.value)} placeholder="예: 2027001" />
          </div>
          <button className="btn line" onClick={resetPw} disabled={!resetId.trim()}><Icon name="key" className="icon sm" />비밀번호 초기화</button>
        </div>
        <div className="divider" style={{ margin: '24px 0' }} />
        <div className="stack s8">
          <h3 style={{ color: 'var(--bad)' }}>위험 작업</h3>
          <p className="small muted">모든 진단 세션, 대상자 명단, 제출 결과, 임직원 비밀번호를 지웁니다. 되돌릴 수 없으니 먼저 결과 엑셀을 내려받아 두세요.</p>
          <div><button className="btn sm danger" onClick={onResetAll}>전체 초기화</button></div>
        </div>
      </section>
    </>
  );
}
