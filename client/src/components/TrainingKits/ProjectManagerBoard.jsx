import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import employeeApi from '../../config/employeeApi';
import KitList, { KitGroups } from './KitList';
import KitReview from './KitReview';
import { errorText } from './kitApi';
import { KIT_KIND } from './kinds';
import { PLAN_KIND } from '../ExecutionPlans/planKind';
import { WR_KIND } from '../Requests/workshop/wrKind';
import { PRODUCT_KIND } from '../Products/prKind';
import { MEETING_KIND } from '../Requests/meeting/mtKind';
import { MEDIA_KIND } from '../Requests/media/mediaKind';
import { FR_KIND } from '../Requests/finance/frKind';
import MediaReview from '../Requests/media/MediaReview';
import AssignedTasksBoard from '../Tasks/AssignedTasksBoard';
import SupportReviewBoard from '../ProjectSupport/SupportReviewBoard';
import RequestDecisionLog from '../shared/RequestDecisionLog';
import PlanProgress from '../ExecutionPlans/PlanProgress';
import TaskFormModal from '../Tasks/TaskFormModal';
import NotificationsPanel, { useUnreadNotifications } from '../Tasks/NotificationsPanel';
import CustodyBoard from '../Custody/CustodyBoard';
import WorkshopObjectivesBoard, { waitingForMeasure } from '../Workshops/WorkshopObjectivesBoard';
import '../Employee/Employee.css';
import './TrainingKits.css';
import '../ExecutionPlans/Plans.css';
import '../Employee/Employee.fx.css';
import EmployeeChat from '../Chat/EmployeeChat';
import PushButton from '../shared/PushButton';
import VisitSchedule from '../Visits/VisitSchedule';
// Dashboard theme — imported last so it sits on top of the CSS above.
import '../../styles/fx.css';

