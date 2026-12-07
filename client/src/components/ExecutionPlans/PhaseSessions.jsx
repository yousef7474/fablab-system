import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { MAKE } from './planModel';
import { errorText } from '../TrainingKits/kitApi';

// Work sessions of one plan phase: dated time slots on the employee's
// schedule. Once the plan is approved they block bookings in the section
// and appear on the daily schedule, the year calendar and the overview.
// «توزيع تلقائي» asks the server for free working time between the
// phase's dates (around registrations, consultations, meetings, tasks and
// the employee's other plans); every change is checked for conflicts.

const P = '/plan-progress/mine/sessions';
const WD = [['0', 'أحد'], ['1', 'اثنين'], ['2', 'ثلاثاء'], ['3', 'أربعاء'], ['4', 'خميس'], ['5', 'جمعة'], ['6', 'سبت']];
const dayName = (d) => { try { return new Date(`${d}T12:00:00`).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'short', day: 'numeric', month: 'short' }); } catch { return d; } };
const mins = (s) => { const [a, b] = String(s.from).split(':').map(Number); const [c, d] = String(s.to).split(':').map(Number); return (c * 60 + d) - (a * 60 + b); };
const hrs = (m) => (m % 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${m / 60}`);

const PhaseSessions = ({ api, planId, phase, others = [], locked, onChange }) => {
  const sessions = useMemo(() => phase.sessions || [], [phase.sessions]);
  const [conflicts, setConflicts] = useState({});
  const [auto, setAuto] = useState(null); // auto-distribute form
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);

  // Check the sessions against the schedule (debounced).
  const sig = JSON.stringify(sessions.map(s => [s.id, s.date, s.from, s.to]));
  useEffect(() => {
    clearTimeout(timer.current);
    const full = sessions.filter(s => s.date && s.from && s.to);
    if (!full.length || locked) { setConflicts({}); return undefined; }
    timer.current = setTimeout(() => {
      api.post(`${P}/check`, { planId, sessions: [...full, ...others.filter(o => full.some(s => s.date === o.date))] })
        .then(({ data }) => setConflicts(Object.fromEntries((data.conflicts || []).filter(c => full.some(s => s.id === c.id)).map(c => [c.id, c.problems]))))
        .catch(() => {});
    }, 600);
    return () => clearTimeout(timer.current);
  }, [sig, api, planId, locked]); // eslint-disable-line react-hooks/exhaustive-deps

  const put = (list) => onChange(list.slice().sort((a, b) => `${a.date}${a.from}`.localeCompare(`${b.date}${b.from}`)));
  const edit = (id, k, v) => onChange(sessions.map(s => (s.id === id ? { ...s, [k]: v } : s)));
  const add = () => {
    const last = sessions[sessions.length - 1];
    onChange([...sessions, MAKE.session(last?.date || phase.start || '', last?.from || '', last?.to || '')]);
  };
  const total = sessions.filter(s => s.from && s.to && s.from < s.to).reduce((n, s) => n + mins(s), 0);

  const openAuto = () => setAuto({ hours: Math.max(2, Math.round(total / 60) || 6), sessionMinutes: 120, windowFrom: '', windowTo: '', weekdays: [], replace: true });
  const runAuto = async () => {
    if (!phase.start || !phase.end) { toast.warn('حدد تاريخي بداية المرحلة ونهايتها أولًا'); return; }
    setBusy(true);
    try {
      const keep = auto.replace ? [] : sessions;
      const { data } = await api.post(`${P}/suggest`, {
        planId, start: phase.start, end: phase.end, hours: Number(auto.hours), sessionMinutes: Number(auto.sessionMinutes),
        windowFrom: auto.windowFrom, windowTo: auto.windowTo, weekdays: auto.weekdays.map(Number),
        taken: [...keep, ...others].filter(s => s.date && s.from && s.to)
      });
      if (!data.sessions.length) { toast.warn('لا يوجد وقت فراغ كافٍ بين تاريخي المرحلة — جرّب مدة جلسة أقصر أو وسّع الفترة'); return; }
      put([...keep, ...data.sessions.map(s => MAKE.session(s.date, s.from, s.to))]);
      if (data.missing) toast.warn(`وُزّعت ${data.sessions.length} من ${data.need} جلسات — لا يتسع الوقت المتاح للباقي`);
      else toast.success(`وُزّعت ${data.sessions.length} جلسات على جدولك دون تعارض`);
      setAuto(null);
    } catch (err) { toast.error(errorText(err, 'تعذّر التوزيع التلقائي')); }
    finally { setBusy(false); }
  };

  if (locked && !sessions.length) return null;
  return (
    <div className="ep-sess" id={`ep-sess-${phase.id}`}>
      <div className="ep-sess-head">
        <span className="ep-sess-title">🗓 جلسات العمل على جدولك</span>
        <span className="ep-sess-sum">{sessions.length ? `${sessions.length} جلسة · ${hrs(total)} ساعة` : 'بلا جلسات محددة — تظهر المرحلة طوال فترتها دون حجز وقت'}</span>
        {!locked && (
          <span className="ep-sess-acts">
            <button type="button" className="tk-btn sm ghost" onClick={add}>＋ جلسة</button>
            <button type="button" className="tk-btn sm" onClick={() => (auto ? setAuto(null) : openAuto())} aria-expanded={!!auto}>✨ توزيع تلقائي</button>
          </span>
        )}
      </div>
      {auto && !locked && (
        <div className="ep-auto" role="group" aria-label="توزيع تلقائي">
          <label>إجمالي الساعات<input className="tk-in" type="number" min="0.5" max="200" step="0.5" value={auto.hours} onChange={(e) => setAuto({ ...auto, hours: e.target.value })} /></label>
          <label>مدة الجلسة
            <select className="tk-in" value={auto.sessionMinutes} onChange={(e) => setAuto({ ...auto, sessionMinutes: e.target.value })}>
              {[30, 60, 90, 120, 180, 240].map(m => <option key={m} value={m}>{m < 60 ? `${m} دقيقة` : `${hrs(m)} ساعة`}</option>)}
            </select>
          </label>
          <label>من الساعة<input className="tk-in" type="time" value={auto.windowFrom} onChange={(e) => setAuto({ ...auto, windowFrom: e.target.value })} /></label>
          <label>إلى الساعة<input className="tk-in" type="time" value={auto.windowTo} onChange={(e) => setAuto({ ...auto, windowTo: e.target.value })} /></label>
          <div className="ep-auto-wd" role="group" aria-label="أيام محددة (اختياري)">
            {WD.map(([v, l]) => {
              const on = auto.weekdays.includes(v);
              return <button type="button" key={v} className={`ep-wd${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setAuto({ ...auto, weekdays: on ? auto.weekdays.filter(x => x !== v) : [...auto.weekdays, v] })}>{l}</button>;
            })}
          </div>
          {sessions.length > 0 && (
            <label className="ep-auto-rep"><input type="checkbox" checked={auto.replace} onChange={(e) => setAuto({ ...auto, replace: e.target.checked })} /> استبدال الجلسات الحالية</label>
          )}
          <div className="ep-auto-go">
            <span>بين {phase.start || '—'} و {phase.end || '—'} · في أوقات الدوام الخالية من المواعيد والتسجيلات والمهام</span>
            <button type="button" className="tk-btn sm primary" onClick={runAuto} disabled={busy}>{busy ? 'جارٍ البحث…' : 'وزّع'}</button>
          </div>
        </div>
      )}
      {sessions.length > 0 && (
        <ul className="ep-sess-list">
          {sessions.map((s, k) => {
            const probs = conflicts[s.id];
            return (
              <li key={s.id} className={probs ? 'bad' : ''}>
                {locked ? (
                  <span className="ep-sess-ro"><b>{dayName(s.date)}</b> <bdi dir="ltr">{s.from}–{s.to}</bdi></span>
                ) : (
                  <>
                    <input className="tk-in" type="date" value={s.date} min={phase.start || undefined} max={phase.end || undefined} aria-label={`تاريخ الجلسة ${k + 1}`} onChange={(e) => edit(s.id, 'date', e.target.value)} />
                    <input className="tk-in ep-time" type="time" value={s.from} step="900" aria-label={`بداية الجلسة ${k + 1}`} onChange={(e) => edit(s.id, 'from', e.target.value)} />
                    <span aria-hidden="true">–</span>
                    <input className="tk-in ep-time" type="time" value={s.to} step="900" aria-label={`نهاية الجلسة ${k + 1}`} onChange={(e) => edit(s.id, 'to', e.target.value)} />
                    <span className="ep-sess-day">{s.date ? dayName(s.date) : ''}</span>
                    <button type="button" className="tk-ibtn danger" onClick={() => onChange(sessions.filter(x => x.id !== s.id))} aria-label={`حذف الجلسة ${k + 1}`} title="حذف الجلسة">✕</button>
                  </>
                )}
                {probs && <p className="ep-sess-warn" role="alert">⚠ {probs.join(' · ')}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default PhaseSessions;
