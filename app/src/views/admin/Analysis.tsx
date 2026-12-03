import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { api, ApiError } from '../../api';
import { ANALYSIS_RULES, compareYears, runAnalysis, type AnalysisResult, type TrendRow } from '../../analysis';
import { exportAnalysis, fmtP } from '../../analysisExcel';
import { convertLegacyRows, dedupeResults, type LegacyFileReport } from '../../legacy';
import { PRESETS, withMeta } from '../../seed';
import type { Assignment, SurveyResult, SurveySession } from '../../types';
import { Icon, useUI } from '../../ui';

interface Props {
  sessions: SurveySession[];
  assignments: Assignment[];
  setSessions: (s: SurveySession[]) => void;
}

const f2 = (v: number | null | undefined) => (v === null || v === undefined ? '-' : v.toFixed(2));
const f1 = (v: number | null | undefined) => (v === null || v === undefined ? '-' : v.toFixed(1));
const fr = (v: number | null | undefined) => (v === null || v === undefined ? '-' : v.toFixed(3).replace(/^(-?)0\./, '$1.'));
const isCulture = (s: SurveySession) => s.surveyType === '일반' && s.questions.some((q) => q.area === '총동기지수' || q.area === '방향성');
const isLeader = (s: SurveySession) => s.surveyType === '다면';
const byStart = (a: SurveySession, b: SurveySession) => (b.startDate || '').localeCompare(a.startDate || '') || b.id.localeCompare(a.id);
const verdictChip = (v: string) => (v === '강하게 확인' ? 'ok' : v === '확인' ? 'acc' : v === '기각' ? 'bad' : '');

type Tab = '요약' | '회사별' | '가설 검증' | '핵심 문항' | '예외·자기인식' | '조직별' | '리더별' | '인구통계' | '전년 대비' | '데이터 점검';

export default function Analysis({ sessions: raw, assignments, setSessions }: Props) {
  const ui = useUI();
  const sessions = useMemo(() => raw.map(withMeta), [raw]);
  const cultures = useMemo(() => sessions.filter(isCulture).sort(byStart), [sessions]);
  const leadersS = useMemo(() => sessions.filter(isLeader).sort(byStart), [sessions]);
  const [cId, setCId] = useState('');
  const [lId, setLId] = useState('');
  const [pcId, setPcId] = useState('');
  const [plId, setPlId] = useState('');
  useEffect(() => {
    if (!cId && cultures[0]) setCId(cultures[0].id);
    if (!lId && leadersS[0]) setLId(leadersS[0].id);
  }, [cultures, leadersS]); // eslint-disable-line react-hooks/exhaustive-deps

  const [busy, setBusy] = useState('');
  const [res, setRes] = useState<AnalysisResult | null>(null);
  const [trend, setTrend] = useState<TrendRow[] | null>(null);
  const [prevLabel, setPrevLabel] = useState('');
  const [tab, setTab] = useState<Tab>('요약');

  const fetchPair = async (cid: string, lid: string) => {
    const cs = sessions.find((s) => s.id === cid), ls = sessions.find((s) => s.id === lid);
    const [cr, lr] = await Promise.all([cs ? api.exportResults(cs.id) : Promise.resolve(null), ls ? api.exportResults(ls.id) : Promise.resolve(null)]);
    return runAnalysis({ culture: cs && cr ? { session: cs, results: cr } : undefined, leader: ls && lr ? { session: ls, results: lr } : undefined, assignments });
  };

  const run = async () => {
    if (!cId && !lId) return ui.alert('알림', '조직문화 또는 리더십 진단을 하나 이상 골라 주세요.');
    setBusy('응답을 불러와 계산하는 중입니다…');
    try {
      const r = await fetchPair(cId, lId);
      setRes(r);
      if (pcId || plId) {
        const p = await fetchPair(pcId, plId);
        setTrend(compareYears(p, r));
        setPrevLabel([pcId, plId].filter(Boolean).join('·'));
      } else { setTrend(null); setPrevLabel(''); }
      setTab('요약');
    } catch (e) { ui.alert('오류', e instanceof ApiError ? e.message : `분석 중 오류가 발생했습니다: ${(e as Error).message}`); }
    finally { setBusy(''); }
  };

  const opt = (list: SurveySession[]) => list.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.id})</option>);
  const tabs: Tab[] = ['요약', '회사별', '가설 검증', '핵심 문항', '예외·자기인식', '조직별', '리더별', '인구통계', ...(trend ? (['전년 대비'] as Tab[]) : []), '데이터 점검'];

  return (
    <>
      <section className="card admin-section stack s16">
        <div className="row between">
          <div className="stack s8">
            <h2 className="row" style={{ gap: 8 }}><Icon name="chart" />분석할 진단</h2>
            <p className="small faint">조직문화와 리더십 진단을 고르면 '26 보고서와 같은 산식으로 계산합니다. 한쪽만 골라도 됩니다. 계산은 이 브라우저 안에서만 합니다.</p>
          </div>
          <div className="btns">
            <button className="btn sm" onClick={run} disabled={!!busy}><Icon name="chart" className="icon sm" />분석 실행</button>
            <button className="btn sm line" onClick={() => res && exportAnalysis(res, trend, prevLabel)} disabled={!res || !!busy}><Icon name="download" className="icon sm" />분석 엑셀 다운로드</button>
          </div>
        </div>
        <div className="grid g4 an-pick">
          <div className="field"><label htmlFor="an-c">조직문화 진단</label>
            <select id="an-c" value={cId} onChange={(e) => setCId(e.target.value)}><option value="">선택 안 함</option>{opt(cultures)}</select></div>
          <div className="field"><label htmlFor="an-l">리더십 진단</label>
            <select id="an-l" value={lId} onChange={(e) => setLId(e.target.value)}><option value="">선택 안 함</option>{opt(leadersS)}</select></div>
          <div className="field"><label htmlFor="an-pc">비교할 지난 조직문화</label>
            <select id="an-pc" value={pcId} onChange={(e) => setPcId(e.target.value)}><option value="">비교 안 함</option>{opt(cultures.filter((s) => s.id !== cId))}</select></div>
          <div className="field"><label htmlFor="an-pl">비교할 지난 리더십</label>
            <select id="an-pl" value={plId} onChange={(e) => setPlId(e.target.value)}><option value="">비교 안 함</option>{opt(leadersS.filter((s) => s.id !== lId))}</select></div>
        </div>
        {busy && <div className="empty">{busy}</div>}
      </section>

      {res && !busy && (
        <section className="card admin-section stack s16">
          <div className="tabs" role="tablist" aria-label="분석 결과">
            {tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}
          </div>
          {tab === '요약' && <Summary r={res} />}
          {tab === '회사별' && <Companies r={res} />}
          {tab === '가설 검증' && <Hypotheses r={res} />}
          {tab === '핵심 문항' && <Drivers r={res} />}
          {tab === '예외·자기인식' && <Exceptions r={res} />}
          {tab === '조직별' && <Orgs r={res} />}
          {tab === '리더별' && <Leaders r={res} />}
          {tab === '인구통계' && <Demo r={res} />}
          {tab === '전년 대비' && trend && <Trend rows={trend} label={prevLabel} />}
          {tab === '데이터 점검' && <Checks r={res} />}
        </section>
      )}

      <LegacyImport sessions={raw} setSessions={setSessions} />
    </>
  );
}

