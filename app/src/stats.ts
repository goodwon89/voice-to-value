// 통계 함수 — 외부 라이브러리 없이 구현, scipy 기준값으로 검증(test/analysis.test.ts)

export type Num = number | null | undefined;
const ok = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v);

export function mean(xs: Num[]): number | null {
  let s = 0, n = 0;
  for (const v of xs) if (ok(v)) { s += v; n++; }
  return n ? s / n : null;
}

export function sd(xs: Num[]): number | null {
  const v = xs.filter(ok);
  if (v.length < 2) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}

/** 결측 쌍 제외 */
export function pairs(x: Num[], y: Num[]): [number[], number[]] {
  const a: number[] = [], b: number[] = [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (ok(x[i]) && ok(y[i])) { a.push(x[i] as number); b.push(y[i] as number); }
  return [a, b];
}

function rawPearson(a: number[], b: number[]): number | null {
  const n = a.length;
  if (n < 3) return null;
  const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db; }
  if (saa === 0 || sbb === 0) return null;
  return Math.max(-1, Math.min(1, sab / Math.sqrt(saa * sbb)));
}

export function pearson(x: Num[], y: Num[]): number | null {
  const [a, b] = pairs(x, y);
  return rawPearson(a, b);
}

/** 동순위는 평균 순위 */
export function ranks(v: number[]): number[] {
  const idx = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
  const r = new Array<number>(v.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
}

export function spearman(x: Num[], y: Num[]): number | null {
  const [a, b] = pairs(x, y);
  if (a.length < 3) return null;
  return rawPearson(ranks(a), ranks(b));
}

// 정규화 불완전 베타 I_x(a,b) — Numerical Recipes 연분수
function lgamma(z: number): number {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z, tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const c of g) ser += c / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}
function betacf(a: number, b: number, x: number): number {
  const MAXIT = 300, EPS = 3e-16, FPMIN = 1e-300;
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}
export function incBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** 상관계수 양측 p값(t 분포, df = n − 2) */
export function pValue(r: number | null, n: number): number | null {
  if (r === null || n < 3) return null;
  if (Math.abs(r) >= 1) return 0;
  const df = n - 2;
  const t2 = (r * r * df) / (1 - r * r);
  return incBeta(df / (df + t2), df / 2, 0.5);
}

export interface Corr { n: number; r: number | null; r2: number | null; p: number | null; rho: number | null }
export function corr(x: Num[], y: Num[]): Corr {
  const [a, b] = pairs(x, y);
  const r = rawPearson(a, b);
  return { n: a.length, r, r2: r === null ? null : r * r, p: pValue(r, a.length), rho: a.length >= 3 ? rawPearson(ranks(a), ranks(b)) : null };
}

/** y ~ x1 + x2 의 R²와 각 변수 고유 설명력 */
export function twoPredictor(y: Num[], x1: Num[], x2: Num[]) {
  const a: number[] = [], b: number[] = [], c: number[] = [];
  for (let i = 0; i < y.length; i++) if (ok(y[i]) && ok(x1[i]) && ok(x2[i])) { a.push(y[i] as number); b.push(x1[i] as number); c.push(x2[i] as number); }
  const r1 = rawPearson(b, a), r2 = rawPearson(c, a), r12 = rawPearson(b, c);
  if (r1 === null || r2 === null || r12 === null || Math.abs(r12) >= 1) return { n: a.length, r1, r2, R2: null, unique1: null, unique2: null };
  const R2 = (r1 * r1 + r2 * r2 - 2 * r1 * r2 * r12) / (1 - r12 * r12);
  return { n: a.length, r1, r2, R2, unique1: R2 - r2 * r2, unique2: R2 - r1 * r1 };
}

/** 단순회귀 y = a + b·x, 표준화 잔차(표본표준편차) */
export function ols(x: number[], y: number[]) {
  const n = x.length;
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  const b = sxx ? sxy / sxx : 0, a = my - b * mx;
  const resid = y.map((v, i) => v - (a + b * x[i]));
  const s = sd(resid) || 1;
  return { a, b, resid, z: resid.map((e) => e / s) };
}

/** (아래 개수 + 0.5 × 같은 개수) / N × 100 */
export function percentile(v: number, all: number[]): number {
  let below = 0, same = 0;
  for (const x of all) { if (x < v) below++; else if (x === v) same++; }
  return ((below + 0.5 * same) / all.length) * 100;
}

/** 판정 문구 — n이 minN보다 작고 유의하지 않으면 '판단 보류'(표본이 적어 기각이라고 말하기 어려움) */
export type Verdict = '강하게 확인' | '확인' | '기각' | '판단 보류' | '표본 부족';
export function verdict(c: { n: number; r: number | null; p: number | null }, minN = 20): Verdict {
  if (c.n < 3 || c.r === null || c.p === null) return '표본 부족';
  if (c.p < 0.05 && c.r >= 0.5) return '강하게 확인';
  if (c.p < 0.05 && c.r > 0) return '확인';
  if (c.n < minN) return '판단 보류';
  return '기각';
}