// لوحة إدارة المشاريع — the project manager's own board (an employee login
// flagged as مسؤول إدارة المشاريع). Training kits and execution plans
// waiting for her review, and every one that passed through her, each with
// its full history and files.
const TYPES = [
  { key: 'kits', kind: KIT_KIND, label: 'الحقائب التدريبية', plural: 'الحقائب', none: 'لا توجد حقائب' },
  { key: 'plans', kind: PLAN_KIND, label: 'الخطط التنفيذية', plural: 'الخطط', none: 'لا توجد خطط' },
  { key: 'workshops', kind: WR_KIND, label: 'طلبات الورش', plural: 'طلبات الورش', none: 'لا توجد طلبات ورش' },
  // The finance form of a workshop (issued from its kit, sent by the
  // section head): she reviews it before the manager's final approval.
  { key: 'finance', kind: FR_KIND, label: 'نماذج المالية للورش', plural: 'نماذج المالية', none: 'لا توجد نماذج مالية' },
  { key: 'products', kind: PRODUCT_KIND, label: 'طلبات المنتجات', plural: 'طلبات المنتجات', none: 'لا توجد طلبات منتجات' },
  { key: 'meetings', kind: MEETING_KIND, label: 'اللقاءات التقنية', plural: 'مقترحات اللقاءات', none: 'لا توجد مقترحات لقاءات' },
  // The design request has its own line: she approves the brief first,
  // then the admin page and the media supervisor make the design before it
  // comes back to her, so «معادة» means «with the media team or the employee».
  { key: 'media', kind: MEDIA_KIND, label: 'طلبات التصميم', plural: 'طلبات التصميم', none: 'لا توجد طلبات تصميم', returnedLabel: 'لدى الإعلام أو المنفذ' }
];
// Sidebar icon tiles for the document types.
const TYPE_ICON_PATHS = {
  kits: ['M5 7h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z', 'M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2', 'M3 13h18'],
  plans: ['M4 22V4', 'M4 4h12l-2 4 2 4H4'],
  workshops: ['M22 10L12 5 2 10l10 5 10-5z', 'M6 12v5c3 2 9 2 12 0v-5'],
  finance: ['M12 1v22', 'M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'],
  products: ['M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z', 'M3.27 6.96L12 12.01l8.73-5.05', 'M12 22.08V12'],
  meetings: ['M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z', 'M19 10v2a7 7 0 0 1-14 0v-2', 'M12 19v3', 'M8 22h8'],
  media: ['M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z', 'M15.5 8.5a5 5 0 0 1 0 7', 'M18.5 5.5a9 9 0 0 1 0 13']
};
// Sidebar entries that are not review queues: the tasks she assigned and
// the live feed of employees' answers / updates.
const EXTRA = [
  { key: 'objectives', label: 'قياس أهداف الورش' },
  { key: 'progress', label: 'سير الخطط والتقارير الشهرية' },
  { key: 'visits', label: 'جدول الزيارات' },
  { key: 'custody', label: 'العهد' },
  { key: 'tasks', label: 'المهام المسندة' },
  { key: 'support', label: 'طلبات دعم المشاريع' },
  { key: 'decisions', label: 'طلبات المستفيدين والاستشارات' },
  { key: 'notifications', label: 'الإشعارات' },
  { key: 'chat', label: 'المحادثات' }
];
TYPE_ICON_PATHS.progress = ['M3 3v18h18', 'M7 15l4-4 3 3 5-6'];
TYPE_ICON_PATHS.visits = ['M8 2v4', 'M16 2v4', 'M3 10h18', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M9 16l2 2 4-4'];
TYPE_ICON_PATHS.objectives = ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 12h.01'];
TYPE_ICON_PATHS.decisions = ['M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2', 'M9 3h6v4H9z', 'M9 12h6', 'M9 16h4'];
TYPE_ICON_PATHS.support = ['M4 12a4 4 0 0 1 4-4h1l3-3 3 3h1a4 4 0 0 1 4 4v2H4z', 'M4 14h16v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z', 'M12 3v5'];
TYPE_ICON_PATHS.custody = ['M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2', 'M9 3h6v4H9z', 'M9 14l2 2 4-4'];
TYPE_ICON_PATHS.tasks = ['M9 11l3 3L22 4', 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'];
TYPE_ICON_PATHS.chat = ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'];
TYPE_ICON_PATHS.notifications = ['M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9', 'M13.73 21a2 2 0 0 1-3.46 0'];
const TypeIcon = ({ name }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {(TYPE_ICON_PATHS[name] || TYPE_ICON_PATHS.kits).map(d => <path key={d} d={d} />)}
  </svg>
);

const TABS = [
  { key: 'queue', label: 'بانتظار مراجعتي', icon: '⏳' },
  { key: 'manager', label: 'لدى المدير', icon: '📤' },
  { key: 'returned', label: 'معادة للتعديل', icon: '↩' },
  { key: 'approved', label: 'المعتمدة', icon: '✓' },
  { key: 'all', label: 'الكل', icon: '🗂' }
];
// A just-sent training kit the manager opened first is with the manager.
const heldByManager = (k) => k.status === 'pm_review' && k.lock?.by === 'manager';
const inTab = (k, key) => ({
  queue: ['pm_review', 'brief_pm'].includes(k.status) && !heldByManager(k),
  manager: ['manager_review', 'brief_manager'].includes(k.status) || heldByManager(k),
  returned: ['returned', 'intake', 'design', 'admin_check', 'employee_check', 'returned_employee'].includes(k.status),
  approved: k.status === 'approved',
  all: true
}[key]);

const ProjectManagerBoard = () => {
  const navigate = useNavigate();
  const [dashRoot, setDashRoot] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('employeeTheme') || 'dark');
  const [me, setMe] = useState(null); // { isPM, pmName }
  const [lists, setLists] = useState({});
  // ?type=… (a phone notification opens «الإشعارات») wins over the saved choice.
  const [type, setType] = useState(() => {
    const known = (t) => [...TYPES, ...EXTRA].some(x => x.key === t);
    const fromUrl = new URLSearchParams(window.location.search).get('type');
    if (known(fromUrl)) return fromUrl;
    const t = localStorage.getItem('pmBoardType');
    return known(t) ? t : 'kits';
  });
  const [tab, setTab] = useState('queue');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  // Sidebar drawer on small screens.
  const [navOpen, setNavOpen] = useState(false);
  const employee = useMemo(() => { try { return JSON.parse(localStorage.getItem('employeeData') || 'null'); } catch { return null; } }, []);
  const extra = EXTRA.find(t => t.key === type);
  const T = TYPES.find(t => t.key === type) || TYPES[0];
  const [assigning, setAssigning] = useState(false);
  const [tasksKey, setTasksKey] = useState(0);
  const [unread, , setUnread] = useUnreadNotifications(employeeApi, 'pm', !!me?.isPM);
  // Custody records waiting for an entry / exit approval.
  const [custodyWaiting, setCustodyWaiting] = useState(0);
  const [supportOpen, setSupportOpen] = useState(0); // project support requests awaiting a decision
  // Workshops from training kits that ended and wait for their objectives to be measured.
  const [objWaiting, setObjWaiting] = useState(0);
  // «المحادثات» unread messages for the sidebar badge.
  const [chatUnread, setChatUnread] = useState(0);
  useEffect(() => {
    if (!me?.isPM) return undefined;
    let live = true;
    const tick = () => employeeApi.get('/chat/unread').then(({ data }) => { if (live) setChatUnread(data.total || 0); }).catch(() => {});
    tick();
    const t = setInterval(tick, 20000);
    return () => { live = false; clearInterval(t); };
  }, [me]);

  useEffect(() => {
    if (!localStorage.getItem('employeeToken')) { navigate('/login'); return; }
    employeeApi.get('/training-kits/pm/status').then(({ data }) => setMe(data)).catch(() => setMe({ isPM: false }));
  }, [navigate]);

  const load = useCallback(async () => {
    const next = {};
    await Promise.all(TYPES.map(async (t) => {
      try {
        const { data } = await employeeApi.get(t.kind.routes.pm.list);
        next[t.key] = Array.isArray(data) ? data : [];
      } catch (err) {
        next[t.key] = [];
        toast.error(errorText(err, `تعذّر تحميل ${t.label}`));
      }
    }));
    setLists(next);
    // Project support requests: the final decision is the manager's (this
    // board only follows them), so no count here.
    setSupportOpen(0);
    employeeApi.get('/custody/pm').then(({ data }) => setCustodyWaiting((data.records || []).filter(r => ['entry_pending', 'exit_pending'].includes(r.status)).length)).catch(() => {});
    employeeApi.get('/workshops/pm/objectives-board').then(({ data }) => setObjWaiting((data.workshops || []).filter(waitingForMeasure).length)).catch(() => {});
  }, []);
  useEffect(() => { if (me?.isPM) load(); }, [me, load]);

  const toggleTheme = () => setTheme(t => { const n = t === 'dark' ? 'light' : 'dark'; localStorage.setItem('employeeTheme', n); return n; });
  const switchType = (key) => { setType(key); setOpen(null); setSearch(''); try { localStorage.setItem('pmBoardType', key); } catch { /* ignore */ } };

  const docs = lists[type] || [];
  const q = search.trim().toLowerCase();
  const shown = docs.filter(k => inTab(k, tab)
    && (!q || `${k.title || ''} ${k.author?.name || ''} ${k.label || ''} ${T.kind.fmtNo(k.number)}`.toLowerCase().includes(q)));

  return (
    <div ref={setDashRoot} className={`employee-dashboard fx pm-board ${navOpen ? 'nav-open' : ''}`} dir="rtl" data-page="employee" data-theme={theme}>
      {/* Sidebar — the document types waiting for review */}
      <aside className="emp-side" aria-label="أنواع المستندات">
        <div className="emp-side-brand">
          <span className="emp-side-logo"><img src="/logo.png" alt="" /></span>
          <span className="emp-side-brand-text">
            <b>FABLAB</b>
            <small>لوحة إدارة المشاريع</small>
          </span>
          <button type="button" className="emp-side-close" onClick={() => setNavOpen(false)} aria-label="إغلاق القائمة">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <div className="emp-side-me">
          <span className="emp-side-avatar" aria-hidden="true">{(employee?.name || '؟').trim().charAt(0)}</span>
          <span className="emp-side-me-text">
            <b>{employee?.name}</b>
            <small>مسؤول إدارة المشاريع</small>
          </span>
        </div>
        {me && me.isPM && (
          <nav className="ep-kindswitch emp-nav" role="tablist" aria-label="نوع المستندات">
            {TYPES.map(t => {
              const waiting = (lists[t.key] || []).filter(k => inTab(k, 'queue')).length;
              return (
                <button key={t.key} type="button" role="tab" className={`emp-tab ${type === t.key ? 'active' : ''}`} aria-selected={type === t.key} onClick={() => { switchType(t.key); setNavOpen(false); }}>
                  <span className="emp-tab-icon"><TypeIcon name={t.key} /></span>
                  <span className="emp-tab-label">{t.label}</span>
                  {waiting > 0 && <span className="c" title="بانتظار مراجعتك">{waiting}</span>}
                </button>
              );
            })}
            {EXTRA.map(t => (
              <button key={t.key} type="button" role="tab" className={`emp-tab ${type === t.key ? 'active' : ''}`} aria-selected={type === t.key} onClick={() => { switchType(t.key); setNavOpen(false); }}>
                <span className="emp-tab-icon"><TypeIcon name={t.key} /></span>
                <span className="emp-tab-label">{t.label}</span>
                {t.key === 'notifications' && unread > 0 && <span className="c" title="غير مقروءة">{unread > 99 ? '99+' : unread}</span>}
                {t.key === 'custody' && custodyWaiting > 0 && <span className="c" title="بانتظار الاعتماد">{custodyWaiting}</span>}
                {t.key === 'objectives' && objWaiting > 0 && <span className="c" title="ورش انتهت بانتظار تقييمك لأهدافها">{objWaiting}</span>}
                {t.key === 'support' && supportOpen > 0 && <span className="c" title="بانتظار القرار">{supportOpen}</span>}
                {t.key === 'chat' && chatUnread > 0 && <span className="c" title="رسائل غير مقروءة">{chatUnread > 99 ? '99+' : chatUnread}</span>}
              </button>
            ))}
          </nav>
        )}
        <div className="emp-side-foot">
          <button type="button" className="emp-side-link" onClick={() => navigate('/employee/dashboard')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>
            <span>العودة إلى لوحة الموظف</span>
          </button>
        </div>
      </aside>
      <div className="emp-scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />

      <div className="emp-main">
      <header className="emp-topbar">
        <div className="emp-topbar-left">
          <button type="button" className="emp-hamburger" onClick={() => setNavOpen(true)} aria-label="فتح القائمة" aria-expanded={navOpen}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
          </button>
          <div className="emp-brand-block">
            <span className="emp-badge">لوحة إدارة المشاريع</span>
            <h1 className="emp-logo">{extra ? extra.label : T.label}</h1>
          </div>
        </div>
        <div className="emp-topbar-right">
          <PushButton api={employeeApi} isRTL className="emp-push-btn" bell="pm" />
          <button className="emp-theme-btn" onClick={toggleTheme} aria-label="تبديل المظهر" title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}>
            {theme === 'dark' ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
            )}
          </button>
          <div className="emp-user-info">
            <span className="emp-user-avatar" aria-hidden="true">{(employee?.name || '؟').trim().charAt(0)}</span>
            <span className="emp-user-text">
              <span className="emp-user-name">{employee?.name}</span>
              <span className="emp-user-section">مسؤول إدارة المشاريع</span>
            </span>
          </div>
          <button className="emp-logout-btn" onClick={() => navigate('/employee/dashboard')} title="لوحة الموظف" aria-label="لوحة الموظف">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>
          </button>
        </div>
      </header>

      {me && !me.isPM ? (
        <div className="emp-content">
          <div className="tk" data-theme={theme}>
            <div className="tk-blank">
              <span className="big">🔒</span>
              <b>هذه الصفحة مخصصة لمسؤول إدارة المشاريع</b>
              <span>{me.pmName ? `مسؤول إدارة المشاريع الحالي: ${me.pmName}.` : 'لم يُحدَّد مسؤول إدارة المشاريع بعد — يحدده المدير من «الحقائب التدريبية» في لوحة المدير.'}</span>
              <button type="button" className="tk-btn" onClick={() => navigate('/employee/dashboard')}>العودة إلى لوحة الموظف</button>
            </div>
          </div>
        </div>
      ) : extra ? (
        <div className="emp-content">
          {type === 'objectives'
            ? <div className="tk" data-theme={theme}><WorkshopObjectivesBoard api={employeeApi} listUrl="/workshops/pm/objectives-board" itemBase="/workshops/pm" onCount={setObjWaiting} /></div>
            : type === 'progress'
            ? <PlanProgress api={employeeApi} scope="pm" theme={theme} />
            : type === 'visits'
            ? <VisitSchedule api={employeeApi} url="/visit-schedule/pm" theme={theme} />
            : type === 'custody'
            ? <CustodyBoard api={employeeApi} base="/custody/pm" theme={theme} target={dashRoot} onWaiting={setCustodyWaiting} />
            : type === 'chat'
            ? <EmployeeChat api={employeeApi} portalTarget={dashRoot} theme={theme} onUnreadChange={setChatUnread} />
            : type === 'support'
            ? <SupportReviewBoard api={employeeApi} mode="pm" theme={theme} onCount={setSupportOpen} />
            : type === 'decisions'
            ? <RequestDecisionLog api={employeeApi} base="/decision-log/pm" theme={theme} />
            : type === 'tasks'
            ? <AssignedTasksBoard api={employeeApi} theme={theme} mode="pm" reloadKey={tasksKey} onCreate={() => setAssigning(true)} />
            : <NotificationsPanel api={employeeApi} audience="pm" theme={theme} onUnreadChange={setUnread} />}
          {assigning && <TaskFormModal api={employeeApi} theme={theme} mode="pm" onClose={() => setAssigning(false)} onCreated={() => setTasksKey(k => k + 1)} />}
        </div>
      ) : (
        <div className="emp-content">
          <div className="emp-tabs emp-seg" role="tablist" aria-label="حالة المستندات">
            {TABS.map((t) => {
              const n = docs.filter(k => inTab(k, t.key)).length;
              return (
                <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`emp-tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
                  <span className="emp-tab-icon">{t.icon}</span>
                  <span className="emp-tab-label">{t.key === 'all' ? `كل ${T.plural}` : t.key === 'returned' && T.returnedLabel ? T.returnedLabel : t.label}</span>
                  {n > 0 && <span className="c">{n}</span>}
                </button>
              );
            })}
          </div>
          <div className="tk" data-theme={theme}>
            <div className="tk-tab-head">
              <div>
                <h3>{T.label} — {TABS.find(t => t.key === tab)?.label}</h3>
                <p>{tab === 'queue'
                  ? `${T.plural} التي أرسلها الموظفون لمراجعتك. افتح أيًّا منها لتراجع محتواها وسجل تعديلاتها وملفاتها، ثم اعتمدها للمدير أو أعدها مع ملاحظاتك.`
                  : `نسخة من كل ${type === 'kits' ? 'حقيبة' : 'خطة'} مرّت عليك، بكل إصداراتها وملفاتها — يمكنك تنزيلها أو طباعتها في أي وقت.`}</p>
              </div>
              <input className="tk-in" style={{ maxWidth: 280 }} placeholder={type === 'kits' ? 'بحث بالاسم أو الموظف أو الرقم…' : 'بحث بالفترة أو الموظف أو الرقم…'} value={search} onChange={(e) => setSearch(e.target.value)} aria-label="بحث" />
            </div>
            {(() => {
              const listEmpty = {
                title: tab === 'queue' ? `${T.none} بانتظار مراجعتك` : `${T.none} هنا`,
                text: tab === 'queue' ? 'ستظهر هنا فور إرسال أي موظف للمراجعة، ويصلك بريد بذلك.' : ''
              };
              // Training kits are split by the employee who prepared them.
              return type === 'kits'
                ? <KitGroups kits={shown} kind={T.kind} waiting={(k) => inTab(k, 'queue')} onOpen={(k) => setOpen(k.id)} empty={listEmpty} />
                : <KitList kits={shown} kind={T.kind} showAuthor onOpen={(k) => setOpen(k.id)} empty={listEmpty} />;
            })()}
          </div>
        </div>
      )}
      </div>{/* .emp-main */}

      {open && dashRoot && !extra && (T.key === 'media'
        ? <MediaReview api={employeeApi} role="pm" requestId={open} portalTarget={dashRoot} theme={theme}
            onClose={() => { setOpen(null); load(); }} onChanged={load} />
        : <KitReview api={employeeApi} scope="pm" kind={T.kind} kitId={open} portalTarget={dashRoot} theme={theme}
            onClose={() => { setOpen(null); load(); }} onChanged={load} />)}
    </div>
  );
};

export default ProjectManagerBoard;
