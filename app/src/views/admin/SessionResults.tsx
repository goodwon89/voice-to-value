import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../api';
import { exportIncomplete, exportResults, MULTI_RULE } from '../../excel';
import * as XLSX from 'xlsx';
import type { Assignment, SubmissionKey, SurveySession } from '../../types';
import { Icon, useUI } from '../../ui';
import { withMeta } from '../../seed';

interface Props {
  session: SurveySession;
  assignments: Assignment[];
  setAssignments: (a: Assignment[]) => void;
  onBack: () => void;
}

export default function SessionResults({ session, assignments, setAssignments, onBack }: Props) {
  const ui = useUI();
  const multi = session.surveyType === '다면';
  const [subs, setSubs] = useState<SubmissionKey[] | null>(null);
  const [group, setGroup] = useState('전체');
  const [q, setQ] = useState('');
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlyShort, setOnlyShort] = useState(true);

  const load = () => api.submissions(session.id).then(setSubs).catch((e) => { setSubs([]); ui.toast(e.message, true); });
  useEffect(() => { load(); }, [session.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const targets = useMemo(() => assignments.filter((a) => a.sessionId === session.id && (a['진단 구분'] || '일반') === (multi ? '다면' : '일반')), [assignments, session.id, multi]);
  const keyOf = (a: Assignment) => (multi ? `${a.사번}|${a['피진단자 사번']}|${a['피진단자와의 관계']}` : a.사번);
  const doneSet = useMemo(() => new Set((subs || []).map((r) => (multi ? `${r.empId}|${r.targetEmpId}|${r.relation}` : r.empId))), [subs, multi]);
  const isDone = (a: Assignment) => doneSet.has(keyOf(a));

  const total = targets.length;
  const doneCount = targets.filter(isDone).length;
  const rate = total ? Math.round((doneCount / total) * 100) : 0;

  const groups = useMemo(() => {
    const m: Record<string, { total: number; done: number }> = {};
    targets.forEach((a) => {
      const g = a.그룹사명 || '미지정';
      m[g] = m[g] || { total: 0, done: 0 };
      m[g].total++;
      if (isDone(a)) m[g].done++;
    });
    return Object.entries(m).sort(([a], [b]) => a.localeCompare(b, 'ko'));
  }, [targets, doneSet]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = targets.filter((a) => {
    if (group !== '전체' && (a.그룹사명 || '미지정') !== group) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return [a.이름, a.팀, a['본부(실)'], multi ? a['피진단자 성명'] : ''].some((v) => (v || '').toLowerCase().includes(s));
  });
  const vDone = view.filter(isDone);
  const vTodo = view.filter((a) => !isDone(a));
  const incompleteAll = targets.filter((a) => !isDone(a));

  // 피진단자별 다면 기준 충족 현황
  type Cov = { 사번: string; 성명: string; 그룹사명: string; a: Record<string, number>; d: Record<string, number>; status: '충족' | '응답 미달' | '배정 미달' };
  const coverage = useMemo<Cov[]>(() => {
    if (!multi) return [];
    const m = new Map<string, Cov>();
    targets.forEach((x) => {
      const id = x['피진단자 사번'] || '';
      if (!m.has(id)) {
        const self = assignments.find((y) => y.사번 === id);
        m.set(id, { 사번: id, 성명: x['피진단자 성명'] || '', 그룹사명: self?.그룹사명 || x.그룹사명 || '', a: {}, d: {}, status: '충족' });
      }
      const c = m.get(id)!;
      const rel = x['피진단자와의 관계'] || '-';
      c.a[rel] = (c.a[rel] || 0) + 1;
      if (isDone(x)) c.d[rel] = (c.d[rel] || 0) + 1;
    });
    const rules = Object.entries(MULTI_RULE) as [string, number][];
    return [...m.values()].map((c) => {
      const assignedShort = rules.some(([r, n]) => (c.a[r] || 0) < n);
      const doneShort = rules.some(([r, n]) => (c.d[r] || 0) < n);
      return { ...c, status: assignedShort ? '배정 미달' : doneShort ? '응답 미달' : '충족' } as Cov;
    }).sort((x, y) => (x.status === y.status ? x.성명.localeCompare(y.성명, 'ko') : x.status === '충족' ? 1 : y.status === '충족' ? -1 : x.status.localeCompare(y.status, 'ko')));
  }, [targets, doneSet, assignments, multi]); // eslint-disable-line react-hooks/exhaustive-deps
  const covCount = (st: Cov['status']) => coverage.filter((c) => c.status === st).length;
  const covView = onlyShort ? coverage.filter((c) => c.status !== '충족') : coverage;
  const downloadCoverage = () => {
    const rows = coverage.map((c) => ({
      피진단자사번: c.사번, 성명: c.성명, 그룹사명: c.그룹사명, 상태: c.status,
      '본인 응답': `${c.d['본인'] || 0}/${c.a['본인'] || 0}`,
      '상사 응답': `${c.d['상사'] || 0}/${c.a['상사'] || 0}`, '동료 응답': `${c.d['동료'] || 0}/${c.a['동료'] || 0}`, '구성원 응답': `${c.d['구성원'] || 0}/${c.a['구성원'] || 0}`,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), '다면기준');
    XLSX.writeFile(wb, `${session.title}_다면기준현황.xlsx`);
  };

  const download = async () => {
    setBusy(true);
    try {
      const rows = await api.exportResults(session.id);
      if (!rows.length) return ui.alert('알림', '참여한 데이터가 없습니다.');
      exportResults(withMeta(session), rows);
    } catch (e) { ui.alert('오류', e instanceof ApiError ? e.message : '결과를 불러오는데 실패했습니다.'); }
    finally { setBusy(false); }
  };

  const delResult = async (a: Assignment) => {
    try {
      setSubs(await api.deleteResult({ sessionId: session.id, empId: a.사번, targetEmpId: multi ? a['피진단자 사번'] : undefined, relation: multi ? a['피진단자와의 관계'] : undefined }));
      ui.toast('응답을 삭제했습니다. 해당 임직원이 다시 응답할 수 있습니다.');
    } catch (e) { ui.alert('오류', (e as Error).message || '삭제에 실패했습니다.'); }
    setConfirmKey(null);
  };

  const delAssign = async (a: Assignment) => {
    try {
      setAssignments(await api.deleteAssignment({ sessionId: session.id, empId: a.사번, targetEmpId: multi ? a['피진단자 사번'] : undefined, relation: multi ? a['피진단자와의 관계'] : undefined }));
      ui.toast('해당 대상자의 배정이 성공적으로 삭제되었습니다.');
    } catch (e) { ui.alert('오류', (e as Error).message || '대상자 삭제에 실패했습니다.'); }
    setConfirmKey(null);
  };

  const Person = ({ a, done }: { a: Assignment; done: boolean }) => {
    const k = (done ? 'r:' : 'a:') + keyOf(a);
    return (
      <div className="list-item" style={{ padding: '12px 14px', display: 'block' }}>
        <div className="row between" style={{ flexWrap: 'nowrap' }}>
          <div className="grow">
            <div className="row" style={{ gap: 6 }}>
              <b className="small">{a.이름}{a.직위 ? ` (${a.직위})` : ''}</b>
              <span className="chip">{a.그룹사명 || '기타'}</span>
              {a.팀 && <span className="tiny faint">{a.팀}</span>}
            </div>
            {multi && a['피진단자 성명'] && (
              <p className="tiny" style={{ marginTop: 4, color: 'var(--accent-strong)', fontWeight: 700 }}>
                {done ? '피진단자' : '평가 대상'}: {a['피진단자 성명']} ({a['피진단자와의 관계']})
              </p>
            )}
          </div>
          {!done && <span className="chip line">미완료</span>}
          {confirmKey !== k && (
            <button className="btn xs ghost" style={{ color: 'var(--bad)' }} onClick={() => setConfirmKey(k)} title={done ? '응답 기록을 삭제하여 재응답할 수 있게 합니다.' : '해당 임직원의 진단 배정을 삭제합니다.'}>
              {done ? '응답 삭제' : '배정 삭제'}
            </button>
          )}
        </div>
        {confirmKey === k && (
          <div className="confirm-row">
            <span style={{ marginRight: 'auto' }}>{done ? '이 응답을 지우면 되돌릴 수 없습니다. 해당 임직원은 다시 응답할 수 있습니다.' : '이 배정을 지우면 되돌릴 수 없습니다.'}</span>
            <button className="btn xs line" onClick={() => setConfirmKey(null)}>취소</button>
            <button className="btn xs danger" onClick={() => (done ? delResult(a) : delAssign(a))}>{done ? '응답 삭제' : '배정 삭제'}</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <button className="back" onClick={onBack}><Icon name="back" className="icon sm" />목록으로 돌아가기</button>

      <section className="card admin-section stack s24">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div className="stack s8">
            <div className="row"><h2>{session.title} - 참여 현황</h2><span className="chip acc">{multi ? '다면진단' : '일반진단'}</span></div>
            <p className="small faint">새로고침을 누르면 최신 제출 현황을 불러옵니다.</p>
          </div>
          <div className="btns">
            <button className="btn sm line" onClick={() => { setSubs(null); load(); }}><Icon name="refresh" className="icon sm" />새로고침</button>
            <button className="btn sm" onClick={download} disabled={busy || !subs?.length}><Icon name="download" className="icon sm" />결과 엑셀 다운로드 ({subs?.length ?? 0}건)</button>
            <button className="btn sm sec2" onClick={() => (incompleteAll.length ? exportIncomplete(session, incompleteAll) : ui.alert('알림', '미참여자가 없습니다.'))}><Icon name="download" className="icon sm" />미참여자 엑셀 다운로드 ({incompleteAll.length}건)</button>
          </div>
        </div>

        {subs === null ? <div className="empty">참여 현황을 불러오는 중입니다…</div> : (
          <>
            <div className="kpis">
              <div className="kpi"><span className="kpi-l">총 참여율 (건수 기준)</span><span className="kpi-v" style={{ color: 'var(--accent-strong)' }}>{rate}<small>%</small></span><div className="bar"><i style={{ width: `${rate}%` }} /></div></div>
              <div className="kpi"><span className="kpi-l">참여 완료 건수</span><span className="kpi-v">{doneCount}<small>건</small></span></div>
              <div className="kpi"><span className="kpi-l">배정 대상 건수</span><span className="kpi-v">{total}<small>건</small></span></div>
            </div>

            {multi && (
              <div className="stack s16">
                <div className="row between">
                  <div className="stack s8">
                    <b className="row" style={{ gap: 6 }}><Icon name="target" className="icon sm" />피진단자별 다면 기준 현황</b>
                    <p className="small faint">기준: 상사 {MULTI_RULE.상사}명 · 동료 {MULTI_RULE.동료}명 · 구성원 {MULTI_RULE.구성원}명 이상 응답 ('26 해석 원칙). 숫자는 응답/배정입니다.</p>
                  </div>
                  <div className="btns">
                    <span className="chip ok">충족 {covCount('충족')}</span>
                    <span className="chip warn">응답 미달 {covCount('응답 미달')}</span>
                    <span className="chip bad">배정 미달 {covCount('배정 미달')}</span>
                    <label className="check small"><input type="checkbox" checked={onlyShort} onChange={(e) => setOnlyShort(e.target.checked)} />미달만 보기</label>
                    <button className="btn xs line" onClick={downloadCoverage}><Icon name="download" className="icon sm" />엑셀</button>
                  </div>
                </div>
                <div className="tbl-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                  <table>
                    <thead><tr><th>피진단자</th><th>그룹사</th><th>상태</th><th className="r">본인</th><th className="r">상사</th><th className="r">동료</th><th className="r">구성원</th></tr></thead>
                    <tbody>
                      {covView.map((c) => (
                        <tr key={c.사번}>
                          <td>{c.성명} <span className="tiny faint mono">{c.사번}</span></td>
                          <td>{c.그룹사명}</td>
                          <td><span className={`chip ${c.status === '충족' ? 'ok' : c.status === '응답 미달' ? 'warn' : 'bad'}`}>{c.status}</span></td>
                          <td className="r mono">{c.d['본인'] || 0}/{c.a['본인'] || 0}</td>
                          {(Object.entries(MULTI_RULE) as [string, number][]).map(([r, n]) => <td key={r} className="r mono" style={{ color: (c.d[r] || 0) < n ? 'var(--warn)' : undefined }}>{c.d[r] || 0}/{c.a[r] || 0}</td>)}
                        </tr>
                      ))}
                      {!covView.length && <tr><td colSpan={7} className="faint" style={{ textAlign: 'center' }}>{coverage.length ? '미달인 피진단자가 없습니다.' : '배정된 피진단자가 없습니다.'}</td></tr>}
                    </tbody>
                  </table>
                </div>
                <p className="tiny faint">배정 미달은 배정 인원부터 기준보다 적어 모두 응답해도 기준을 채울 수 없는 경우입니다. 명단을 보완해 다시 올려 주세요.</p>
              </div>
            )}

            <div className="stack s16">
              <div className="row between">
                <div className="stack s8">
                  <b className="row" style={{ gap: 6 }}><Icon name="building" className="icon sm" />그룹사별 진행 현황 (클릭 시 하단 상세조회 필터링)</b>
                  <p className="small faint">진행률 표시 및 회사 카드 클릭 시 하단 대상 직원 목록이 실시간 변동됩니다.</p>
                </div>
                <button className={`btn sm ${group === '전체' ? '' : 'line'}`} onClick={() => { setGroup('전체'); setQ(''); }}>전체 그룹사 보기</button>
              </div>
              <div className="company-cards">
                {groups.map(([g, v]) => {
                  const r = v.total ? Math.round((v.done / v.total) * 100) : 0;
                  return (
                    <button key={g} className="company-card" aria-pressed={group === g} onClick={() => setGroup(g)}>
                      <div className="row between" style={{ flexWrap: 'nowrap' }}><b className="small">{g}</b><span className={`chip ${r === 100 ? 'ok' : r > 50 ? 'acc' : ''}`}>{r}%</span></div>
                      <div className="row between tiny faint"><span>완료/배정</span><span className="mono" style={{ color: 'var(--ink)', fontWeight: 700 }}>{v.done}건 / {v.total}건</span></div>
                      <div className="bar"><i style={{ width: `${r}%`, background: r === 100 ? 'var(--ok)' : undefined }} /></div>
                    </button>
                  );
                })}
                {!groups.length && <div className="empty">배정된 대상자가 없습니다. 목록 화면에서 대상자 명단을 업로드해 주세요.</div>}
              </div>
            </div>

            <div className="stack s16">
              <div className="row between">
                <div className="stack s8">
                  <b className="row" style={{ gap: 8 }}>{group === '전체' ? '전체 그룹사' : group} 직원 현황 <span className="chip">{view.length}명 검색됨</span></b>
                  <p className="small faint">이름, 부서, 피진단자 성명 등으로 빠르게 검색할 수 있습니다.</p>
                </div>
                <div style={{ width: 260, maxWidth: '100%' }}>
                  <input type="search" aria-label="직원 검색" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름, 부서, 피진단자 검색..." />
                </div>
              </div>
              <div className="grid g2">
                <div className="stack s8">
                  <div className="row between"><b className="row" style={{ gap: 6 }}><span className="dot ok" />참여 완료자 ({vDone.length}명)</b><span className="chip ok">완료</span></div>
                  <div className="scroll-box list" style={{ maxHeight: 520 }}>
                    {vDone.map((a) => <Person key={keyOf(a)} a={a} done />)}
                    {!vDone.length && <div className="empty">참여 완료자가 없습니다.</div>}
                  </div>
                </div>
                <div className="stack s8">
                  <div className="row between"><b className="row" style={{ gap: 6 }}><span className="dot bad" />미참여자 ({vTodo.length}명)</b><span className="chip bad">미완료</span></div>
                  <div className="scroll-box list" style={{ maxHeight: 520 }}>
                    {vTodo.map((a) => <Person key={keyOf(a)} a={a} done={false} />)}
                    {!vTodo.length && <div className="empty" style={{ color: 'var(--ok)' }}>해당 그룹사는 배정된 모든 인원이 완료했습니다.</div>}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}