/* ---------- 요약 ---------- */
function Summary({ r }: { r: AnalysisResult }) {
  const c = r.group.culture, l = r.group.leader;
  return (
    <div className="stack s16">
      <div className="kpis">
        <div className="kpi"><span className="kpi-l">조직문화 종합</span><span className="kpi-v">{f2(c?.total)}</span><span className="kpi-s">응답 {c?.n ?? 0}명 · 6점 척도</span></div>
        <div className="kpi"><span className="kpi-l">OHI</span><span className="kpi-v">{f2(c?.ohi)}</span><span className="kpi-s">핵심가치 {f2(c?.cv)}</span></div>
        <div className="kpi"><span className="kpi-l">총동기지수</span><span className="kpi-v">{f1(c?.tomo)}</span><span className="kpi-s">즐거움·의미·성장 − 압박·타성</span></div>
        <div className="kpi"><span className="kpi-l">리더십 타인 종합</span><span className="kpi-v">{f2(l?.others)}</span><span className="kpi-s">타인 응답 {l?.othersN ?? 0}건 · 추천지수 {f2(l?.rec)}</span></div>
      </div>
      {c && (
        <div className="tbl-wrap"><table>
          <thead><tr><th>구분</th><th className="r">인원</th><th className="r">조직문화 종합</th></tr></thead>
          <tbody>
            <tr><td>직책자</td><td className="r mono">{c.mgrN}</td><td className="r mono">{f2(c.mgr)}</td></tr>
            <tr><td>구성원</td><td className="r mono">{c.memN}</td><td className="r mono">{f2(c.mem)}</td></tr>
            <tr><td><b>직책자 − 구성원 Gap</b></td><td /><td className="r mono"><b>{f2(c.gap)}</b></td></tr>
          </tbody>
        </table></div>
      )}
      {l && (
        <div className="tbl-wrap"><table>
          <thead><tr><th>리더십 영역(타인 응답)</th><th className="r">점수</th></tr></thead>
          <tbody>
            <tr><td>OHI(리더십·조정과 통제)</td><td className="r mono">{f2(l.ohi)}</td></tr>
            <tr><td>핵심가치</td><td className="r mono">{f2(l.cv)}</td></tr>
            <tr><td>디레일러(높을수록 위험 낮음)</td><td className="r mono">{f2(l.derailer)}</td></tr>
            <tr><td>육성·코칭</td><td className="r mono">{f2(l.coaching)}</td></tr>
            <tr><td>추천지수</td><td className="r mono">{f2(l.rec)}</td></tr>
            <tr><td>리더 본인 평가({l.selfN}명)</td><td className="r mono">{f2(l.self)}</td></tr>
          </tbody>
        </table></div>
      )}
      <p className="tiny faint">직책자는 직책에 {ANALYSIS_RULES.managerKeywords.join('·')}이(가) 들어간 사람입니다. 리더십 대표값은 본인을 뺀 상사·동료·구성원 응답 전체의 평균입니다.</p>
    </div>
  );
}

