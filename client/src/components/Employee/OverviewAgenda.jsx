import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ar, enUS } from 'date-fns/locale';
import './OverviewAgenda.css';

// The employee overview's two top cards: «المواعيد القادمة» (what is on
// the schedule from now on — the lab's appointments, my plan sessions and
// my workshops — so there is no need to open the schedule to check) and
// «آخر المهام». Both open the matching tab or the appointment summary.

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return isoOf(d); };
const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);
const s10 = (v) => (v ? String(v).slice(0, 10) : '');
const toMin = (t) => {
  if (!t) return null;
  const [h, m] = String(t).split(':').map(Number);
  return Number.isNaN(h) ? null : h * 60 + (m || 0);
};

// Re-render every minute so «بعد 20 د» and the hiding of what has ended stay right.
const useNow = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  return now;
};

// Arabic counting: يومين / 3–10 أيام / 11+ يومًا.
const daysAr = (n) => (n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يومًا`);
const tasksAr = (n) => (n === 1 ? 'ومهمة أخرى' : n === 2 ? 'ومهمتان أخريان' : n <= 10 ? `و${n} مهام أخرى` : `و${n} مهمة أخرى`);

const HORIZON_DAYS = 30;
const SHOW = 8;
const MINE_KEY = 'empUpcomingMine';

export const UpcomingAppointments = ({
  schedule, workshops, isRTL, sectionLabels, sectionColors, fmtTime, mySections = [],
  onOpenAppointment, onOpenDay, onOpenWorkshops, onOpenSchedule
}) => {
  const now = useNow();
  const [kind, setKind] = useState('all');
  const [mineOnly, setMineOnly] = useState(() => { try { return localStorage.getItem(MINE_KEY) === '1'; } catch { return false; } });
  const toggleMine = () => setMineOnly(v => { try { localStorage.setItem(MINE_KEY, v ? '0' : '1'); } catch { /* ignore */ } return !v; });
  const locale = isRTL ? ar : enUS;
  const T = (a, e) => (isRTL ? a : e);

  const all = useMemo(() => {
    const today = isoOf(now);
    const last = addDays(today, HORIZON_DAYS);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const out = [];
    const add = (x) => {
      const start = x.start;
      const end = x.end && x.end > start ? x.end : start;
      if (!start || end < today || start > last) return;
      let day = start < today ? today : start;
      const sMin = toMin(x.startTime);
      const eMin = toMin(x.endTime) ?? (sMin != null ? sMin + (Number(x.duration) || 60) : null);
      // Today's part is over: a multi-day item goes on tomorrow, the rest drop.
      if (day === today && eMin != null && eMin <= nowMin) {
        if (end > today) day = addDays(today, 1); else return;
      }
      const live = day === today && sMin != null && sMin <= nowMin && (eMin == null || nowMin < eMin);
      const inMin = day === today && sMin != null && sMin > nowMin ? sMin - nowMin : null;
      out.push({ ...x, day, sMin, live, inMin, multi: end > start, dayN: end > start ? dayDiff(start, day) + 1 : null, days: end > start ? dayDiff(start, end) + 1 : null });
    };
    (schedule || []).forEach(e => {
      if (e.type === 'appointment') {
        add({ key: `a-${e.id}`, kind: 'appointment', title: e.title, start: s10(e.date), end: s10(e.endDate || e.date), startTime: e.startTime, endTime: e.endTime, duration: e.duration, section: e.section, ev: e });
      } else if (e.type === 'visit') {
        add({ key: `v-${e.id}`, kind: 'visit', title: e.title, start: s10(e.date), end: s10(e.date), startTime: e.startTime, endTime: e.endTime, duration: e.duration, booked: e.booked, count: e.visitorsCount, ev: e });
      } else if (e.type === 'plan' && e.planKind !== 'phase' && !e.displaced) {
        add({ key: `p-${e.id || `${e.date}-${e.startTime}-${e.title}`}`, kind: 'plan', title: e.title, start: s10(e.date), end: s10(e.endDate || e.date), startTime: e.startTime, endTime: e.endTime, place: e.place, extra: e.planKind === 'extra', ev: e });
      }
    });
    (workshops || []).forEach(w => {
      if (['cancelled', 'completed'].includes(w.status) || w.isActive === false) return;
      add({ key: `w-${w.workshopId}`, kind: 'workshop', title: w.title, start: s10(w.startDate), end: s10(w.endDate || w.startDate), startTime: w.startTime, endTime: w.endTime, place: w.room, count: (w.students || []).length });
    });
    out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (a.sMin ?? 1e4) - (b.sMin ?? 1e4)));
    return out;
  }, [schedule, workshops, now]);

  const today = isoOf(now);
  const mineSet = useMemo(() => new Set(mySections), [mySections]);
  const canMine = mineSet.size > 0 && all.some(x => x.kind === 'appointment' && !mineSet.has(x.section));
  const scoped = all.filter(x => !(mineOnly && canMine && x.kind === 'appointment' && !mineSet.has(x.section)));
  const kinds = [
    { k: 'all', l: T('الكل', 'All'), n: scoped.length },
    { k: 'appointment', l: T('مواعيد المعمل', 'Lab appointments'), n: scoped.filter(x => x.kind === 'appointment').length },
    { k: 'plan', l: T('جلسات خطتي', 'My plan'), n: scoped.filter(x => x.kind === 'plan').length },
    { k: 'workshop', l: T('ورشي', 'My workshops'), n: scoped.filter(x => x.kind === 'workshop').length },
    { k: 'visit', l: T('زياراتي', 'My visits'), n: scoped.filter(x => x.kind === 'visit').length }
  ].filter(x => x.k === 'all' || x.n > 0);
  const kindNow = kinds.some(x => x.k === kind) ? kind : 'all';
  const list = scoped.filter(x => kindNow === 'all' || x.kind === kindNow);
  const shown = list.slice(0, SHOW);
  const todayN = list.filter(x => x.day === today).length;
  const weekN = list.filter(x => x.day <= addDays(today, 6)).length;

  const groups = [];
  shown.forEach(x => {
    let g = groups[groups.length - 1];
    if (!g || g.day !== x.day) { g = { day: x.day, items: [] }; groups.push(g); }
    g.items.push(x);
  });
  const dayLabel = (iso) => {
    const d = new Date(`${iso}T00:00:00`);
    const n = dayDiff(today, iso);
    const name = format(d, isRTL ? 'EEEE d MMMM' : 'EEEE, d MMMM', { locale });
    if (n === 0) return { main: T('اليوم', 'Today'), sub: name };
    if (n === 1) return { main: T('غدًا', 'Tomorrow'), sub: name };
    return { main: name, sub: T(`بعد ${daysAr(n)}`, `in ${n} days`) };
  };
  const hoursAr = (h) => (h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? `${h} ساعات` : `${h} ساعة`);
  const inLabel = (m) => (m < 60 ? T(`بعد ${m} د`, `in ${m} min`) : T(`بعد ${hoursAr(Math.floor(m / 60))}${m % 60 ? ` و${m % 60} د` : ''}`, `in ${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`));
  const KIND = {
    appointment: T('موعد', 'Appointment'),
    plan: T('جلسة من خطتي', 'Plan session'),
    workshop: T('ورشتي', 'My workshop'),
    visit: T('زيارة أنا مسؤول عنها', 'Visit I am responsible for')
  };
  const open = (x) => {
    if (x.kind === 'appointment') onOpenAppointment(x.ev);
    else if (x.kind === 'workshop') onOpenWorkshops();
    else onOpenDay(x.day);
  };

  return (
    <section className="emp-section-card emp-up" aria-labelledby="emp-up-title">
      <h3 id="emp-up-title">
        <span className="emp-up-ico" aria-hidden="true">🗓</span>
        {T('المواعيد القادمة', 'Upcoming')}
        <span className="emp-up-counts">
          <span className={todayN ? 'on' : ''}>{T(`اليوم ${todayN}`, `Today ${todayN}`)}</span>
          <span>{T(`خلال 7 أيام ${weekN}`, `7 days ${weekN}`)}</span>
        </span>
      </h3>
      {(kinds.length > 2 || canMine) && (
        <div className="emp-up-filters" role="group" aria-label={T('تصفية المواعيد', 'Filter')}>
          {kinds.length > 2 && kinds.map(x => (
            <button key={x.k} type="button" aria-pressed={kindNow === x.k} onClick={() => setKind(x.k)}>{x.l} <b>{x.n}</b></button>
          ))}
          {canMine && (
            <button type="button" className="mine" aria-pressed={mineOnly} onClick={toggleMine} title={T('مواعيد أقسامي فقط', 'Only my sections')}>
              {mineOnly ? '✓ ' : ''}{T('أقسامي فقط', 'My sections')}
            </button>
          )}
        </div>
      )}
      {!shown.length ? (
        <div className="emp-up-empty">
          <span aria-hidden="true">☕</span>
          <b>{T('لا مواعيد قادمة', 'Nothing coming up')}</b>
          <small>{T(`لا شيء في الجدول خلال ${HORIZON_DAYS} يومًا القادمة.`, `Nothing on the schedule in the next ${HORIZON_DAYS} days.`)}</small>
        </div>
      ) : (
        <div className="emp-up-days">
          {groups.map(g => {
            const L = dayLabel(g.day);
            return (
              <div key={g.day} className={`emp-up-day ${g.day === today ? 'today' : ''}`}>
                <div className="emp-up-dayhead"><b>{L.main}</b><span>{L.sub}</span></div>
                <ul className="emp-up-list">
                  {g.items.map(x => (
                    <li key={x.key}>
                      <button type="button" className={`emp-up-row k-${x.kind} ${x.live ? 'live' : ''}`} onClick={() => open(x)}
                        title={x.kind === 'appointment' ? T('عرض تفاصيل الموعد', 'View details') : x.kind === 'workshop' ? T('فتح تبويب الورش', 'Open workshops') : T('فتح اليوم في الجدول', 'Open in schedule')}>
                        <span className="emp-up-time">
                          {x.startTime ? <b>{fmtTime(String(x.startTime).slice(0, 5))}</b> : <b>{T('طوال اليوم', 'All day')}</b>}
                          {x.startTime && x.endTime && <small>{fmtTime(String(x.endTime).slice(0, 5))}</small>}
                        </span>
                        <span className="emp-up-body">
                          <span className="emp-up-title">{x.title || '—'}</span>
                          <span className="emp-up-meta">
                            <span className={`emp-up-kind k-${x.kind}`}>{x.extra ? T('عمل مُضاف', 'Added work') : KIND[x.kind]}</span>
                            {x.kind === 'visit' && <span>{x.booked ? T(`محجوزة · 👥 ${x.count || 0}`, `Booked · 👥 ${x.count || 0}`) : T('لم تُحجز بعد', 'Not booked yet')}</span>}
                            {x.section && (
                              <span className="emp-up-sec" style={{ '--sec': sectionColors[x.section] || '#64748b' }}>{sectionLabels[x.section] || x.section}</span>
                            )}
                            {x.multi && <span>{T(`اليوم ${x.dayN} من ${x.days}`, `Day ${x.dayN} of ${x.days}`)}</span>}
                            {x.place && <span>📍 {x.place}</span>}
                            {x.kind === 'workshop' && <span>👥 {x.count}</span>}
                          </span>
                        </span>
                        {x.live
                          ? <span className="emp-up-when live">{T('جارٍ الآن', 'Now')}</span>
                          : x.inMin != null && <span className={`emp-up-when ${x.inMin <= 60 ? 'soon' : ''}`}>{inLabel(x.inMin)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      <div className="emp-up-foot">
        {list.length > shown.length && <span>{T(`و${list.length - shown.length} أخرى خلال ${HORIZON_DAYS} يومًا`, `+${list.length - shown.length} more`)}</span>}
        <button type="button" className="emp-up-link" onClick={onOpenSchedule}>{T('فتح الجدول ›', 'Open schedule ›')}</button>
      </div>
    </section>
  );
};

// «آخر المهام» — the newest tasks with what needs me: a reply, a late one,
// the due day. Opens the tasks tab.
export const RecentTasks = ({ tasks, isRTL, statusLabels, sectionLabels, sectionColors, fmtTime, onOpenTasks }) => {
  const now = useNow();
  const T = (a, e) => (isRTL ? a : e);
  const today = isoOf(now);
  const open = (t) => !['completed', 'cancelled', 'uncompleted'].includes(t.status);
  const awaiting = tasks.filter(t => t.acceptance === 'awaiting').length;
  const late = tasks.filter(t => t.status === 'overdue').length;
  const active = tasks.filter(open).length;
  const due = (t) => {
    const s = s10(t.startDate || t.dueDate);
    const e = s10(t.endDate || t.dueDateEnd) || s;
    if (!s || !open(t)) return null;
    if (e < today) return { cls: 'late', l: T('فات موعدها', 'Past due') };
    if (s <= today) return { cls: 'today', l: e > today ? T('جارية اليوم', 'Running today') : T('اليوم', 'Today') };
    const n = dayDiff(today, s);
    return { cls: n === 1 ? 'soon' : '', l: n === 1 ? T('غدًا', 'Tomorrow') : T(`بعد ${daysAr(n)}`, `in ${n} days`) };
  };
  const fmtRange = (t) => {
    const s = s10(t.startDate || t.dueDate);
    const e = s10(t.endDate || t.dueDateEnd);
    if (!s) return '';
    const f = (iso) => format(new Date(`${iso}T00:00:00`), 'd MMM', { locale: isRTL ? ar : enUS });
    return e && e !== s ? `${f(s)} – ${f(e)}` : f(s);
  };
  const shown = tasks.slice(0, 6);
  return (
    <section className="emp-section-card emp-rt" aria-labelledby="emp-rt-title">
      <h3 id="emp-rt-title">
        <span className="emp-up-ico" aria-hidden="true">✔</span>
        {T('آخر المهام', 'Recent tasks')}
        <span className="emp-up-counts">
          {awaiting > 0 && <span className="warn">{T(`بانتظار ردك ${awaiting}`, `Awaiting ${awaiting}`)}</span>}
          {late > 0 && <span className="bad">{T(`متأخرة ${late}`, `Overdue ${late}`)}</span>}
          <span>{T(`مفتوحة ${active}`, `Open ${active}`)}</span>
        </span>
      </h3>
      {!shown.length ? (
        <div className="emp-up-empty"><span aria-hidden="true">📭</span><b>{T('لا توجد مهام', 'No tasks yet')}</b></div>
      ) : (
        <ul className="emp-up-list">
          {shown.map(t => {
            const d = due(t);
            const awaitingMe = t.acceptance === 'awaiting';
            const by = t.creator?.fullName || (t.selfCreated ? null : t.employeeCreator?.name);
            return (
              <li key={t.taskId}>
                <button type="button" className={`emp-rt-row priority-${t.priority} ${awaitingMe ? 'awaiting' : ''}`} onClick={onOpenTasks}
                  title={awaitingMe ? T('اقبل المهمة أو ارفضها من تبويب المهام', 'Reply in the Tasks tab') : T('فتح تبويب المهام', 'Open tasks')}>
                  <span className="emp-up-body">
                    <span className="emp-up-title">{t.title}</span>
                    <span className="emp-up-meta">
                      {fmtRange(t) && <span>🗓 {fmtRange(t)}{t.dueTime ? ` · ${fmtTime(t.dueTime)}` : ''}</span>}
                      {t.section && <span className="emp-up-sec" style={{ '--sec': sectionColors[t.section] || '#64748b' }}>{sectionLabels[t.section] || t.section}</span>}
                      {by && <span>{T(`من ${by}`, `by ${by}`)}</span>}
                    </span>
                  </span>
                  <span className="emp-rt-side">
                    <span className={`emp-status-badge ${awaitingMe ? 'pending_review' : t.status}`}>{awaitingMe ? statusLabels.awaiting : (statusLabels[t.status] || t.status)}</span>
                    {d && <span className={`emp-rt-due ${d.cls}`}>{d.l}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="emp-up-foot">
        {tasks.length > shown.length && <span>{T(tasksAr(tasks.length - shown.length), `+${tasks.length - shown.length} more`)}</span>}
        <button type="button" className="emp-up-link" onClick={onOpenTasks}>{T('كل المهام ›', 'All tasks ›')}</button>
      </div>
    </section>
  );
};
