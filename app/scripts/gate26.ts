// '26 원자료로 '26 보고서 값 재현 확인: npx tsx scripts/gate26.ts <파일들…>
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { PRESETS } from '../src/seed';
import { convertLegacyRows, dedupeResults } from '../src/legacy';
import { runAnalysis } from '../src/analysis';
import type { SurveySession, SurveyResult } from '../src/types';

const mk = (id: string, p: typeof PRESETS.조직문화 | typeof PRESETS.리더십): SurveySession =>
  ({ id, title: id, description: '', type: p.type, surveyType: p.surveyType, startDate: '2026-06-23', endDate: '2026-07-13', createdAt: '', questions: [...p.questions], sectionHeaders: [] });
const C = mk('C2026', PRESETS.조직문화), L = mk('L2026', PRESETS.리더십);
const cres: SurveyResult[] = [], lres: SurveyResult[] = [];
const files = process.argv.slice(2).sort((a, b) => b.length - a.length);
for (const f of process.argv.slice(2)) {
  const wb = XLSX.read(readFileSync(f));
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
  const multi = Object.keys(rows[0]).includes('피진단자 사번');
  if (multi && rows.some((r) => String(r['직책']) === '그룹CEO')) { console.log('CEO 파일 제외', f.slice(-30), rows.length); continue; }
  const { results, report } = convertLegacyRows(rows, multi ? L : C, f.split('/').pop());
  console.log(report.file?.slice(0, 12), report.rows, report.questionCount, report.variant, 'skip', report.skippedOtherSession);
  (multi ? lres : cres).push(...results);
}
void files;
const dc = dedupeResults(cres), dl = dedupeResults(lres);
console.log('dup', dc.duplicates, dl.duplicates);
const r = runAnalysis({ culture: { session: C, results: dc.results }, leader: { session: L, results: dl.results }, assignments: [] });
const f = (v: number | null | undefined, d = 3) => (v === null || v === undefined ? '-' : v.toFixed(d));
const g = r.group;
console.log('조직문화 n', g.culture!.n, '종합', f(g.culture!.total), 'OHI', f(g.culture!.ohi), 'CV', f(g.culture!.cv), 'ToMo', f(g.culture!.tomo, 2));
console.log('직책자', g.culture!.mgrN, f(g.culture!.mgr), '구성원', g.culture!.memN, f(g.culture!.mem));
console.log('리더십 타인', g.leader!.othersN, f(g.leader!.others), '추천', f(g.leader!.rec), '본인 n', g.leader!.selfN);
console.log('회사 상관', r.companyCorr?.n, f(r.companyCorr?.r));
r.companies.forEach((c) => console.log('  ', c.co, c.cultureN, f(c.total), f(c.tomo, 1), c.othersN, f(c.leadership)));
r.hypotheses.forEach((h) => console.log(h.id, h.level, h.x, '| n', h.c.n, 'r', f(h.c.r), 'p', h.c.p?.toExponential(2), h.verdict, h.extra || ''));
console.log('checks', JSON.stringify({ ...r.checks, titleMap: undefined }));
console.log('titleMap', r.checks.titleMap.map((t) => `${t.직책}→${t.level}:${t.n}`).join(' '));
console.log('orgs', r.orgs.filter((o) => o.level === '본부').length, r.orgs.filter((o) => o.level === '팀').length);
console.log('selfTypes', JSON.stringify(r.selfTypes.map((t) => [t.type, t.n])));
console.log('unmatched sample', r.leaders.filter((l) => l.orgCulture === null).slice(0, 12).map((l) => `${l.co}/${l.hq}/${l.team}/${l.직책}/${l.ledLevel}/${l.candidates.join(',')}`));