/* ---------- 회사별 ---------- */
function Companies({ r }: { r: AnalysisResult }) {
  const g = r.group.culture, gl = r.group.leader;
  const low = (v: number | null, base: number | null | undefined) => (v !== null && base != null && v < base ? { color: 'var(--warn)' } : undefined);
  const areas = r.areaNames.culture;
  return (
    <div className="stack s16">
      <div className="tbl-wrap"><table>
        <thead><tr><th>그룹사</th><th className="r">응답</th><th className="r">종합</th>{areas.map((a) => <th key={a} className="r">{a}</th>)}<th className="r">핵심가치</th><th className="r">ToMo</th><th className="r">리더십</th><th className="r">추천</th><th className="r">육성·코칭</th></tr></thead>
        <tbody>
          {r.companies.map((c) => (
            <tr key={c.co}>
              <td>{c.co}</td><td className="r mono">{c.cultureN}</td>
              <td className="r mono" style={low(c.total, g?.total)}>{f2(c.total)}</td>
              {areas.map((a) => <td key={a} className="r mono" style={low(c.areas[a] ?? null, g?.areas[a])}>{f2(c.areas[a])}</td>)}
              <td className="r mono" style={low(c.cv, g?.cv)}>{f2(c.cv)}</td>
              <td className="r mono" style={low(c.tomo, g?.tomo)}>{f1(c.tomo)}</td>
              <td className="r mono" style={low(c.leadership, gl?.others)}>{f2(c.leadership)}</td>
              <td className="r mono" style={low(c.rec, gl?.rec)}>{f2(c.rec)}</td>
              <td className="r mono" style={low(c.coaching, gl?.coaching)}>{f2(c.coaching)}</td>
            </tr>
          ))}
          <tr><td><b>그룹</b></td><td className="r mono">{g?.n ?? 0}</td><td className="r mono"><b>{f2(g?.total)}</b></td>{areas.map((a) => <td key={a} className="r mono">{f2(g?.areas[a])}</td>)}<td className="r mono">{f2(g?.cv)}</td><td className="r mono">{f1(g?.tomo)}</td><td className="r mono"><b>{f2(gl?.others)}</b></td><td className="r mono">{f2(gl?.rec)}</td><td className="r mono">{f2(gl?.coaching)}</td></tr>
        </tbody>
      </table></div>
      <p className="tiny faint">주황 글자는 그룹 평균보다 낮은 값입니다.{r.companyCorr && r.companyCorr.r !== null && ` 회사 단위 상관(조직문화 종합 × 리더십 타인 종합): r = ${fr(r.companyCorr.r)}, ${r.companyCorr.n}개사 — 회사 수가 적어 참고치입니다.`}</p>
    </div>
  );
}

