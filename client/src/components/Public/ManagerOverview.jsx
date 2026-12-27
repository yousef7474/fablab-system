import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { useTranslation } from 'react-i18next';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import YearCalendar from '../YearCalendar/YearCalendar';
import ExecutiveMessenger from './ExecutiveMessenger';
import YearArchiveDrawer from './YearArchiveDrawer';
import '../../styles/fx.css';
import './ManagerOverview.css';

// Read-only overview of the whole system for the FabLab manager,
// opened through a secret link (/public/overview/<token>). Refreshes
// itself every minute; nothing on it changes any data.

const API_URL = process.env.NODE_ENV === 'production'
  ? '/api'
  : (process.env.REACT_APP_API_URL || 'http://localhost:5000/api');

const REFRESH_MS = 60 * 1000;

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const TYPE_TONE = {
  beneficiary: 'red', workshop: 'violet', workspace: 'navy', volunteer: 'green', intern: 'teal',
  staff: 'slate', trainer: 'slate', mawhba: 'amber', summer: 'violet'
};

const TASK_STATUS = {
  pending: ['لم تبدأ', 'Not started'],
  in_progress: ['قيد التنفيذ', 'In progress'],
  overdue: ['متأخرة', 'Overdue'],
  pending_review: ['بانتظار المراجعة', 'In review'],
  completed: ['مكتملة', 'Done'],
  uncompleted: ['غير مكتملة', 'Not done'],
  cancelled: ['ملغاة', 'Cancelled']
};
const KIND = {
  task: ['مهمة', 'Task'],
  workshop: ['ورشة', 'Workshop'],
  appointment: ['موعد', 'Appointment'],
  plan: ['الخطة التنفيذية', 'Execution plan']
};
const VISIT_STATUS = {
  pending: ['بانتظار الموافقة', 'Awaiting approval'],
  approved: ['معتمدة', 'Approved'],
  sent: ['أُرسلت للاعتماد', 'Sent for approval']
};

