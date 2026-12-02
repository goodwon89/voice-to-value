import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { DashboardItem } from '../types';
import { Icon, Paragraphs, dday, fmtDay, useUI } from '../ui';

export interface StartTarget { empId: string; name: string; relation: string; position?: string }
interface Props {
  name: string;
  onStart: (sessionId: string, target: StartTarget | null) => void;
  onAuthLost: () => void;
}

export default function Dashboard({ name, onStart, onAuthLost }: Props) {
  const ui = useUI();
  const [items, setItems] = useState<DashboardItem[] | null>(null);

  useEffect(() => {
    api.dashboard().then(setItems).catch((e) => {
      if (e instanceof ApiError && e.code === 'AUTH') onAuthLost();
      else { setItems([]); ui.toast(e.message || '진단 목록을 불러오지 못했습니다.', true); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="page-head">
        <span className="label">내 진단</span>
        <h1>안녕하세요, {name || '임직원'} 님!</h1>
        <p className="muted">참여 가능한 진단 목록입니다.</p>
      </div>

      {items === null ? (
        <div className="empty">불러오는 중…</div>
      ) : items.length === 0 ? (
        <div className="empty">현재 참여 가능한 진단이 없습니다.</div>
      ) : (
        <div className="stack s16">
          {items.map(({ session, targets, general }) => {
            const multi = session.surveyType === '다면';
            const done = multi ? targets!.filter((t) => t.submitted).length : general?.submitted ? 1 : 0;
            const total = multi ? targets!.length : 1;
            return (
              <article key={session.id} className="card session-card stack s16">
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div className="stack s8" style={{ flex: 1, minWidth: 0 }}>
                    <div className="meta">
                      <span className="chip acc">{multi ? '다면진단' : session.type}</span>
                      <span className="chip line mono">{fmtDay(session.startDate)} ~ {fmtDay(session.endDate)}</span>
                      <span className="chip mono">{dday(session.endDate)}</span>
                    </div>
                    <h2>{session.title}</h2>
                  </div>
                  {!multi && (
                    <div className="hide-sm">
                      {general?.submitted
                        ? <span className="chip ok"><Icon name="check" className="icon sm" />참여 완료</span>
                        : <button className="btn" onClick={() => onStart(session.id, null)}>진단 시작하기</button>}
                    </div>
                  )}
                </div>
                <Paragraphs text={session.description} className="muted small" />

                {multi && (
                  <div className="stack s8">
                    <div className="row between">
                      <span className="flabel">내가 진행해야 할 다면 진단 목록 ({targets!.length}건)</span>
                      <span className="small faint mono">{done}/{total} 완료</span>
                    </div>
                    <div className="bar" aria-hidden="true"><i style={{ width: `${(done / total) * 100}%` }} /></div>
                    <div className="target-list">
                      {targets!.map((t) => (
                        <div className="target" key={`${t.empId}-${t.relation}`}>
                          <div className="who">
                            <span className="chip">{t.relation}</span>
                            <b>{t.name}</b>
                            {t.position && <span className="small faint">{t.position}</span>}
                          </div>
                          {t.submitted
                            ? <span className="chip ok"><Icon name="check" className="icon sm" />참여 완료</span>
                            : <button className="btn sm" onClick={() => onStart(session.id, t)}>진단 시작하기</button>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {!multi && (
                  <div className="show-sm-only">
                    {general?.submitted
                      ? <span className="chip ok"><Icon name="check" className="icon sm" />참여 완료</span>
                      : <button className="btn block" onClick={() => onStart(session.id, null)}>진단 시작하기</button>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
