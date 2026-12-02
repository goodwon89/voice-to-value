import { useEffect, useState, type FormEvent } from 'react';
import { api, auth, ApiError, IS_PREVIEW } from '../api';
import { ADMIN_IDS, GROUP_COMPANIES, type LoginResult, type UserProfile } from '../types';
import { Icon } from '../ui';

interface Props { onLoggedIn: (r: Extract<LoginResult, { status: 'ok' }>) => void }

export default function Login({ onLoggedIn }: Props) {
  const [companies, setCompanies] = useState<string[]>(GROUP_COMPANIES);
  const [company, setCompany] = useState('');
  const [empId, setEmpId] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<{ token: string; profile: UserProfile } | null>(null);
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');

  const isAdmin = ADMIN_IDS.includes(empId.trim().toLowerCase());

  useEffect(() => { api.companies().then(setCompanies).catch(() => {}); }, []);

  const done = (r: LoginResult) => {
    if (r.status !== 'ok') return;
    auth.set(r.role === 'admin' ? { token: r.token, role: 'admin', adminId: r.adminId } : { token: r.token, role: 'user', empId: r.profile.empId, name: r.profile.name, company: r.profile.company });
    onLoggedIn(r);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isAdmin && !company) { setError('그룹사를 선택해 주세요.'); return; }
    setBusy(true);
    try {
      const r = await api.login(company, empId.trim(), secret.trim());
      if (r.status === 'needPassword') { setSetup({ token: r.setupToken, profile: r.profile }); setSecret(''); }
      else done(r);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '사용자 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally { setBusy(false); }
  };

  const submitPw = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (pw1 !== pw2) { setError('두 번 입력한 비밀번호가 서로 다릅니다. 다시 확인해 주세요.'); return; }
    setBusy(true);
    try { done(await api.setPassword(setup!.token, pw1)); }
    catch (err) { setError(err instanceof ApiError ? err.message : '비밀번호를 저장하지 못했습니다. 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="auth-wrap">
      <section className="auth-side">
        <div className="stack s8">
          <span className="label">상상인그룹 인재경영실</span>
        </div>
        <div className="stack s24">
          <div className="brand-big">Voice <i>to</i><br />Value</div>
          <p className="lead">진단 플랫폼</p>
          <p style={{ color: '#CAC5BF', maxWidth: 420 }}>구성원의 솔직한 목소리가 더 나은 조직문화와 리더십의 출발점이 됩니다.</p>
        </div>
        <div className="auth-steps">
          <span><b>처음 로그인</b>그룹사 · 사번 · 생년월일 6자리 → 비밀번호 설정</span>
          <span><b>다음부터</b>그룹사 · 사번 · 설정한 비밀번호</span>
        </div>
      </section>

      <main className="auth-main" id="main">
        {IS_PREVIEW && (
          <div className="banner warn">
            <span>미리보기 모드입니다. 데이터는 이 브라우저에만 저장됩니다.<br />예시 계정: 상상인 · 2027001 · 900115 / 관리자 ssiadmin · preview2027</span>
          </div>
        )}

        {!setup ? (
          <form className="stack s24" onSubmit={submit} noValidate>
            <div className="stack s8">
              <h1>본인 인증</h1>
              <p className="muted">진단 참여를 위해 본인 정보를 입력해 주세요.</p>
            </div>
            {!isAdmin && (
              <div className="field">
                <label htmlFor="company">그룹사 (Group Company)</label>
                <select id="company" value={company} onChange={(e) => setCompany(e.target.value)} translate="no">
                  <option value="">그룹사를 선택하세요</option>
                  {companies.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            )}
            <div className="field">
              <label htmlFor="emp">사번 (Employee ID)</label>
              <input id="emp" type="text" inputMode="text" autoComplete="username" placeholder="사번을 입력하세요" value={empId} onChange={(e) => setEmpId(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="secret">{isAdmin ? '관리자 비밀번호' : '비밀번호'}</label>
              {!isAdmin && <span className="help">처음 로그인하시면 생년월일 6자리(예: 900115)를 입력해 주세요.</span>}
              <input id="secret" type="password" autoComplete={isAdmin ? 'current-password' : 'current-password'} placeholder={isAdmin ? '비밀번호를 입력하세요' : '비밀번호 또는 생년월일 6자리'} value={secret} onChange={(e) => setSecret(e.target.value)} required aria-invalid={!!error || undefined} />
            </div>
            {error && <p className="err pre" role="alert" style={{ color: 'var(--bad)', fontSize: 13, fontWeight: 600 }}><Icon name="alert" className="icon sm" /> {error}</p>}
            <button className="btn block" type="submit" disabled={busy || !empId || !secret}>{busy ? '확인 중…' : '본인 인증 및 시작'}</button>
            <p className="faint small">비밀번호를 잊으셨다면 인재경영실에 초기화를 요청해 주세요. 초기화 후에는 다시 생년월일로 로그인합니다.</p>
          </form>
        ) : (
          <form className="stack s24" onSubmit={submitPw} noValidate>
            <div className="stack s8">
              <span className="label">최초 로그인</span>
              <h1>{setup.profile.name} 님, 비밀번호를 정해 주세요.</h1>
              <p className="muted">다음 로그인부터는 생년월일 대신 이 비밀번호를 사용합니다.</p>
            </div>
            <div className="field">
              <label htmlFor="pw1">새 비밀번호</label>
              <span className="help">8자 이상, 영문과 숫자를 함께 넣어 주세요. 생년월일은 넣을 수 없습니다.</span>
              <input id="pw1" type="password" autoComplete="new-password" value={pw1} onChange={(e) => setPw1(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="pw2">새 비밀번호 확인</label>
              <input id="pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-invalid={!!pw2 && pw1 !== pw2 || undefined} />
              {!!pw2 && pw1 !== pw2 && <span className="err">두 번 입력한 비밀번호가 서로 다릅니다.</span>}
            </div>
            {error && <p role="alert" style={{ color: 'var(--bad)', fontSize: 13, fontWeight: 600 }}>{error}</p>}
            <div className="btns stack-sm">
              <button type="button" className="btn line" onClick={() => { setSetup(null); setPw1(''); setPw2(''); setError(''); }}>처음으로</button>
              <button className="btn" type="submit" disabled={busy || pw1.length < 8 || pw1 !== pw2}>{busy ? '저장 중…' : '비밀번호 저장 후 시작'}</button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
