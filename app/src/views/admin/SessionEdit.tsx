import { useState, type ChangeEvent } from 'react';
import { api, ApiError } from '../../api';
import { downloadQuestionTemplate, parseQuestions } from '../../excel';
import { CULTURE_HEADERS, LEADERSHIP_HEADERS, PRESETS } from '../../seed';
import type { SectionHeader, SurveySession } from '../../types';
import { Icon, useUI } from '../../ui';

interface Props {
  initial: SurveySession;
  sessions: SurveySession[];
  onBack: () => void;
  onSaved: (s: SurveySession[]) => void;
}

const randomKey = () => 'S' + Math.random().toString(36).substring(2, 8).toUpperCase();

export default function SessionEdit({ initial, sessions, onBack, onSaved }: Props) {
  const ui = useUI();
  const [s, setS] = useState<SurveySession>(initial);
  const [busy, setBusy] = useState(false);
  const [hTitle, setHTitle] = useState('');
  const [hSub, setHSub] = useState('');
  const [hIdx, setHIdx] = useState<number[]>([]);
  const [presetMsg, setPresetMsg] = useState('');

  // 저장된 적 있는 세션이면 키 수정 불가
  const exists = !!initial.createdAt && sessions.some((x) => x.id === initial.id);
  const up = (p: Partial<SurveySession>) => setS((v) => ({ ...v, ...p }));
  const flash = (m: string) => { setPresetMsg(m); window.setTimeout(() => setPresetMsg(''), 5000); };

  const loadDefault = async (kind: '조직문화' | '리더십') => {
    if (s.questions.length) {
      const ok = await ui.confirm({ title: '27년 기본 문항 불러오기', message: `현재 구성된 문항 ${s.questions.length}개와 소배너를 '27년 ${kind} 기본 문항으로 바꿉니다.`, confirmText: '바꾸기', cancelText: '취소' });
      if (!ok) return;
    }
    const p = PRESETS[kind];
    up({
      questions: [...p.questions],
      sectionHeaders: [...p.sectionHeaders],
      type: s.type || p.type,
      surveyType: p.surveyType,
      description: s.description || p.description,
      guidanceText: s.guidanceText || p.guidanceText,
    });
    ui.toast(`${p.questions.length}개 문항과 소배너를 불러왔습니다. [진단 저장하기]를 눌러 반영해 주세요.`);
  };

  const uploadQ = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const qs = await parseQuestions(f);
      if (!qs.length) return ui.alert('알림', '엑셀 파일 형식이 올바르지 않거나 데이터가 없습니다.');
      up({ questions: qs });
      ui.alert('업로드 완료', `${qs.length}개의 문항이 임시 저장되었습니다. '진단 저장하기'를 눌러 반영하세요.`);
    } catch { ui.alert('오류', '파일 처리 중 오류가 발생했습니다.'); }
  };

  const preset = (headers: SectionHeader[], label: string) => {
    const total = s.questions.length;
    if (!total) return flash("먼저 상단의 '진단 문항 업로드'을 마친 후 프리셋을 로드하세요.");
    const hs = headers
      .map((h) => ({ ...h, questionIndices: (h.questionIndices || []).filter((i) => i < total) }))
      .filter((h) => h.startIndex < total && h.questionIndices.length > 0);
    up({ sectionHeaders: hs });
    flash(`${label} 기본 소배너 프리셋이 자동 적재되었습니다! 하단 [진단 저장하기]를 눌러 최종 변경 사항을 반영해 주세요.`);
  };

  const addHeader = () => {
    if (!hTitle.trim()) return ui.alert('알림', '소배너 대제목을 입력해주세요.');
    if (!s.questions.length) return ui.alert('알림', '소배너를 추가하기 전에 먼저 진단 문항을 등록해 주세요.');
    if (!hIdx.length) return ui.alert('알림', '소배너를 연결할 진단 문항을 1개 이상 체크해 주세요.');
    const startIndex = Math.min(...hIdx);
    const next = (s.sectionHeaders || []).filter((h) => h.startIndex !== startIndex && h.title !== hTitle.trim());
    next.push({ startIndex, title: hTitle.trim(), subtitle: hSub.trim() || undefined, questionIndices: [...hIdx].sort((a, b) => a - b) });
    next.sort((a, b) => a.startIndex - b.startIndex);
    up({ sectionHeaders: next });
    setHTitle(''); setHSub(''); setHIdx([]);
    ui.alert('반영 완료', `Q${startIndex + 1} 문항 시작점의 소배너가 임시로 반영되었습니다.\n저장을 완료하려면 페이지 하단의 [진단 저장하기] 버튼을 꼭 눌러주세요.`);
  };

  const save = async () => {
    const id = s.id.trim();
    if (!id) return ui.alert('알림', '진단 고유 키를 입력해 주세요. (예: S2026A)');
    if (!exists && sessions.some((x) => x.id === id)) return ui.alert('알림', `이미 사용 중인 진단 고유 키 [${id}] 입니다. 다른 고유 키를 선택하거나 생성해 주세요.`);
    if (!s.title.trim()) return ui.alert('알림', '진단 제목을 입력해 주세요.');
    if (s.startDate > s.endDate) return ui.alert('알림', '종료일이 시작일보다 빠릅니다. 기간을 확인해 주세요.');
    setBusy(true);
    try {
      onSaved(await api.saveSession({ ...s, id, createdAt: s.createdAt || new Date().toISOString() }));
      ui.toast('성공적으로 저장되었습니다.');
    } catch (e) { ui.alert('오류', `데이터베이스 저장에 실패했습니다.\n\n오류: ${e instanceof ApiError ? e.message : String(e)}`); }
    finally { setBusy(false); }
  };

  const ownerOf = (i: number) => (s.sectionHeaders || []).find((h) => h.questionIndices?.includes(i) || (!h.questionIndices && h.startIndex === i));

  return (
    <>
      <button className="back" onClick={onBack}><Icon name="back" className="icon sm" />목록으로 돌아가기</button>

      <section className="card admin-section">
        <div className="row between"><h2>진단 상세 설정</h2></div>
        <div className="grid g2">
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="sid">진단 고유 키 (진단 코드)</label>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input id="sid" type="text" className="mono" value={s.id} disabled={exists} placeholder="예: S2026A"
                onChange={(e) => up({ id: e.target.value.replace(/[^a-zA-Z0-9\-_]/g, '').toUpperCase() })} />
              {!exists && <button type="button" className="btn sec2" onClick={() => up({ id: randomKey() })}>키 무작위 생성</button>}
            </div>
            <span className="help">{exists ? '※ 이미 등록 완료된 동일 키의 기존 진단 세션이 존재하여 키값을 수정할 수 없습니다.' : '※ 대상자 명단 엑셀 업로드 시 매핑할 영문/숫자 형태의 고유 식별자 키입니다. 중복되지 않고 심플한 키를 권장합니다.'}</span>
          </div>
          <div className="field">
            <label htmlFor="stype">진단 분류</label>
            <input id="stype" type="text" value={s.type} onChange={(e) => up({ type: e.target.value })} placeholder="예: 조직문화, 리더십 등" />
          </div>
          <div className="field">
            <label htmlFor="ssurv">진단 구분</label>
            <select id="ssurv" value={s.surveyType} onChange={(e) => up({ surveyType: e.target.value as '일반' | '다면' })}>
              <option value="일반">일반진단 (본인 대상)</option>
              <option value="다면">다면진단 (피진단자 배정 방식)</option>
            </select>
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="stitle">진단 제목</label>
            <input id="stitle" type="text" value={s.title} onChange={(e) => up({ title: e.target.value })} placeholder="진단 제목을 입력하세요" />
          </div>
          <div className="field">
            <label htmlFor="sstart">시작일</label>
            <input id="sstart" type="date" value={s.startDate} onChange={(e) => up({ startDate: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="send">종료일</label>
            <input id="send" type="date" value={s.endDate} onChange={(e) => up({ endDate: e.target.value })} />
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="sdesc">진단 설명</label>
            <textarea id="sdesc" value={s.description} onChange={(e) => up({ description: e.target.value })} placeholder="진단에 대한 안내 문구를 입력하세요" />
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="sguide">좌측 하단 안내문</label>
            <textarea id="sguide" value={s.guidanceText || ''} onChange={(e) => up({ guidanceText: e.target.value })} placeholder="설문 중 좌측 하단에 지속적으로 노출되는 안내문입니다." />
          </div>
        </div>
      </section>

      <section className="card admin-section">
        <div className="row between">
          <h2>진단 문항 업로드</h2>
          <button className="btn sm line" onClick={downloadQuestionTemplate}><Icon name="download" className="icon sm" />양식 다운로드</button>
        </div>
        <div className="grid g2" style={{ gap: 24 }}>
          <div className="stack s16">
            <div className="well stack s8">
              <b className="small">'27년 그룹 통일 문항 (엠아이텍·바스노바 포함 9개사 공통)</b>
              <p className="small muted">2026년 운영 문구 그대로, 문항 ID(q1~)도 같아서 연도별 비교가 됩니다.</p>
              <div className="btns">
                <button className="btn sm" onClick={() => loadDefault('조직문화')}>조직문화 44문항 불러오기</button>
                <button className="btn sm" onClick={() => loadDefault('리더십')}>리더십 31문항 불러오기</button>
              </div>
            </div>
            <p className="small muted">엑셀 파일을 업로드하여 진단 문항을 일괄 등록할 수 있습니다.<br /><b>형식: ID, Type, Text, Options (콤마 구분)</b></p>
            <label className="drop">
              <input type="file" accept=".xlsx,.xls" onChange={uploadQ} />
              <Icon name="upload" /><br />클릭하거나 파일을 드래그하세요
            </label>
          </div>
          <div className="stack s8">
            <b>현재 구성된 문항 ({s.questions.length})</b>
            <div className="scroll-box stack s8">
              {s.questions.map((q, i) => (
                <div className="q-mini" key={q.id + i}>
                  <span className="n">{i + 1}</span>
                  <div style={{ minWidth: 0 }}>
                    <p>{q.text}</p>
                    <div className="row" style={{ marginTop: 4, gap: 4 }}><span className="chip">{q.type}</span>{q.options && q.type !== 'score' && <span className="chip line">{q.options.length} options</span>}<span className="chip line mono">{q.id}</span></div>
                  </div>
                </div>
              ))}
              {!s.questions.length && <div className="empty">등록된 문항이 없습니다.</div>}
            </div>
          </div>
        </div>
      </section>

      <section className="card admin-section">
        <div className="row between">
          <div className="stack s8">
            <h2>진단 소배너 (섹션 헤더) 관리</h2>
            {presetMsg ? <span className="banner info" role="status">{presetMsg}</span> : <p className="small faint">자주 쓰이는 기본 소배너 셋을 로드하거나 아래 폼으로 직접 구성해 주실 수 있습니다.</p>}
          </div>
          <div className="btns">
            <button className="btn sm sec2" onClick={() => preset(LEADERSHIP_HEADERS, '리더십')}>리더십 프리셋 자동 채우기</button>
            <button className="btn sm sec2" onClick={() => preset(CULTURE_HEADERS, '조직문화')}>조직문화 프리셋 자동 채우기</button>
          </div>
        </div>

        <div className="grid g2" style={{ gap: 24 }}>
          <div className="well stack s16">
            <b className="small">소배너 추가 및 수정</b>
            <div className="field">
              <label htmlFor="ht">소배너 대제목 (예: OHI 기반 평가)</label>
              <input id="ht" type="text" value={hTitle} onChange={(e) => setHTitle(e.target.value)} placeholder="예: Ⅰ. 리더십 역량 및 실천 진단" />
            </div>
            <div className="field">
              <label htmlFor="hs">소배너 설명 문구 / 소제목</label>
              <input id="hs" type="text" value={hSub} onChange={(e) => setHSub(e.target.value)} placeholder="예: 경영 및 조직 운영의 지향성과 리더십 정합성을 측정합니다." />
            </div>
            <div className="stack s8">
              <div className="row between">
                <span className="flabel">포함할 진단 문항 선택 ({hIdx.length}개 선택됨)</span>
                <div className="btns">
                  <button type="button" className="btn xs sec2" onClick={() => setHIdx(s.questions.map((_, i) => i))}>전체 선택</button>
                  <button type="button" className="btn xs line" onClick={() => setHIdx([])}>선택 해제</button>
                </div>
              </div>
              <div className="scroll-box check-list" style={{ maxHeight: 220, background: 'var(--surface)', borderRadius: 'var(--r-md)', border: '1px solid var(--border)', padding: 6 }}>
                {s.questions.map((q, i) => {
                  const owner = ownerOf(i);
                  return (
                    <label key={q.id + i}>
                      <input type="checkbox" checked={hIdx.includes(i)} onChange={(e) => setHIdx(e.target.checked ? [...hIdx, i] : hIdx.filter((x) => x !== i))} />
                      <span style={{ minWidth: 0 }}>
                        <b className="mono">Q{String(i + 1).padStart(2, '0')}</b>{owner && owner.title !== hTitle && <span className="chip line" style={{ marginLeft: 6 }}>소속: {owner.title}</span>}
                        <span className="faint" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.text}</span>
                      </span>
                    </label>
                  );
                })}
                {!s.questions.length && <div className="empty">등록된 문항이 없습니다.</div>}
              </div>
              <span className="help small faint">체크한 문항 목록 중 첫 번째 문항 위에 이 소배너(섹션 헤더)가 생성됩니다.</span>
            </div>
            <button type="button" className="btn sec2 block" onClick={addHeader}>소배너 임시 등록 및 적용</button>
          </div>

          <div className="stack s8">
            <b>등록 완료된 소배너 목록 ({s.sectionHeaders?.length || 0})</b>
            <div className="scroll-box stack s8" style={{ maxHeight: 460 }}>
              {(s.sectionHeaders || []).map((h) => (
                <div className="card tight flat stack s8" key={h.startIndex}>
                  <div className="row between">
                    <span className="chip line">Q{h.startIndex + 1} 문항에서 시작 · 총 {h.questionIndices?.length || 1}개 문항 커버</span>
                    <div className="btns">
                      <button className="btn xs ghost" onClick={() => { setHTitle(h.title); setHSub(h.subtitle || ''); setHIdx(h.questionIndices || [h.startIndex]); }}>불러오기</button>
                      <button className="btn xs ghost" style={{ color: 'var(--bad)' }} onClick={() => up({ sectionHeaders: (s.sectionHeaders || []).filter((x) => x.startIndex !== h.startIndex) })}>삭제</button>
                    </div>
                  </div>
                  <p className="tiny faint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>기초 시작문항: {s.questions[h.startIndex]?.text || `${h.startIndex + 1}번째 문항`}</p>
                  <div className="section-head" style={{ margin: 0 }}>
                    <h2 style={{ fontSize: 15 }}>{h.title}</h2>
                    {h.subtitle && <p>{h.subtitle}</p>}
                  </div>
                </div>
              ))}
              {!s.sectionHeaders?.length && (
                <div className="empty">
                  지정된 소배너가 없습니다.<br /><span className="small">[리더십 프리셋 자동 채우기] 또는 [조직문화 프리셋 자동 채우기] 버튼을 활용하거나 직접 좌측 폼으로 만들어 주실 수 있습니다.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="btns" style={{ justifyContent: 'center', padding: '16px 0 32px' }}>
        <button className="btn line" onClick={onBack}>취소</button>
        <button className="btn" style={{ minWidth: 200 }} onClick={save} disabled={busy}>{busy ? '저장 중…' : '진단 저장하기'}</button>
      </div>
    </>
  );
}