/* ---------- 가설 ---------- */
function Hypotheses({ r }: { r: AnalysisResult }) {
  return (
    <div className="stack s16">
      <div className="tbl-wrap"><table>
        <thead><tr><th>가설</th><th>수준</th><th>x → y</th><th className="r">n</th><th className="r">r</th><th className="r">p</th><th className="r">ρ</th><th>판정</th></tr></thead>
        <tbody>
          {r.hypotheses.map((h, i) => (
            <tr key={i}>
              <td><b>{h.id}</b> <span className="small">{h.title}</span>{h.extra && <div className="tiny faint">{h.extra}</div>}</td>
              <td className="small">{h.level}</td>
              <td className="small">{h.x} → {h.y}</td>
              <td className="r mono">{h.c.n}</td><td className="r mono">{fr(h.c.r)}</td><td className="r mono">{fmtP(h.c.p)}</td><td className="r mono">{fr(h.c.rho)}</td>
              <td><span className={`chip ${verdictChip(h.verdict)}`}>{h.verdict}</span></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="tiny faint">상관은 함께 움직이는 정도이며 원인과 결과를 뜻하지 않습니다. 판정: p &lt; .05이고 r ≥ .5 강하게 확인 · p &lt; .05이고 r &gt; 0 확인 · 그 외 기각. 조직 연구에서 r ≥ .26이면 큰 효과로 봅니다(Bosco et al., 2015). ②③의 조직문화·총동기지수는 그 리더를 평가한 구성원들이 조직문화 진단에서 응답한 값입니다.</p>
    </div>
  );
}

/* ---------- 핵심 문항 ---------- */
function Drivers({ r }: { r: AnalysisResult }) {
  const targets = [...new Set(r.drivers.map((d) => d.target))];
  const [t, setT] = useState(targets[0] || '');
  const scopes = [...new Set(r.drivers.filter((d) => d.target === t).map((d) => d.scope))];
  const [sc, setSc] = useState('그룹');
  const list = r.drivers.filter((d) => d.target === t && d.scope === (scopes.includes(sc) ? sc : '그룹')).slice(0, ANALYSIS_RULES.driverTop);
  if (!targets.length) return <div className="empty">계산할 응답이 없습니다.</div>;
  return (
    <div className="stack s16">
      <div className="row">
        <div className="field" style={{ width: 200 }}><label htmlFor="dr-t">목표 지표</label><select id="dr-t" value={t} onChange={(e) => setT(e.target.value)}>{targets.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="field" style={{ width: 220 }}><label htmlFor="dr-s">범위</label><select id="dr-s" value={sc} onChange={(e) => setSc(e.target.value)}>{scopes.map((x) => <option key={x}>{x}</option>)}</select></div>
      </div>
      <div className="tbl-wrap"><table>
        <thead><tr><th className="r">순위</th><th>문항</th><th>측정요소</th><th className="r">n</th><th className="r">r</th><th className="r">ρ</th></tr></thead>
        <tbody>{list.map((d) => (
          <tr key={d.qid}><td className="r mono">{d.rank}</td><td className="small">{d.qid} · {d.text}</td><td className="small">{d.area} · {d.factor}</td><td className="r mono">{d.c.n}</td><td className="r mono">{fr(d.c.r)}</td><td className="r mono">{fr(d.c.rho)}</td></tr>
        ))}</tbody>
      </table></div>
      <p className="tiny faint">문항 점수와 목표 지표의 상관이 높은 순서입니다(상위 {ANALYSIS_RULES.driverTop}개, 전체는 엑셀). 회사별은 응답 {ANALYSIS_RULES.driverMinCompany}명 이상인 회사만 계산합니다. 여러 문항을 한꺼번에 검정한 데 따른 보정은 하지 않았습니다. 추천지수의 핵심 문항에는 추천지수 문항 자체를 넣지 않습니다.</p>
    </div>
  );
}

/* ---------- 예외·자기인식 ---------- */
function Exceptions({ r }: { r: AnalysisResult }) {
  return (
    <div className="stack s24">
      <div className="stack s8">
        <b>예외 팀·리더</b>
        <div className="tbl-wrap"><table>
          <thead><tr><th>구분</th><th>방향</th><th>대상</th><th>그룹사</th><th className="r">n</th><th className="r">x</th><th className="r">실제 y</th><th className="r">예상 y</th><th className="r">z</th></tr></thead>
          <tbody>
            {r.exceptions.map((e, i) => (
              <tr key={i}><td>{e.kind}</td><td><span className={`chip ${e.dir === '기대 이상' ? 'ok' : 'warn'}`}>{e.dir}</span></td><td>{e.name}</td><td>{e.co}</td><td className="r mono">{e.n}</td><td className="r mono">{f2(e.x)}</td><td className="r mono">{f2(e.y)}</td><td className="r mono">{f2(e.predicted)}</td><td className="r mono">{f2(e.z)}</td></tr>
            ))}
            {!r.exceptions.length && <tr><td colSpan={9} className="faint" style={{ textAlign: 'center' }}>조건을 채우는 팀·리더가 3개 미만입니다.</td></tr>}
          </tbody>
        </table></div>
        <p className="tiny faint">팀: 조직문화 종합으로 예상한 총동기지수보다 얼마나 높고 낮은지(응답 {ANALYSIS_RULES.exceptionMin}명 이상 팀). 리더: 리더십 종합(추천지수 제외)으로 예상한 추천지수와의 차이(구성원 {ANALYSIS_RULES.exceptionMin}명 이상). 개인 판정이 아니라 인터뷰 우선순위입니다.</p>
      </div>
      <div className="stack s8">
        <b>자기인식 유형</b>
        <div className="tbl-wrap"><table>
          <thead><tr><th>유형</th><th className="r">인원</th><th className="r">구성원 평가 리더십</th><th className="r">구성원의 조직문화</th><th className="r">구성원의 ToMo</th></tr></thead>
          <tbody>{r.selfTypes.map((t) => <tr key={t.type}><td>{t.type}</td><td className="r mono">{t.n}</td><td className="r mono">{f2(t.member)}</td><td className="r mono">{f2(t.orgCulture)}</td><td className="r mono">{f1(t.orgTomo)}</td></tr>)}</tbody>
        </table></div>
        <p className="tiny faint">본인 평가 − 구성원 평가(리더십 종합)가 +{ANALYSIS_RULES.selfGap}보다 크면 과대평가, −{ANALYSIS_RULES.selfGap}보다 작으면 과소평가입니다.</p>
      </div>
    </div>
  );
}

/* ---------- 조직별 ---------- */
function useFilter<T>(rows: T[], co: (x: T) => string, text: (x: T) => string) {
  const [c, setC] = useState('전체');
  const [q, setQ] = useState('');
  const cos = [...new Set(rows.map(co))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko'));
  const view = rows.filter((x) => (c === '전체' || co(x) === c) && (!q.trim() || text(x).toLowerCase().includes(q.trim().toLowerCase())));
  const bar = (
    <div className="row">
      <div className="field" style={{ width: 200 }}><label htmlFor="flt-c">그룹사</label><select id="flt-c" value={c} onChange={(e) => setC(e.target.value)}><option>전체</option>{cos.map((x) => <option key={x}>{x}</option>)}</select></div>
      <div className="field" style={{ width: 240 }}><label htmlFor="flt-q">검색</label><input id="flt-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·본부·팀" /></div>
      <span className="chip" style={{ alignSelf: 'flex-end', marginBottom: 8 }}>{view.length}건</span>
    </div>
  );
  return { view, bar };
}

function Orgs({ r }: { r: AnalysisResult }) {
  const [level, setLevel] = useState<'회사' | '본부' | '팀'>('본부');
  const rows = r.orgs.filter((o) => o.level === level);
  const { view, bar } = useFilter(rows, (o) => o.co, (o) => `${o.co} ${o.hq} ${o.team}`);
  return (
    <div className="stack s16">
      <div className="row">{(['회사', '본부', '팀'] as const).map((l) => <button key={l} className={`btn xs ${level === l ? '' : 'line'}`} onClick={() => setLevel(l)}>{l} ({r.orgs.filter((o) => o.level === l).length})</button>)}</div>
      {bar}
      <div className="tbl-wrap" style={{ maxHeight: 560, overflowY: 'auto' }}><table>
        <thead><tr><th>조직</th><th className="r">응답</th><th className="r">종합</th><th className="r">OHI</th><th className="r">핵심가치</th><th className="r">ToMo</th><th className="r">직책자</th><th className="r">구성원</th><th className="r">Gap</th><th className="r">회사 내 순위</th></tr></thead>
        <tbody>{view.map((o) => (
          <tr key={o.key}>
            <td className="small">{o.co}{o.hq && ` · ${o.hq}`}{o.team && ` · ${o.team}`}</td>
            <td className="r mono">{o.n}</td><td className="r mono">{f2(o.total)}</td><td className="r mono">{f2(o.ohi)}</td><td className="r mono">{f2(o.cv)}</td><td className="r mono">{f1(o.tomo)}</td>
            <td className="r mono">{f2(o.mgrTotal)} <span className="tiny faint">({o.mgrN})</span></td><td className="r mono">{f2(o.memTotal)} <span className="tiny faint">({o.memN})</span></td>
            <td className="r mono">{f2(o.gap)}</td><td className="r mono">{o.rank ? `${o.rank}/${o.rankOf}` : '-'}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <p className="tiny faint">영역별 점수는 엑셀 '조직별' 시트에 있습니다. 팀은 회사·본부·팀 조합 그대로 묶습니다(팀 이름이 본부와 같아도 하나의 팀).</p>
    </div>
  );
}

/* ---------- 리더별 ---------- */
function Leaders({ r }: { r: AnalysisResult }) {
  const { view, bar } = useFilter(r.leaders, (l) => l.co, (l) => `${l.name} ${l.empId} ${l.hq} ${l.team}`);
  return (
    <div className="stack s16">
      {bar}
      <div className="tbl-wrap" style={{ maxHeight: 560, overflowY: 'auto' }}><table>
        <thead><tr><th>리더</th><th>소속</th><th className="r">본인</th><th className="r">상사</th><th className="r">동료</th><th className="r">구성원</th><th className="r">타인 종합</th><th className="r">추천</th><th className="r">Gap</th><th>자기인식</th><th className="r">회사 내 순위</th><th className="r">그룹 백분위</th></tr></thead>
        <tbody>{view.map((l) => (
          <tr key={l.empId}>
            <td><b className="small">{l.name}</b> <span className="tiny faint mono">{l.empId}</span><div className="tiny faint">{l.직책}</div></td>
            <td className="small">{l.co} {l.hq} {l.team}</td>
            {(['본인', '상사', '동료', '구성원'] as const).map((k) => <td key={k} className="r mono">{f2(l.rel[k].total)} <span className="tiny faint">({l.rel[k].n})</span></td>)}
            <td className="r mono"><b>{f2(l.others)}</b></td><td className="r mono">{f2(l.rec)}</td><td className="r mono">{f2(l.gap)}</td>
            <td>{l.selfType ? <span className={`chip ${l.selfType === '과대평가' ? 'warn' : l.selfType === '과소평가' ? 'acc' : ''}`}>{l.selfType}</span> : '-'}</td>
            <td className="r mono">{l.rankInCo ? `${l.rankInCo}/${l.rankOf}` : '-'}</td><td className="r mono">{f1(l.pctInGroup)}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <p className="tiny faint">괄호는 응답 수입니다. 순위·백분위는 구성원 응답이 {ANALYSIS_RULES.rankMinMembers}명 이상인 리더만 타인 종합 기준으로 매깁니다. 영역 점수·담당 조직 값은 엑셀 '리더별' 시트에 있습니다.</p>
    </div>
  );
}

/* ---------- 인구통계 ---------- */
function Demo({ r }: { r: AnalysisResult }) {
  const scopes = [...new Set(r.demographics.map((d) => d.scope))];
  const [sc, setSc] = useState('그룹');
  const rows = r.demographics.filter((d) => d.scope === sc);
  const dims = [...new Set(rows.map((d) => d.dim))];
  if (!scopes.length) return <div className="empty">조직문화 진단을 고르면 계산합니다.</div>;
  return (
    <div className="stack s16">
      <div className="field" style={{ width: 220 }}><label htmlFor="dm-s">범위</label><select id="dm-s" value={sc} onChange={(e) => setSc(e.target.value)}>{scopes.map((x) => <option key={x}>{x}</option>)}</select></div>
      <div className="grid g2">
        {dims.map((dim) => (
          <div key={dim} className="tbl-wrap"><table>
            <thead><tr><th>{dim}</th><th className="r">응답</th><th className="r">조직문화 종합</th><th className="r">ToMo</th></tr></thead>
            <tbody>{rows.filter((d) => d.dim === dim).map((d) => <tr key={d.value}><td>{d.value}</td><td className="r mono">{d.n}</td><td className="r mono">{f2(d.total)}</td><td className="r mono">{f1(d.tomo)}</td></tr>)}</tbody>
          </table></div>
        ))}
      </div>
    </div>
  );
}

/* ---------- 전년 대비 ---------- */
function Trend({ rows, label }: { rows: TrendRow[]; label: string }) {
  const [scope, setScope] = useState('그룹');
  const scopes = [...new Set(rows.map((t) => t.scope))];
  const view = rows.filter((t) => t.scope === scope);
  return (
    <div className="stack s16">
      <div className="row">{scopes.map((s) => <button key={s} className={`btn xs ${scope === s ? '' : 'line'}`} onClick={() => setScope(s)}>{s}</button>)}</div>
      <div className="tbl-wrap" style={{ maxHeight: 560, overflowY: 'auto' }}><table>
        <thead><tr><th>대상</th><th>지표</th><th className="r">이전({label})</th><th className="r">이번</th><th className="r">변화</th></tr></thead>
        <tbody>{view.map((t, i) => (
          <tr key={i}><td className="small">{t.name}</td><td className="small">{t.metric}</td><td className="r mono">{f2(t.prev)}</td><td className="r mono">{f2(t.cur)}</td>
            <Delta v={t.delta} /></tr>
        ))}</tbody>
      </table></div>
      <p className="tiny faint">본부·팀은 이름이 같은 조직끼리, 리더는 사번이 같은 사람끼리 비교합니다. 조직 개편으로 이름이 바뀐 곳이나 리더가 바뀐 경우는 '(신규)'와 '(이번 진단에 없음)'으로 따로 표시됩니다.</p>
    </div>
  );
}

function Delta({ v }: { v: number | null }) {
  if (v === null) return <td className="r mono">-</td>;
  const r = Math.round(v * 100) / 100;
  const txt = r === 0 ? '0.00' : (r > 0 ? '+' : '') + r.toFixed(2);
  return <td className="r mono" style={{ color: r < 0 ? 'var(--warn)' : r > 0 ? 'var(--ok)' : undefined }}>{txt}</td>;
}

/* ---------- 데이터 점검 ---------- */
function Checks({ r }: { r: AnalysisResult }) {
  const k = r.checks;
  const failed = r.leaders.filter((l) => l.matchNote);
  return (
    <div className="stack s16">
      <div className="kpis">
        <div className="kpi"><span className="kpi-l">조직문화 응답</span><span className="kpi-v">{k.cultureN}</span><span className="kpi-s">핵심가치 없음 {k.partialCV} · ToMo 제외 {k.tomoMissing}</span></div>
        <div className="kpi"><span className="kpi-l">리더십 응답</span><span className="kpi-v">{k.leaderResponses}</span><span className="kpi-s">타인 {k.othersResponses}</span></div>
        <div className="kpi"><span className="kpi-l">리더</span><span className="kpi-v">{k.leaders}</span><span className="kpi-s">구성원 응답 없음 {k.leadersNoMembers}</span></div>
        <div className="kpi"><span className="kpi-l">담당 조직 매칭</span><span className="kpi-v">{k.matched}<small>/{k.leaders}</small></span><span className="kpi-s">실패 {k.unmatched}</span></div>
      </div>
      <div className="grid g2">
        <div className="tbl-wrap"><table>
          <thead><tr><th>직책</th><th>담당 단위</th><th className="r">리더</th></tr></thead>
          <tbody>{k.titleMap.map((t) => <tr key={t.직책 + t.level}><td>{t.직책}</td><td>{t.level}</td><td className="r mono">{t.n}</td></tr>)}</tbody>
        </table></div>
        <div className="tbl-wrap"><table>
          <thead><tr><th>항목</th><th>값</th></tr></thead>
          <tbody>{r.log.map((x) => <tr key={x.item}><td className="small">{x.item}</td><td className="small mono">{x.value}</td></tr>)}</tbody>
        </table></div>
      </div>
      {failed.length > 0 && (
        <div className="tbl-wrap"><table>
          <thead><tr><th>담당 조직을 찾지 못한 리더</th><th>소속·직책</th><th>사유</th><th>비슷한 이름</th></tr></thead>
          <tbody>{failed.map((l) => <tr key={l.empId}><td>{l.name} <span className="tiny faint mono">{l.empId}</span></td><td className="small">{l.co} {l.hq} {l.team} · {l.직책 || '-'}</td><td className="small">{l.matchNote}</td><td className="small">{l.candidates.join(', ') || '-'}</td></tr>)}</tbody>
        </table></div>
      )}
      <p className="tiny faint">담당 단위는 직책으로 정합니다: {ANALYSIS_RULES.companyLeadKeywords.join('·')} → 회사, {ANALYSIS_RULES.hqLeadKeywords.join('·')} → 본부, 그 외 → 팀. 맞지 않는 직책이 있으면 알려 주세요.</p>
    </div>
  );
}

/* ---------- 지난 진단 가져오기 ---------- */
function LegacyImport({ sessions, setSessions }: { sessions: SurveySession[]; setSessions: (s: SurveySession[]) => void }) {
  const ui = useUI();
  const [type, setType] = useState<'조직문화' | '리더십'>('조직문화');
  const [key, setKey] = useState('C2026');
  const [title, setTitle] = useState('2026 조직문화 진단');
  const [start, setStart] = useState('2026-06-23');
  const [end, setEnd] = useState('2026-07-13');
  const [reports, setReports] = useState<LegacyFileReport[]>([]);
  const [results, setResults] = useState<SurveyResult[]>([]);
  const [dups, setDups] = useState(0);
  const [warn, setWarn] = useState<string[]>([]);
  const [progress, setProgress] = useState('');

  const changeType = (t: '조직문화' | '리더십') => {
    setType(t);
    setKey(t === '조직문화' ? 'C2026' : 'L2026');
    setTitle(t === '조직문화' ? '2026 조직문화 진단' : '2026 리더십 다면진단');
    setReports([]); setResults([]);
  };
  const existing = sessions.find((s) => s.id === key.trim());
  const target = (): SurveySession => existing || {
    id: key.trim(), title: title.trim(), ...PRESETS[type], questions: [...PRESETS[type].questions], sectionHeaders: [...PRESETS[type].sectionHeaders],
    startDate: start, endDate: end, createdAt: '',
  };

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    if (!key.trim()) return ui.alert('알림', '진단 키를 먼저 입력해 주세요.');
    const s = target();
    if (existing && (existing.surveyType === '다면') !== (type === '리더십')) return ui.alert('알림', `${key}는 ${existing.surveyType} 진단입니다. 유형을 맞춰 주세요.`);
    const all: SurveyResult[] = [], reps: LegacyFileReport[] = [], w: string[] = [];
    try {
      for (const f of Array.from(files)) {
        const wb = XLSX.read(await f.arrayBuffer());
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
        if (!rows.length) { w.push(`${f.name}: 데이터가 없습니다.`); continue; }
        const multi = Object.keys(rows[0]).includes('피진단자 사번');
        if (multi !== (type === '리더십')) { w.push(`${f.name}: ${multi ? '다면' : '일반'} 진단 파일이라 건너뜁니다.`); continue; }
        if (rows.some((r) => String(r['직책']).includes('CEO'))) w.push(`${f.name}: 그룹 CEO 응답이 들어 있습니다. 다른 리더와 섞지 않으려면 별도 진단 키(예: L2026C)로 가져오세요.`);
        const { results: rs, report } = convertLegacyRows(rows, s, f.name);
        all.push(...rs); reps.push(report);
      }
    } catch (e) { return ui.alert('파일 오류', (e as Error).message); }
    const d = dedupeResults(all);
    setReports(reps); setResults(d.results); setDups(d.duplicates); setWarn(w);
  };

  const doImport = async () => {
    const s = target();
    if (!s.title) return ui.alert('알림', '진단 제목을 입력해 주세요.');
    const ok = await ui.confirm({ title: '지난 진단 가져오기', message: `${s.id} · ${s.title}에 응답 ${results.length}건을 넣습니다.${existing ? '' : '\n진단 세션을 새로 만듭니다(종료된 기간이라 임직원 화면에는 보이지 않습니다).'}\n이미 있는 응답은 건너뜁니다.`, confirmText: '가져오기', cancelText: '취소' });
    if (!ok) return;
    try {
      if (!existing) { setProgress('진단 세션을 만드는 중…'); setSessions(await api.saveSession(s)); }
      let added = 0, skipped = 0;
      for (let i = 0; i < results.length; i += 400) {
        setProgress(`가져오는 중… ${Math.min(i + 400, results.length)}/${results.length}`);
        const r = await api.importResults(s.id, results.slice(i, i + 400));
        added += r.added; skipped += r.skipped;
      }
      setProgress('');
      setReports([]); setResults([]);
      ui.alert('가져오기 완료', `${s.id}: ${added}건 추가, ${skipped}건은 이미 있어 건너뛰었습니다.\n위 '분석할 진단'에서 고를 수 있습니다.`);
    } catch (e) { setProgress(''); ui.alert('오류', (e as Error).message); }
  };

  return (
    <details className="card admin-section an-import">
      <summary className="row between"><b className="row" style={{ gap: 8 }}><Icon name="upload" />지난 진단 결과 가져오기</b><span className="small faint">예전 플랫폼 결과 엑셀('26) → 지난 진단 세션</span></summary>
      <div className="stack s16" style={{ marginTop: 16 }}>
        <p className="small faint">예전 플랫폼에서 내려받은 결과 엑셀을 그대로 올리면 됩니다. 엠아이텍·바스노바 '26 파일(핵심가치 13문항)은 핵심가치 응답만 비우고 나머지를 같은 문항으로 옮깁니다. 같은 응답을 다시 올려도 두 번 들어가지 않습니다.</p>
        <div className="grid g4 an-pick">
          <div className="field"><label htmlFor="li-t">유형</label><select id="li-t" value={type} onChange={(e) => changeType(e.target.value as '조직문화' | '리더십')}><option>조직문화</option><option>리더십</option></select></div>
          <div className="field"><label htmlFor="li-k">진단 키</label><input id="li-k" type="text" value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} />{existing && <span className="help">이미 있는 세션에 추가합니다.</span>}</div>
          <div className="field"><label htmlFor="li-n">제목</label><input id="li-n" type="text" value={existing ? existing.title : title} disabled={!!existing} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="field"><label htmlFor="li-d">진단 기간</label><div className="an-dates"><input id="li-d" type="date" value={existing ? existing.startDate : start} disabled={!!existing} onChange={(e) => setStart(e.target.value)} /><input type="date" aria-label="종료일" value={existing ? existing.endDate : end} disabled={!!existing} onChange={(e) => setEnd(e.target.value)} /></div></div>
        </div>
        <label className="btn sm line" style={{ alignSelf: 'flex-start' }}><Icon name="file" className="icon sm" />결과 엑셀 고르기(여러 개 가능)<input type="file" accept=".xlsx,.xls" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} /></label>
        {warn.map((w) => <p key={w} className="small" style={{ color: 'var(--warn)' }}>{w}</p>)}
        {reports.length > 0 && (
          <>
            <div className="tbl-wrap"><table>
              <thead><tr><th>파일</th><th className="r">행</th><th className="r">문항</th><th>변환</th><th className="r">다른 진단 행 제외</th><th>그룹사</th></tr></thead>
              <tbody>{reports.map((r) => (
                <tr key={r.file}><td className="small">{r.file}</td><td className="r mono">{r.rows}</td><td className="r mono">{r.questionCount}</td><td className="small">{r.variant ? `${r.variant} (핵심가치 비움)` : '그대로'}</td><td className="r mono">{r.skippedOtherSession}</td>
                  <td className="small">{Object.entries(r.companies).map(([c, n]) => `${c} ${n}`).join(' · ')}</td></tr>
              ))}</tbody>
            </table></div>
            <div className="row between">
              <span className="small">가져올 응답 <b>{results.length}건</b>{dups ? ` (파일 간 중복 ${dups}건 제외)` : ''}</span>
              <button className="btn sm" onClick={doImport} disabled={!!progress || !results.length}><Icon name="upload" className="icon sm" />{progress || `${key}로 가져오기`}</button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