const fmtClock = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
};
const fmtDay = (iso, isRTL, opts = { day: 'numeric', month: 'short' }) => {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00+03:00`);
  return new Intl.DateTimeFormat(isRTL ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { timeZone: 'Asia/Riyadh', ...opts }).format(d);
};
const range = (a, b, isRTL) => (!b || a === b ? fmtDay(a, isRTL) : `${fmtDay(a, isRTL)} – ${fmtDay(b, isRTL)}`);
const timeRange = (a, b) => (a ? (b ? `${a}–${b}` : a) : '');
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);

// ---- small pieces -----------------------------------------------------

const Icon = ({ d, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const I = {
  people: <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  door: <><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><polyline points="10 17 15 12 10 7" /><line x1="15" y1="12" x2="3" y2="12" /></>,
  clock: <><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></>,
  inbox: <><polyline points="22 12 16 12 14 15 10 15 8 12 2 12" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></>,
  desk: <><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" /></>,
  cap: <><path d="M22 10 12 5 2 10l10 5 10-5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" /></>,
  badge: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M15 8h2M15 12h2M7 16h10" /></>,
  cal: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  eye: <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>,
  moon: <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />,
  refresh: <><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></>,
  pin: <><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></>,
  flag: <><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" /></>
};

const Section = ({ id, icon, title, sub, right, children }) => (
  <section id={id} className="mo-section">
    <header className="mo-section-head">
      <div className="mo-section-title">
        <span className="mo-section-icon"><Icon d={icon} /></span>
        <div>
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
      </div>
      {right}
    </header>
    {children}
  </section>
);

const Kpi = ({ icon, tone, value, label, hint }) => (
  <div className={`mo-kpi tone-${tone}`}>
    <span className="mo-kpi-icon"><Icon d={icon} size={20} /></span>
    <div className="mo-kpi-body">
      <span className="mo-kpi-value">{value}</span>
      <span className="mo-kpi-label">{label}</span>
      {hint && <span className="mo-kpi-hint">{hint}</span>}
    </div>
  </div>
);

const Empty = ({ children }) => <div className="mo-empty">{children}</div>;

const Pill = ({ tone = 'slate', children }) => <span className={`mo-pill tone-${tone}`}>{children}</span>;

const Num = ({ v }) => <span className={v ? 'mo-num' : 'mo-num is-zero'}>{v || 0}</span>;

// ---- page --------------------------------------------------------------

const ManagerOverview = () => {
  const { token } = useParams();
  const { i18n } = useTranslation();
  const isRTL = (i18n.language || 'ar').startsWith('ar');
  const t = useCallback((ar, en) => (isRTL ? ar : en), [isRTL]);

  const [theme, setTheme] = useState(() => localStorage.getItem('overviewTheme') || 'dark');
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [refreshing, setRefreshing] = useState(false);
  const [chartMode, setChartMode] = useState('30d');
  const [chartModule, setChartModule] = useState('all');
  const [peopleFilter, setPeopleFilter] = useState('all');

  useEffect(() => {
    const root = document.documentElement;
    const prev = root.getAttribute('data-theme');
    root.setAttribute('data-theme', theme);
    localStorage.setItem('overviewTheme', theme);
    return () => { if (prev) root.setAttribute('data-theme', prev); };
  }, [theme]);

  useEffect(() => {
    document.title = isRTL ? 'نظرة شاملة · فاب لاب الأحساء' : 'Overview · FabLab Al-Ahsa';
  }, [isRTL]);

  const load = useCallback(async (quiet) => {
    if (quiet) setRefreshing(true);
    try {
      const { data } = await axios.get(`${API_URL}/public/overview/${token}`);
      setState({ loading: false, error: null, data });
    } catch (err) {
      const status = err.response?.status;
      setState(s => ({
        loading: false,
        // Keep showing the last good data if a background refresh fails.
        data: status === 404 ? null : s.data,
        error: status === 404 ? 'invalid' : (s.data ? null : 'failed')
      }));
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
    const id = setInterval(() => load(true), REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  // The year calendar reads through this adapter, so it sees the
  // overview's read-only feeds instead of the admin endpoints.
  const calendarClient = useMemo(() => {
    const base = `${API_URL}/public/overview/${token}/calendar`;
    return {
      get: (path) => {
        const [p, q = ''] = path.split('?');
        const target = p.endsWith('/saudi-holidays') ? 'holidays' : p.startsWith('/admin/schedule') ? 'schedule' : 'events';
        const params = new URLSearchParams(q);
        return axios.get(`${base}/${target}${params.get('year') ? `?year=${params.get('year')}` : ''}`);
      }
    };
  }, [token]);

  const d = state.data;

  const chartData = useMemo(() => {
    if (!d) return [];
    const mods = d.registrations.modules.filter(m => chartModule === 'all' || m.key === chartModule);
    const countOn = (iso) => mods.reduce((s, m) => s + (m.daily[iso] || 0), 0);
    if (chartMode === '30d') {
      return Array.from({ length: 30 }, (_, i) => {
        const iso = addDays(d.clock.today, i - 29);
        return { key: iso, label: fmtDay(iso, isRTL), value: countOn(iso) };
      });
    }
    const months = Array.from({ length: 12 }, (_, i) => ({ key: i, label: (isRTL ? MONTHS_AR : MONTHS_EN)[i], value: 0 }));
    for (const m of mods) {
      for (const [iso, n] of Object.entries(m.daily)) {
        if (iso.slice(0, 4) !== String(d.clock.year)) continue;
        months[Number(iso.slice(5, 7)) - 1].value += n;
      }
    }
    return months;
  }, [d, chartMode, chartModule, isRTL]);

  if (state.loading) {
    return (
      <div className="fx mo-root" dir={isRTL ? 'rtl' : 'ltr'}>
        <div className="mo-center"><div className="mo-spinner" />{t('جارٍ تحميل البيانات…', 'Loading…')}</div>
      </div>
    );
  }
  if (!d) {
    return (
      <div className="fx mo-root" dir={isRTL ? 'rtl' : 'ltr'}>
        <div className="mo-center mo-error">
          <img src="/fablab.png" alt="FABLAB Al-Ahsa" />
          <h1>{state.error === 'invalid' ? t('الرابط غير صالح', 'This link is not valid') : t('تعذّر تحميل الصفحة', 'Could not load the page')}</h1>
          <p>{state.error === 'invalid'
            ? t('ربما تم استبدال هذا الرابط برابط جديد. اطلب الرابط الحالي من إدارة النظام.', 'It may have been replaced by a new link. Ask the system admin for the current one.')
            : t('حاول مرة أخرى بعد قليل.', 'Please try again in a moment.')}</p>
        </div>
      </div>
    );
  }

  const { clock, live, registrations: reg, employees, workspaces, workshops } = d;
  const sum = (key) => reg.modules.reduce((s, m) => s + (m[key] || 0), 0);
  const pendingTotal = d.pending.reduce((s, p) => s + p.count, 0);
  const presentEmployees = employees.filter(e => e.presence === 'in').length;
  const busyEmployees = employees.filter(e => e.now.length).length;
  const isWorkingDay = (d.hours.days || []).includes(new Date(`${clock.today}T12:00:00Z`).getUTCDay());
  const people = peopleFilter === 'all' ? live.people : live.people.filter(p => p.type === peopleFilter);
  const typeLabel = (key) => {
    const ty = live.byType.find(x => x.key === key);
    return ty ? t(ty.ar, ty.en) : key;
  };
  const nav = [
    ['now', t('الآن', 'Now')],
    ['employees', t('الموظفون', 'Employees')],
    ['registrations', t('التسجيلات', 'Registrations')],
    ['workspaces', t('مساحات العمل', 'Workspaces')],
    ['workshops', t('الورش', 'Workshops')],
    ['upcoming', t('القادم', 'Coming up')],
    ['calendar', t('التقويم السنوي', 'Year calendar')]
  ];

  return (
    <div className="fx mo-root" dir={isRTL ? 'rtl' : 'ltr'} data-theme={theme}>
      {/* ---------- top bar ---------- */}
      <header className="mo-top">
        <div className="mo-brand">
          <img src="/fablab.png" alt="FABLAB Al-Ahsa" />
          <div>
            <strong>{t('فاب لاب الأحساء', 'FABLAB Al-Ahsa')}</strong>
            <span>{t('نظرة شاملة على النظام', 'System overview')}</span>
          </div>
        </div>
        <nav className="mo-nav" aria-label={t('أقسام الصفحة', 'Page sections')}>
          {nav.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
        </nav>
        <div className="mo-top-actions">
          <YearArchiveDrawer token={token} apiUrl={API_URL} isRTL={isRTL} t={t} />
          <ExecutiveMessenger token={token} apiUrl={API_URL} isRTL={isRTL} t={t} />
          <span className="mo-readonly"><Icon d={I.eye} size={14} />{t('عرض فقط', 'View only')}</span>
          <button type="button" className="mo-icon-btn" onClick={() => load(true)} title={t('تحديث', 'Refresh')} aria-label={t('تحديث', 'Refresh')}>
            <span className={refreshing ? 'mo-spin' : ''}><Icon d={I.refresh} size={16} /></span>
          </button>
          <button type="button" className="mo-icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? t('الوضع الفاتح', 'Light mode') : t('الوضع الداكن', 'Dark mode')}
            aria-label={theme === 'dark' ? t('الوضع الفاتح', 'Light mode') : t('الوضع الداكن', 'Dark mode')}>
            <Icon d={theme === 'dark' ? I.sun : I.moon} size={16} />
          </button>
        </div>
      </header>

      <main className="mo-main">
        {/* ---------- hero ---------- */}
        <div className="mo-hero">
          <div>
            <p className="mo-eyebrow"><span className="mo-live" aria-hidden="true" />{t('مباشر', 'Live')} · {t('آخر تحديث', 'Updated')} {fmtClock(d.generatedAt)}</p>
            <h1>{t('ما يحدث في ', "What's happening at ")}<em>FABLAB</em>{t(' الآن', ' now')}</h1>
            <p>{t('الحضور، التسجيلات، جداول الموظفين، مساحات العمل والورش — في صفحة واحدة تتحدث كل دقيقة.',
              'Attendance, registrations, employee schedules, workspaces and workshops — one page, refreshed every minute.')}</p>
          </div>
          <div className="mo-hero-side">
            <span className="mo-date"><Icon d={I.cal} size={16} />{fmtDay(clock.today, isRTL, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
            <span className={`mo-date ${isWorkingDay ? '' : 'is-off'}`}><Icon d={I.clock} size={16} />
              {isWorkingDay
                ? `${t('ساعات العمل', 'Working hours')} ${d.hours.start}–${d.hours.end}`
                : t('اليوم ليس يوم عمل', 'Not a working day')}
            </span>
          </div>
        </div>

        {/* ---------- KPIs ---------- */}
        <div className="mo-kpis">
          <Kpi icon={I.people} tone="red" value={live.insideTotal} label={t('داخل فاب لاب الآن', 'Inside FabLab now')} hint={`${live.todayTotal} ${t('زيارة اليوم', 'visits today')}`} />
          <Kpi icon={I.clock} tone="violet" value={d.appointmentsToday.length} label={t('مواعيد اليوم', "Today's appointments")} />
          <Kpi icon={I.file} tone="navy" value={sum('day')} label={t('تسجيلات اليوم', 'Registrations today')} hint={`${sum('month')} ${t('هذا الشهر', 'this month')}`} />
          <Kpi icon={I.inbox} tone="amber" value={pendingTotal} label={t('بانتظار الإجراء', 'Waiting for action')} />
          <Kpi icon={I.badge} tone="green" value={`${presentEmployees}/${employees.length}`} label={t('الموظفون في المبنى', 'Employees in the building')} hint={`${busyEmployees} ${t('مشغول الآن', 'busy now')}`} />
          <Kpi icon={I.desk} tone="navy" value={`${workspaces?.activeBookings || 0}/${workspaces?.units.length || 8}`} label={t('مساحات عمل مشغولة', 'Workspaces booked')} />
          <Kpi icon={I.cap} tone="violet" value={workshops?.running.length || 0} label={t('ورش جارية', 'Workshops running')} hint={`${workshops?.upcoming.length || 0} ${t('قادمة', 'coming up')}`} />
        </div>

        {/* ---------- now: who is where ---------- */}
        <Section id="now" icon={I.pin} title={t('من داخل فاب لاب الآن؟', 'Who is inside right now?')}
          sub={t('حسب تسجيل الدخول والخروج في محطة الحضور اليوم', 'From today\'s check-ins and check-outs at the attendance station')}>
          <div className="mo-now-grid">
            <div className="mo-card">
              <h3>{t('حسب النوع', 'By type')}</h3>
              <div className="mo-types">
                {live.byType.map(ty => {
                  const max = Math.max(1, ...live.byType.map(x => x.today));
                  return (
                    <button type="button" key={ty.key}
                      className={`mo-type ${peopleFilter === ty.key ? 'is-active' : ''} ${ty.today ? '' : 'is-zero'}`}
                      onClick={() => setPeopleFilter(peopleFilter === ty.key ? 'all' : ty.key)}
                      aria-pressed={peopleFilter === ty.key}>
                      <span className="mo-type-name"><i className={`mo-dot tone-${TYPE_TONE[ty.key]}`} />{t(ty.ar, ty.en)}</span>
                      <span className="mo-type-bar"><span style={{ width: `${(ty.inside / max) * 100}%` }} /><span className="is-left" style={{ width: `${((ty.today - ty.inside) / max) * 100}%` }} /></span>
                      <span className="mo-type-nums"><b>{ty.inside}</b><small>/ {ty.today}</small></span>
                    </button>
                  );
                })}
              </div>
              <p className="mo-legend"><i className="mo-sw" />{t('داخل الآن', 'Inside now')}<i className="mo-sw is-left" />{t('حضر اليوم وغادر', 'Came today and left')}</p>
            </div>

            <div className="mo-card">
              <h3>{t('أين هم؟', 'Where are they?')}</h3>
              {live.places.length === 0 ? <Empty>{t('لا يوجد أحد داخل فاب لاب الآن', 'Nobody is inside right now')}</Empty> : (
                <ul className="mo-places">
                  {live.places.map(p => (
                    <li key={p.where}>
                      <span className="mo-place-name">{p.where}</span>
                      <span className="mo-place-types">
                        {Object.entries(p.types).map(([k, n]) => <Pill key={k} tone={TYPE_TONE[k]}>{typeLabel(k)} {n}</Pill>)}
                      </span>
                      <b>{p.total}</b>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mo-card mo-people">
              <h3>
                {t('الموجودون الآن', 'Inside now')}
                {peopleFilter !== 'all' && <button type="button" className="mo-chip-clear" onClick={() => setPeopleFilter('all')}>{typeLabel(peopleFilter)} ✕</button>}
              </h3>
              {people.length === 0 ? <Empty>{t('لا يوجد أحد', 'Nobody')}</Empty> : (
                <ul className="mo-list">
                  {people.map((p, i) => (
                    <li key={`${p.type}-${p.name}-${i}`}>
                      <span className={`mo-avatar tone-${TYPE_TONE[p.type]}`}>{(p.name || '?').trim().charAt(0)}</span>
                      <span className="mo-list-main">
                        <b>{p.name}</b>
                        <small>{typeLabel(p.type)} · {p.where}</small>
                      </span>
                      <span className="mo-list-side">{t('منذ', 'since')} {fmtClock(p.checkInAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="mo-card">
            <h3>{t('مواعيد اليوم في الأقسام', "Today's appointments by section")}</h3>
            {d.appointmentsToday.length === 0 ? <Empty>{t('لا توجد مواعيد معتمدة اليوم', 'No approved appointments today')}</Empty> : (
              <div className="mo-timeline">
                {d.appointmentsToday.map(a => {
                  const when = a.start && a.end && a.start <= clock.now && clock.now < a.end ? 'now'
                    : a.end && a.end <= clock.now ? 'past' : 'later';
                  return (
                    <div key={a.id} className={`mo-slot is-${when}`}>
                      <span className="mo-slot-time">{timeRange(a.start, a.end) || t('طوال اليوم', 'All day')}</span>
                      <span className="mo-slot-main"><b>{a.title || '—'}</b><small>{a.sectionAr}{a.applicantAr ? ` · ${a.applicantAr}` : ''}</small></span>
                      {when === 'now' && <Pill tone="green">{t('الآن', 'Now')}</Pill>}
                      {when === 'past' && <Pill tone="slate">{t('انتهى', 'Done')}</Pill>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Section>

        {/* ---------- employees ---------- */}
        <Section id="employees" icon={I.badge} title={t('الموظفون وجداولهم', 'Employees and their schedules')}
          sub={t(`ماذا يفعل كل موظف الآن (${clock.now}) وما تبقّى من يومه`, `What each employee is doing now (${clock.now}) and the rest of their day`)}>
          {employees.length === 0 ? <Empty>{t('لا يوجد موظفون نشطون', 'No active employees')}</Empty> : (
            <div className="mo-emps">
              {employees.map(e => (
                <article key={e.id} className={`mo-emp ${e.now.length ? 'is-busy' : ''}`}>
                  <header>
                    <span className="mo-avatar tone-navy">{(e.name || '?').trim().charAt(0)}</span>
                    <div className="mo-emp-id">
                      <b>{e.name}</b>
                      <small>{e.sections.join(' · ') || '—'}</small>
                    </div>
                    <div className="mo-emp-status">
                      {e.presence === 'in' && <Pill tone="green">{t('في المبنى منذ', 'In since')} {fmtClock(e.checkInAt)}</Pill>}
                      {e.presence === 'left' && <Pill tone="slate">{t('غادر', 'Left')} {fmtClock(e.checkOutAt)}</Pill>}
                      {e.presence === 'absent' && <Pill tone="amber">{t('لم يسجّل حضوره', 'Not checked in')}</Pill>}
                      {e.online && <span className="mo-online">{t('متصل بالنظام', 'Online')}</span>}
                    </div>
                  </header>

                  <div className="mo-emp-now">
                    <span className="mo-emp-label">{t('الآن', 'Now')}</span>
                    {e.now.length === 0 ? <span className="mo-muted">{t('لا يوجد شيء في جدوله الآن', 'Nothing scheduled right now')}</span> : (
                      e.now.map((it, i) => (
                        <div key={i} className="mo-emp-item is-now">
                          <Pill tone={it.kind === 'task' ? 'red' : it.kind === 'workshop' ? 'violet' : it.kind === 'plan' ? 'green' : 'navy'}>{t(...(KIND[it.kind] || [it.kind, it.kind]))}</Pill>
                          <b>{it.title}</b>
                          <small>{timeRange(it.start, it.end)}{it.where ? ` · ${it.where}` : ''}</small>
                        </div>
                      ))
                    )}
                    {e.next && (
                      <div className="mo-emp-next">
                        <span className="mo-emp-label">{t('التالي', 'Next')}</span>
                        <span>{e.next.start} · {t(...(KIND[e.next.kind] || [e.next.kind, e.next.kind]))}: {e.next.title}</span>
                      </div>
                    )}
                  </div>

                  {e.today.length > 0 && (
                    <details className="mo-emp-day">
                      <summary>{t('جدول اليوم', "Today's schedule")} ({e.today.length})</summary>
                      <ul>
                        {e.today.map((it, i) => (
                          <li key={i} className={it.end && it.end <= clock.now ? 'is-past' : ''}>
                            <span className="mo-emp-time">{timeRange(it.start, it.end) || t('اليوم', 'Today')}</span>
                            <span>{t(...(KIND[it.kind] || [it.kind, it.kind]))}: {it.displaced ? <s>{it.title}</s> : it.title}{it.where ? ` · ${it.where}` : ''}</span>
                            {it.kind === 'plan' && it.displaced && <small>{t(`مؤجلة بسبب: ${it.displacedBy || 'مهمة مُضافة'}`, 'Postponed by added work')}</small>}
                            {it.kind === 'plan' && it.planKind === 'extra' && <small>{t('عمل مُضاف فوق الخطة', 'Added on top of the plan')}</small>}
                            {it.kind === 'task' && it.status && <small>{it.awaiting ? t('بانتظار قبول الموظف', 'Awaiting acceptance') : it.doneToday ? t('أُنجز اليوم ✓', 'Done today ✓') : t(...(TASK_STATUS[it.status] || [it.status, it.status]))}</small>}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  <footer className="mo-emp-stats">
                    <span><b>{e.tasks.open}</b>{t('مهام مفتوحة', 'open tasks')}</span>
                    <span><b>{e.tasks.inProgress}</b>{t('قيد التنفيذ', 'in progress')}</span>
                    <span className={e.tasks.overdue ? 'is-bad' : ''}><b>{e.tasks.overdue}</b>{t('متأخرة', 'overdue')}</span>
                    {e.tasks.awaiting > 0 && <span><b>{e.tasks.awaiting}</b>{t('بانتظار القبول', 'awaiting')}</span>}
                    <span><b>{e.tasks.doneThisWeek}</b>{t('أُنجزت هذا الأسبوع', 'done this week')}</span>
                  </footer>
                </article>
              ))}
            </div>
          )}
        </Section>

        {/* ---------- registrations ---------- */}
        <Section id="registrations" icon={I.file} title={t('التسجيلات', 'Registrations')}
          sub={t(`الأسبوع من ${fmtDay(clock.weekStart, isRTL)} · الشهر من ${fmtDay(clock.monthStart, isRTL)} · السنة ${clock.year}`,
            `Week from ${fmtDay(clock.weekStart, isRTL)} · month from ${fmtDay(clock.monthStart, isRTL)} · year ${clock.year}`)}>
          <div className="mo-card">
            <div className="mo-chart-head">
              <h3>{chartMode === '30d' ? t('التسجيلات في آخر 30 يومًا', 'Registrations, last 30 days') : t(`التسجيلات حسب الشهر · ${clock.year}`, `Registrations by month · ${clock.year}`)}</h3>
              <div className="mo-chart-filters">
                <select value={chartModule} onChange={e => setChartModule(e.target.value)} aria-label={t('القسم', 'Module')}>
                  <option value="all">{t('كل الأقسام', 'All modules')}</option>
                  {reg.modules.map(m => <option key={m.key} value={m.key}>{t(m.ar, m.en)}</option>)}
                </select>
                <div className="mo-seg" role="group">
                  <button type="button" className={chartMode === '30d' ? 'is-on' : ''} onClick={() => setChartMode('30d')}>{t('30 يومًا', '30 days')}</button>
                  <button type="button" className={chartMode === 'year' ? 'is-on' : ''} onClick={() => setChartMode('year')}>{t('السنة', 'Year')}</button>
                </div>
              </div>
            </div>
            <div className="mo-chart" dir="ltr">
              <ResponsiveContainer width="100%" height={230}>
                <BarChart data={chartData} margin={{ top: 8, right: 18, left: -14, bottom: 0 }} barCategoryGap={chartMode === '30d' ? 3 : 10}>
                  <CartesianGrid vertical={false} stroke="var(--mo-grid)" />
                  <XAxis dataKey="label" tick={{ fill: 'var(--fx-ink-3)', fontSize: 11 }} tickLine={false} axisLine={false}
                    interval={chartMode === '30d' ? 'preserveStartEnd' : 0} minTickGap={28} padding={{ left: 6, right: 6 }} />
                  <YAxis allowDecimals={false} tick={{ fill: 'var(--fx-ink-3)', fontSize: 11 }} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: 'var(--mo-cursor)' }} content={({ active, payload }) => active && payload?.length ? (
                    <div className="mo-tip"><b>{payload[0].value}</b> {t('تسجيل', 'registrations')}<small>{payload[0].payload.label}</small></div>
                  ) : null} />
                  <Bar dataKey="value" fill="var(--mo-bar)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="mo-reg-grid">
            <div className="mo-card mo-table-card">
              <h3>{t('حسب قسم النظام', 'By system module')}</h3>
              <table className="mo-table">
                <thead>
                  <tr>
                    <th>{t('القسم', 'Module')}</th>
                    <th>{t('اليوم', 'Today')}</th><th>{t('الأسبوع', 'Week')}</th><th>{t('الشهر', 'Month')}</th><th>{t('السنة', 'Year')}</th><th>{t('الإجمالي', 'Total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {reg.modules.map(m => (
                    <tr key={m.key} className={m.total ? '' : 'is-empty'}>
                      <th scope="row">{t(m.ar, m.en)}</th>
                      <td><Num v={m.day} /></td><td><Num v={m.week} /></td><td><Num v={m.month} /></td><td><Num v={m.year} /></td><td><Num v={m.total} /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">{t('المجموع', 'Total')}</th>
                    <td>{sum('day')}</td><td>{sum('week')}</td><td>{sum('month')}</td><td>{sum('year')}</td><td>{sum('total')}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mo-reg-side">
              <div className="mo-card mo-table-card">
                <h3>{t('طلبات المستفيدين حسب قسم فاب لاب', 'Beneficiary requests by FabLab section')}</h3>
                <table className="mo-table">
                  <thead>
                    <tr><th>{t('القسم', 'Section')}</th><th>{t('اليوم', 'Today')}</th><th>{t('الأسبوع', 'Week')}</th><th>{t('الشهر', 'Month')}</th><th>{t('السنة', 'Year')}</th><th>{t('معلّق', 'Pending')}</th></tr>
                  </thead>
                  <tbody>
                    {reg.sections.map(s => (
                      <tr key={s.key} className={s.total ? '' : 'is-empty'}>
                        <th scope="row">{isRTL ? s.ar : s.key}</th>
                        <td><Num v={s.day} /></td><td><Num v={s.week} /></td><td><Num v={s.month} /></td><td><Num v={s.year} /></td>
                        <td>{s.pending ? <Pill tone="amber">{s.pending}</Pill> : <Num v={0} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mo-card mo-table-card">
                <h3>{t('حسب نوع المتقدّم', 'By applicant type')}</h3>
                {reg.applicantTypes.length === 0 ? <Empty>{t('لا توجد تسجيلات', 'No registrations')}</Empty> : (
                  <table className="mo-table">
                    <thead>
                      <tr><th>{t('النوع', 'Type')}</th><th>{t('اليوم', 'Today')}</th><th>{t('الأسبوع', 'Week')}</th><th>{t('الشهر', 'Month')}</th><th>{t('السنة', 'Year')}</th></tr>
                    </thead>
                    <tbody>
                      {reg.applicantTypes.map(a => (
                        <tr key={a.key}>
                          <th scope="row">{isRTL ? a.ar : a.key}</th>
                          <td><Num v={a.day} /></td><td><Num v={a.week} /></td><td><Num v={a.month} /></td><td><Num v={a.year} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="mo-card">
                <h3>{t('بانتظار الإجراء', 'Waiting for action')}</h3>
                {d.pending.filter(p => p.count).length === 0 ? <Empty>{t('لا يوجد شيء معلّق', 'Nothing waiting')}</Empty> : (
                  <ul className="mo-pending">
                    {d.pending.filter(p => p.count).map(p => (
                      <li key={p.key}><span>{t(p.ar, p.en)}</span><b>{p.count}</b></li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </Section>

        {/* ---------- workspaces ---------- */}
        {workspaces && (
          <Section id="workspaces" icon={I.desk} title={t('مساحات العمل', 'Workspaces')}
            sub={t(`${workspaces.activeBookings} محجوزة الآن · ${workspaces.upcomingBookings} حجز قادم · ${workspaces.pending} طلب بانتظار الموافقة · ${workspaces.insideNow} شخص داخلها الآن`,
              `${workspaces.activeBookings} booked now · ${workspaces.upcomingBookings} upcoming · ${workspaces.pending} awaiting approval · ${workspaces.insideNow} people inside now`)}>
            <div className="mo-units">
              {workspaces.units.map(u => {
                const b = u.booking;
                const left = b ? daysBetween(clock.today, b.endDate) : null;
                return (
                  <article key={u.code} className={`mo-unit ${b ? 'is-busy' : ''}`}>
                    <header>
                      <b>{u.code}</b>
                      {b ? <Pill tone="navy">{t('محجوزة', 'Booked')}</Pill> : <Pill tone="green">{t('متاحة', 'Free')}</Pill>}
                    </header>
                    {b ? (
                      <>
                        <p className="mo-unit-project">{b.projectName}</p>
                        <p className="mo-unit-meta">{b.leader}{b.organization ? ` · ${b.organization}` : ''}</p>
                        <dl>
                          <div><dt>{t('الفريق', 'Team')}</dt><dd>{b.people}</dd></div>
                          <div><dt>{t('داخلها الآن', 'Inside')}</dt><dd>{u.insideNow}</dd></div>
                          <div><dt>{t('الوقت', 'Time')}</dt><dd dir="ltr">{b.startTime}–{b.endTime}</dd></div>
                        </dl>
                        <p className="mo-unit-range">{range(b.startDate, b.endDate, isRTL)} · {left === 0 ? t('ينتهي اليوم', 'ends today') : t(`باقي ${left} يوم`, `${left} days left`)}</p>
                      </>
                    ) : (
                      <p className="mo-unit-meta">{u.nextBooking
                        ? `${t('الحجز القادم', 'Next booking')}: ${fmtDay(u.nextBooking.startDate, isRTL)} · ${u.nextBooking.projectName}`
                        : t('لا يوجد حجز قادم', 'No upcoming booking')}</p>
                    )}
                  </article>
                );
              })}
            </div>
          </Section>
        )}

        {/* ---------- workshops ---------- */}
        {workshops && (
          <Section id="workshops" icon={I.cap} title={t('الورش التدريبية', 'Workshops')}
            sub={t(`هذه السنة: ${workshops.year.workshops} ورشة · ${workshops.year.completed} مكتملة · ${workshops.year.students} متدرب مسجّل`,
              `This year: ${workshops.year.workshops} workshops · ${workshops.year.completed} completed · ${workshops.year.students} trainees registered`)}>
            {[['running', t('جارية الآن', 'Running now')], ['upcoming', t('قادمة', 'Coming up')], ['finished', t('انتهت مؤخرًا', 'Recently finished')]].map(([key, label]) => (
              workshops[key].length > 0 && (
                <div key={key} className="mo-ws-group">
                  <h3 className="mo-group-title">{label} <span>{workshops[key].length}</span></h3>
                  <div className="mo-workshops">
                    {workshops[key].map(w => {
                      const pct = w.max ? Math.min(100, Math.round((w.registered / w.max) * 100)) : null;
                      return (
                        <article key={w.id} className="mo-workshop" style={w.color ? { '--mo-accent': w.color } : undefined}>
                          <header>
                            <b>{w.title}</b>
                            {w.isEducation && <Pill tone="teal">{t('تعليم', 'Education')}</Pill>}
                          </header>
                          <p className="mo-unit-meta">{range(w.startDate, w.endDate, isRTL)}{w.startTime ? ` · ${timeRange(w.startTime, w.endTime)}` : ''}{w.room ? ` · ${w.room}` : ''}</p>
                          <p className="mo-unit-meta">
                            {w.presenter && <>{t('المقدّم', 'Presenter')}: {w.presenter}</>}
                            {w.presenter && w.employee && ' · '}
                            {w.employee && <>{t('المسؤول', 'Owner')}: {w.employee}</>}
                          </p>
                          <div className="mo-progress">
                            <div className="mo-progress-head">
                              <span>{t('المسجّلون', 'Registered')}</span>
                              <b>{w.registered}{w.max ? ` / ${w.max}` : ''}</b>
                            </div>
                            {pct !== null && <div className="mo-progress-bar"><span style={{ width: `${pct}%` }} /></div>}
                          </div>
                          <div className="mo-workshop-foot">
                            {w.phase === 'running' && <span>{t('حضر اليوم', 'Attended today')}: <b>{w.attendedToday}</b></span>}
                            {w.pendingPayment > 0 && <Pill tone="amber">{w.pendingPayment} {t('دفع بانتظار التحقق', 'payments to check')}</Pill>}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )
            ))}
            {!workshops.running.length && !workshops.upcoming.length && !workshops.finished.length &&
              <Empty>{t('لا توجد ورش جارية أو قادمة', 'No running or upcoming workshops')}</Empty>}
          </Section>
        )}

        {/* ---------- coming up ---------- */}
        <Section id="upcoming" icon={I.flag} title={t('القادم', 'Coming up')}
          sub={t('زيارات فاب لاب في الثلاثين يومًا القادمة وأحداث التقويم في الأسبوعين القادمين', 'FabLab visits in the next 30 days and calendar events in the next two weeks')}>
          <div className="mo-two">
            <div className="mo-card">
              <h3>{t('زيارات فاب لاب', 'FabLab visits')}</h3>
              {d.visits.length === 0 ? <Empty>{t('لا توجد زيارات قادمة', 'No upcoming visits')}</Empty> : (
                <ul className="mo-list">
                  {d.visits.map(v => (
                    <li key={v.id}>
                      <span className="mo-datebox"><b>{fmtDay(v.date, isRTL, { day: 'numeric' })}</b><small>{fmtDay(v.date, isRTL, { month: 'short' })}</small></span>
                      <span className="mo-list-main">
                        <b>{v.entity}</b>
                        <small>{timeRange(v.start, v.end)}{v.visitors ? ` · ${v.visitors} ${t('زائر', 'visitors')}` : ''}</small>
                      </span>
                      <Pill tone={v.status === 'approved' ? 'green' : 'amber'}>{t(...(VISIT_STATUS[v.status] || [v.status, v.status]))}</Pill>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mo-card">
              <h3>{t('أحداث التقويم', 'Calendar events')}</h3>
              {d.events.length === 0 ? <Empty>{t('لا توجد أحداث في الأسبوعين القادمين', 'Nothing in the next two weeks')}</Empty> : (
                <ul className="mo-list">
                  {d.events.map(ev => (
                    <li key={ev.id}>
                      <span className="mo-datebox" style={ev.color ? { '--mo-accent': ev.color } : undefined}><b>{fmtDay(ev.startDate, isRTL, { day: 'numeric' })}</b><small>{fmtDay(ev.startDate, isRTL, { month: 'short' })}</small></span>
                      <span className="mo-list-main">
                        <b>{ev.title}</b>
                        <small>{range(ev.startDate, ev.endDate, isRTL)}{ev.assignedTo ? ` · ${ev.assignedTo}` : ''}</small>
                      </span>
                      {ev.important && <Pill tone="red">{t('مهم', 'Important')}</Pill>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Section>

        {/* ---------- year calendar ---------- */}
        <Section id="calendar" icon={I.cal} title={t('التقويم السنوي', 'Year calendar')}
          sub={t('الأحداث والعطل ومواعيد التسجيل ومهام الموظفين', 'Events, holidays, registration appointments and employee tasks')}>
          <div className="mo-calendar">
            <YearCalendar apiClient={calendarClient} readOnly showSchedule />
          </div>
        </Section>

        <footer className="mo-footer">
          <img src="/fablab.png" alt="" />
          <span>{t('فاب لاب الأحساء · صفحة للعرض فقط تتحدث تلقائيًا كل دقيقة', 'FabLab Al-Ahsa · view-only page, refreshes every minute')}</span>
        </footer>
      </main>
    </div>
  );
};

export default ManagerOverview;
