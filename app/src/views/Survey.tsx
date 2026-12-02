import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { SCORE_LABEL_MAP, type SectionHeader, type SurveySession } from '../types';
import { Icon, Paragraphs, useUI } from '../ui';
import type { StartTarget } from './Dashboard';
import { personalize } from '../personalize';
import { clearDraft, draftKey, loadDraft, saveDraft } from '../drafts';

interface Props {
  sessionId: string;
  target: StartTarget | null;
  me: { empId: string; name: string };
  onBack: () => void;
  onDone: () => void;
  onAuthLost: () => void;
}

const PLEDGE = '나는 본 오피니언 진단에 과장이나 편견 없이 솔직하고 성실하게 답변할 것을';

// 응답 보호 안내 (익명 대신 실제 운영 방식 그대로)
const PROTECT_SHORT = '응답은 통계로만 보고하며, 응답 때문에 불이익을 받는 일은 없습니다.';
const protectLong = (multi: boolean) =>
  '응답은 통계로만 보고하며, 3명 미만 집단의 결과는 따로 공개하지 않습니다. ' +
  '개별 응답은 인재경영실 진단 담당자만 확인하고, 리더나 소속 조직에는 전달하지 않습니다. ' +
  (multi ? '평가 대상 리더에게도 누가 어떻게 응답했는지 알리지 않습니다. ' : '') +
  '응답 때문에 불이익을 받는 일은 없으니 평소 느끼신 그대로 답해 주세요.';

function headerAt(session: SurveySession, idx: number): SectionHeader | undefined {
  return (session.sectionHeaders || []).find((h) => h.startIndex === idx);
}

