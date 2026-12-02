// Google Apps Script 런타임을 흉내 내는 최소 구현.
// 미리보기 모드에서 실제 Code.gs를 브라우저 안에서 그대로 실행하기 위해 사용합니다.
// (Node 테스트에서도 동일하게 사용)

type Cell = string;
interface SheetData { name: string; rows: Cell[][] }
export interface Store { sheets: SheetData[]; cache?: Record<string, { v: string; exp: number }> }

// ---- 동기 SHA-256 (Utilities.computeDigest 대체) ----
function sha256(bytes: Uint8Array): number[] {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const l = bytes.length;
  const withPad = new Uint8Array(((l + 9 + 63) >> 6) << 6);
  withPad.set(bytes);
  withPad[l] = 0x80;
  const bits = l * 8;
  const dv = new DataView(withPad.buffer);
  dv.setUint32(withPad.length - 4, bits >>> 0);
  dv.setUint32(withPad.length - 8, Math.floor(bits / 2 ** 32));
  const W = new Uint32Array(64);
  const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < withPad.length; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = r(W[i - 15], 7) ^ r(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = r(W[i - 2], 17) ^ r(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = r(e, 6) ^ r(e, 11) ^ r(e, 25);
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
      const S0 = r(a, 2) ^ r(a, 13) ^ r(a, 22);
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  const out: number[] = [];
  for (const v of H) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  return out.map((x) => (x > 127 ? x - 256 : x)); // Apps Script는 부호 있는 바이트 배열을 돌려줌
}

function b64(bytes: number[]): string {
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x & 255);
  return btoa(s);
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ---- 시트 ----
function makeSheet(data: SheetData) {
  const width = () => Math.max(1, ...data.rows.map((r) => r.length));
  const ensure = (row: number, col: number) => {
    while (data.rows.length < row) data.rows.push([]);
    const r = data.rows[row - 1];
    while (r.length < col) r.push('');
  };
  const range = (row: number, col: number, nr = 1, nc = 1) => ({
    setValues(v: unknown[][]) {
      for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { ensure(row + i, col + j); data.rows[row + i - 1][col + j - 1] = v[i][j] == null ? '' : String(v[i][j]); }
      return this;
    },
    setValue(v: unknown) { ensure(row, col); data.rows[row - 1][col - 1] = v == null ? '' : String(v); return this; },
    getValues() {
      const out: Cell[][] = [];
      for (let i = 0; i < nr; i++) { const rr: Cell[] = []; for (let j = 0; j < nc; j++) rr.push(data.rows[row + i - 1]?.[col + j - 1] ?? ''); out.push(rr); }
      return out;
    },
    clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (data.rows[row + i - 1]) data.rows[row + i - 1][col + j - 1] = ''; return this; },
    setNumberFormat() { return this; },
    setFontWeight() { return this; },
  });
  const trimEmpty = () => { while (data.rows.length && data.rows[data.rows.length - 1].every((c) => c === '')) data.rows.pop(); };
  return {
    getName: () => data.name,
    getLastRow: () => { trimEmpty(); return data.rows.length; },
    getMaxRows: () => Math.max(1000, data.rows.length),
    getRange: (r: number, c: number, nr?: number, nc?: number) => range(r, c, nr, nc),
    getDataRange: () => { trimEmpty(); return range(1, 1, Math.max(1, data.rows.length), width()); },
    appendRow: (v: unknown[]) => { trimEmpty(); data.rows.push(v.map((x) => (x == null ? '' : String(x)))); },
    deleteRow: (r: number) => { data.rows.splice(r - 1, 1); },
    deleteRows: (r: number, n: number) => { data.rows.splice(r - 1, n); },
    setFrozenRows: () => {},
  };
}

export function createGasRuntime(store: Store, onChange: () => void) {
  store.cache = store.cache || {};
  const cache = store.cache;
  const ss = {
    getSheetByName: (n: string) => { const d = store.sheets.find((s) => s.name === n); return d ? makeSheet(d) : null; },
    insertSheet: (n: string) => { const d = { name: n, rows: [] }; store.sheets.push(d); return makeSheet(d); },
    getSheets: () => store.sheets.map(makeSheet),
    deleteSheet: () => {},
  };
  const globals = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => { const e = cache[k]; return e && e.exp > Date.now() ? e.v : null; },
        put: (k: string, v: string, ttl: number) => { cache[k] = { v, exp: Date.now() + ttl * 1000 }; },
        remove: (k: string) => { delete cache[k]; },
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: {
      getUuid: uuid,
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg: string, text: string) => sha256(new TextEncoder().encode(text)),
      base64Encode: b64,
      formatDate: (d: Date, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d),
    },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: (s: string) => ({ setMimeType: () => ({ getContent: () => s }) }),
    },
    Logger: { log: () => {} },
  };
  return {
    globals,
    load(code: string) {
      const names = Object.keys(globals);
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const factory = new Function(...names, `${code}\n;return { doPost, setup, hashSecret_, sheet_, readAll_ };`);
      const api = factory(...names.map((n) => (globals as Record<string, unknown>)[n]));
      return {
        ...api,
        call(body: unknown) {
          const out = api.doPost({ postData: { contents: JSON.stringify(body) } }).getContent();
          onChange();
          return JSON.parse(out);
        },
      };
    },
  };
}