export default function Survey({ sessionId, target, me, onBack, onDone, onAuthLost }: Props) {
  const ui = useUI();
  const [session, setSession] = useState<SurveySession | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [pledged, setPledged] = useState(false);
  const [oathOpen, setOathOpen] = useState(true);
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const qRefs = useRef<Record<string, HTMLElement | null>>({});
  const key = draftKey(me.empId, sessionId, target?.empId, target?.relation);
  const startedAt = useRef<string>('');
  const [restored, setRestored] = useState(0);

  useEffect(() => {
    api.getSession(sessionId).then((s) => {
      if (s.questions.some((q) => q.text.includes('예시 문항입니다.'))) {
        ui.alert('진단 불가', '선택하신 진단 세션에 아직 실제 진단 문항이 등록되지 않고 예시 문항만 등록되어 있습니다. 관리자에게 문의해 주세요.').then(onBack);
        return;
      }
      const d = loadDraft(key);
      if (d && Object.keys(d.answers).length) {
        const valid = new Set(s.questions.map((q) => q.id));
        const kept = Object.fromEntries(Object.entries(d.answers).filter(([k]) => valid.has(k)));
        setAnswers(kept);
        startedAt.current = d.startedAt;
        setRestored(Object.keys(kept).length);
      }
      setSession(s);
    }).catch(async (e) => {
      if (e instanceof ApiError && e.code === 'AUTH') return onAuthLost();
      await ui.alert('진단 불가', e.message);
      onBack();
    });
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = session?.questions.length || 0;
  const answered = useMemo(() => session ? session.questions.filter((q) => String(answers[q.id] ?? '').trim() !== '').length : 0, [answers, session]);
  const pct = total ? Math.round((answered / total) * 100) : 0;
  const missing = session ? session.questions.filter((q) => String(answers[q.id] ?? '').trim() === '') : [];

  const set = (id: string, v: string | number) => setAnswers((a) => ({ ...a, [id]: v }));

  // 고를 때마다 이 브라우저에 임시저장
  useEffect(() => {
    if (!session || !Object.keys(answers).length) return;
    saveDraft(key, { answers, startedAt: startedAt.current });
  }, [answers, session, key]);

  const startAnswering = () => {
    if (!startedAt.current) startedAt.current = new Date().toISOString();
    setOathOpen(false);
  };

  const leave = () => {
    if (answered > 0) ui.toast(`작성하던 응답 ${answered}개를 임시저장했습니다. 다시 열면 이어서 작성할 수 있습니다.`);
    onBack();
  };

  const submit = async () => {
    if (!session || busy) return;
    if (!pledged) {
      await ui.alert('응답 서약 필요', '진단을 제출하기 위해서는 [정직한 응답 서약]에 체크(동의)를 해주셔야 최종 완료가 가능합니다.');
      setOathOpen(true);
      return;
    }
    if (missing.length) {
      setShowMissing(true);
      await ui.alert('미답변 문항 안내', `진단 제출을 위해서는 모든 문항에 응답해야 합니다.\n아직 답변하지 않은 문항이 있습니다. 모두 응답한 후 다시 시도해 주세요.\n(미응답 ${missing.length}개 · 첫 번째: ${session.questions.indexOf(missing[0]) + 1}번)`);
      const el = qRefs.current[missing[0].id];
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el?.querySelector<HTMLElement>('button, textarea')?.focus({ preventScroll: true });
      return;
    }
    const ok = await ui.confirm({
      title: '진단 결과 제출 확인',
      message: '최종 제출 후에는 답변 내용의 회수 및 수정이 완전히 불가능합니다.\n정말 이대로 제출하시겠습니까?',
      confirmText: '최종 결과 제출하기',
      cancelText: '취소',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.submit({ sessionId: session.id, targetEmpId: target?.empId, relation: target?.relation, answers, startedAt: startedAt.current || undefined });
      clearDraft(key);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'AUTH') {
        await ui.alert('다시 로그인해 주세요', '로그인이 만료되었습니다.\n작성하던 응답은 이 브라우저에 임시저장되어 있습니다. 다시 로그인한 뒤 같은 진단을 열면 이어서 제출할 수 있습니다.');
        onAuthLost();
      }
      else await ui.alert('제출 오류', e instanceof ApiError ? e.message : '진단 결과를 제출하는데 실패했습니다. 다시 시도해 주세요.');
    } finally { setBusy(false); }
  };

  if (!session) return <div className="empty">불러오는 중…</div>;

  const multi = session.surveyType === '다면';

  return (
    <>
      <div className="side-progress">
        <div className="row between small"><b>진단 진행 상황</b><span className="mono" style={{ color: 'var(--accent-strong)', fontWeight: 700 }}>{answered}/{total} · {pct}%</span></div>
        <div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="survey">
        {/* 왼쪽 안내 */}
        <aside className="survey-side" aria-label="진단 안내">
          <div className="card tight stack s8">
            <span className="label">진단 참가자</span>
            <b style={{ fontSize: 17 }}>{me.name} 님</b>
            <span className="small faint mono">사번: {me.empId}</span>
            {target && (
              <>
                <div className="divider" style={{ margin: '8px 0' }} />
                <span className="label">피진단 대상자</span>
                <div className="row"><span className="chip">{target.relation}</span><b>{target.name}</b>{target.position && <span className="small faint">{target.position}</span>}</div>
              </>
            )}
          </div>

          <div className="card tight stack s8 hide-m">
            <div className="row between"><b className="small">진단 진행 상황</b><span className="small mono" style={{ color: 'var(--accent-strong)', fontWeight: 700 }}>{pct}%</span></div>
            <div className="bar"><i style={{ width: `${pct}%` }} /></div>
            <span className="tiny faint">총 {total}개 필수 문항 · {answered}개 응답</span>
          </div>

          <div className="well stack s8 hide-m">
            <span className="label row" style={{ gap: 6 }}><Icon name="compass" className="icon sm" />진단 진행 및 핵심 안내</span>
            <Paragraphs text={session.guidanceText || PROTECT_SHORT} />
          </div>

          {pledged && (
            <div className="banner ok hide-m" style={{ flexDirection: 'column', gap: 6 }}>
              <span className="row" style={{ gap: 6 }}><Icon name="shield" className="icon sm" />정직한 응답 서약 완료</span>
              <span style={{ fontWeight: 500, color: 'var(--text-2)' }}>{PROTECT_SHORT}</span>
            </div>
          )}

          <button className="back" onClick={leave}><Icon name="back" className="icon sm" />진단 목록으로</button>
        </aside>

        {/* 본문 */}
        <div className="survey-main">
          {restored > 0 && (
            <div className="banner info" role="status" style={{ marginBottom: 16 }}>
              <span>작성하던 응답 {restored}개를 불러왔습니다. 이어서 작성해 주세요.</span>
            </div>
          )}
          <header className="stack s16" style={{ marginBottom: 24 }}>
            <span className="label">{multi ? '리더십 다면진단' : session.type}</span>
            <h1>{session.title}</h1>
            <Paragraphs text={session.description} className="muted" />
          </header>

          {target && (
            <div className="card tight target-banner" style={{ borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)', marginBottom: 16 }}>
              <div className="stack s8">
                <span className="label row" style={{ gap: 6 }}><Icon name="target" className="icon sm" />평가 대상 정보 (Evaluation Target)</span>
                <p>평가자 님은 현재 <b>{target.name} 님</b>과의 관계인 <span className="chip acc">'{target.relation}'</span> 자격으로 본 진단을 진행 중입니다.</p>
              </div>
              <div className="stack" style={{ gap: 2, textAlign: 'right' }}>
                <span className="tiny faint">진단 형태</span>
                <b className="small">리더십 다면진단</b>
              </div>
            </div>
          )}

          <section className="card tight stack s12" aria-labelledby="scale-h" style={{ gap: 12 }}>
            <h2 id="scale-h" style={{ fontSize: 15 }}>진단 문항 척도 안내 (6점 척도)</h2>
            <p className="small muted">본 진단은 각 문항에 대해 다음의 6개 단계를 활용하여 실제 느껴지는 정도를 선택해 주세요.</p>
            <div className="scale-guide">
              {[1, 2, 3, 4, 5, 6].map((n) => <div key={n}><b>{n}점</b>{SCORE_LABEL_MAP[n]}</div>)}
            </div>
          </section>

          <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
            {session.questions.map((q, idx) => {
              const h = headerAt(session, idx);
              const val = answers[q.id];
              const isMissing = showMissing && String(val ?? '').trim() === '';
              return (
                <div key={q.id}>
                  {h && (
                    <div className="section-head">
                      <h2>{h.title}</h2>
                      {h.subtitle && <p>{h.subtitle}</p>}
                    </div>
                  )}
                  <section className={`q ${isMissing ? 'missing' : ''}`} ref={(el) => { qRefs.current[q.id] = el; }} aria-labelledby={`qt-${q.id}`}>
                    <div className="q-head">
                      <span className="q-num">{String(idx + 1).padStart(2, '0')}</span>
                      <p className="q-text" id={`qt-${q.id}`}>{personalize(q.text, multi ? target : null)}</p>
                    </div>

                    {q.type === 'score' && (
                      <>
                        <div className="scale" role="radiogroup" aria-labelledby={`qt-${q.id}`}>
                          {[1, 2, 3, 4, 5, 6].map((n) => (
                            <button key={n} type="button" role="radio" aria-checked={val === n} onClick={() => set(q.id, n)} aria-label={`${n}점 ${SCORE_LABEL_MAP[n]}`}>
                              <b>{n}</b><span>{SCORE_LABEL_MAP[n]}</span>
                            </button>
                          ))}
                        </div>
                        <div className="scale-ends" aria-hidden="true"><span>전혀 그렇지 않다</span><span>매우 그렇다</span></div>
                      </>
                    )}

                    {q.type === 'choice' && (
                      <div className="choices" role="radiogroup" aria-labelledby={`qt-${q.id}`}>
                        {(q.options || []).map((o) => (
                          <button key={o} type="button" role="radio" aria-checked={val === o} onClick={() => set(q.id, o)}>{o}</button>
                        ))}
                      </div>
                    )}

                    {q.type === 'text' && (
                      <div className="textarea-wrap">
                        <textarea aria-labelledby={`qt-${q.id}`} placeholder="자유롭게 의견을 적어주세요..." maxLength={500} value={String(val ?? '')} onChange={(e) => set(q.id, e.target.value.slice(0, 500))} aria-invalid={isMissing || undefined} />
                        <span className={`counter ${String(val ?? '').length >= 500 ? 'warn' : ''}`}>{String(val ?? '').length} / 500자</span>
                      </div>
                    )}
                    {isMissing && <p className="q-missing">아직 응답하지 않은 문항입니다.</p>}
                  </section>
                </div>
              );
            })}

            {pledged && (
              <div className="banner ok show-sm-only" style={{ marginTop: 24 }}>
                정직한 응답 서약 완료 · {PLEDGE} 서약하였습니다.
              </div>
            )}

            <div className="stack s16" style={{ alignItems: 'center', padding: '40px 0 16px' }}>
              <div className="banner info" style={{ width: '100%', justifyContent: 'center', textAlign: 'center' }}>
                제출 버튼을 누른 뒤 완료 화면이 나올 때까지 잠시 기다려 주세요. 응답은 고를 때마다 이 브라우저에 임시저장됩니다.
              </div>
              <p className="small faint mono">{answered}/{total} 문항 응답</p>
              <button type="submit" className="btn" style={{ minWidth: 240 }} disabled={busy}>{busy ? '결과 제출 중…' : '결과 제출하기'}</button>
            </div>
          </form>
        </div>
      </div>

      {/* 정직한 응답 서약 */}
      {oathOpen && (
        <div className="modal-bg">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="oath-h">
            <div className="modal-h"><h2 id="oath-h">정직한 응답 서약</h2></div>
            <div className="modal-b stack s16">
              <p className="muted">본 오피니언 진단은 임직원의 솔직하고 숨김없는 의견을 바탕으로 우리 조직의 더 나은 조직문화와 긍정적인 가치를 정립하고자 실시되는 진단입니다.</p>
              <div className="banner info" style={{ fontWeight: 500 }}><span>{protectLong(multi)}</span></div>
              <label className={`pledge ${pledged ? 'on' : ''}`}>
                <input type="checkbox" checked={pledged} onChange={(e) => setPledged(e.target.checked)} />
                <span>{PLEDGE} 서약합니다.</span>
              </label>
            </div>
            <div className="modal-f">
              <button className="btn line" onClick={() => { setOathOpen(false); onBack(); }}>취소 후 돌아가기</button>
              <button className="btn" disabled={!pledged} onClick={startAnswering}><Icon name="shield" className="icon sm" />서약 완료 후 진단 시작</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
