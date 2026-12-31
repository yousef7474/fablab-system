import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../config/api';
import OvertimeApprovals from './OvertimeApprovals';
import FablabVisitApprovals from './FablabVisitApprovals';
import VolunteerOpportunityApprovals from './VolunteerOpportunityApprovals';
import ApprovalArchiveTab from '../Admin/ApprovalArchiveTab';
import RecentlyDeleted from './RecentlyDeleted';
import StandaloneHandovers from '../Handovers/StandaloneHandovers';
import SupportReviewBoard from '../ProjectSupport/SupportReviewBoard';
import FollowUpBoard from '../ProjectSupport/FollowUpBoard';
import WorkspaceRequests from '../shared/WorkspaceRequests';
import RequestDecisionLog from '../shared/RequestDecisionLog';
import CustodyBoard from '../Custody/CustodyBoard';
import BorrowBoard from '../Borrowing/BorrowBoard';
import ServiceAssignBoard from '../Services/ServiceAssignBoard';
import { useHostTheme } from '../TrainingKits/KitParts';
import { TrainingKitApprovals } from '../TrainingKits/ManagerKits';
import { PlanApprovals } from '../ExecutionPlans/ManagerPlans';
import { ManagerRequestsTab, REQUEST_OPEN, PRODUCT_OPEN, OTHER_REQUEST_TYPES } from '../Requests/ManagerRequests';
import ProductExecutionBoard from '../Products/ProductExecution';
import './Approvals.css';

// Segmented switcher for the manager's Approvals tab. Instead of
// stacking every queue below the previous one (which made scrolling
// through unrelated sections tiresome), we show ONE queue at a time
// and let the manager switch between them via a tab bar. Each tab
// carries a live pending-count badge so the manager can see at a
// glance where their attention is needed.
// `solid` is the active-tab fill: a deeper shade of `color` so the
// white label stays readable (the bright tints fail contrast).

// An endpoint is a path whose JSON is the pending list, or { url, pick }
// where pick(data) returns the count. A badge counts what is not finally
// closed yet: waiting for a decision or an assignment, or in progress.
const notApproved = (d) => (Array.isArray(d) ? d.filter(x => !['approved', 'draft'].includes(x.status)).length : 0);
const FOLLOW_WAITING = { url: '/project-followups/admin/counts', pick: (d) => d?.waiting || 0 };
// Approved products' execution: deliveries to accept, finance requests, handovers to sign.
const PRODUCT_EXEC_WAITING = { url: '/product-executions/admin/counts', pick: (d) => d?.badge || 0 };
const TABS = [
  { id: 'overtime',  ar: 'الساعات الإضافية',  en: 'Overtime',           icon: '🕓', color: '#d97706', solid: '#b45309', endpoint: '/overtime/pending' },
  { id: 'visit',     ar: 'زيارات فاب لاب',    en: 'FabLab Visits',      icon: '🏢', color: '#0ea5e9', solid: '#0369a1', endpoint: '/fablab-visits/pending' },
  { id: 'volunteer', ar: 'الفرص التطوعية',    en: 'Volunteer',          icon: '🤝', color: '#16a34a', solid: '#15803d', endpoint: '/volunteer-opportunity-requests/pending' },
  // دعم تنفيذ المشاريع: new support requests + the accepted projects'
  // execution (to assign, plans to approve, deliveries to approve).
  { id: 'support',   ar: 'دعم تنفيذ المشاريع', en: 'Project Support',   icon: '💜', color: '#8b5cf6', solid: '#7c3aed', endpoint: ['/project-support/pending', FOLLOW_WAITING] },
  { id: 'workspaces', ar: 'مساحات العمل',     en: 'Workspaces',         icon: '🪑', color: '#0891b2', solid: '#0e7490', endpoint: { url: '/workspace-requests', pick: (d) => d?.counts?.pending || 0 } },
  // Store orders + 3D printing requests: the manager assigns each to an employee.
  { id: 'services',  ar: 'المتجر والطباعة',  en: 'Store & 3D Printing', icon: '🛒', color: '#0284c7', solid: '#0369a1', endpoint: { url: '/service-assignments/admin/counts', pick: (d) => d?.open ?? d?.waiting ?? 0 } },
  { id: 'custody',   ar: 'العهد',             en: 'Custody',            icon: '🔐', color: '#a16207', solid: '#854d0e', endpoint: { url: '/custody', pick: (d) => (Array.isArray(d?.records) ? d.records.filter(r => ['entry_pending', 'active', 'exit_pending'].includes(r.status)).length : 0) } },
  // الاستعارة: after the section's preliminary approval, the manager's final one.
  { id: 'borrowing', ar: 'الاستعارات',        en: 'Borrowing',          icon: '📦', color: '#0d9488', solid: '#115e59', endpoint: { url: '/borrowing/counts', pick: (d) => d?.open || 0 } },
  { id: 'kits',      ar: 'الحقائب التدريبية', en: 'Training Kits',      icon: '🎒', color: '#EE2329', solid: '#c81e24', endpoint: { url: '/training-kits/admin/kits', pick: notApproved } },
  { id: 'plans',     ar: 'الخطط التنفيذية',  en: 'Execution Plans',    icon: '🗓', color: '#0d9488', solid: '#0f766e', endpoint: { url: '/execution-plans/admin/plans', pick: notApproved } },
  // Every request type (workshops, finance — issued from a kit when its
  // workshop is sent — design, meetings) on one board, pending first; the
  // badge sums the ones not closed yet. Product requests have their own tab.
  { id: 'requests',  ar: 'الطلبات (الورش والمالية والتصميم)', en: 'Requests', icon: '📨', color: '#6366f1', solid: '#4338ca', endpoint: REQUEST_OPEN },
  // طلبات إنشاء المنتجات + the approved products' execution (تنفيذ المنتجات).
  { id: 'products',  ar: 'طلبات إنشاء المنتجات', en: 'Product Requests', icon: '🧩', color: '#c026d3', solid: '#a21caf', endpoint: [PRODUCT_OPEN, PRODUCT_EXEC_WAITING] },
  // Archive isn't a "queue" — it's the audit trail of every request
  // ever sent to the manager, so no pending-count endpoint. Rendered
  // as an ordinary tab that shows the historical list w/ reprint.
  // Beneficiary registrations + patent consultations with their decision
  // and rejection reason — read-only (the employees decide them).
  // Standalone handover forms — the badge: signed ones not opened yet.
  { id: 'handovers', ar: 'نماذج الاستلام المستقلة', en: 'Handover Forms', icon: '✍', color: '#0f766e', solid: '#115e59', endpoint: { url: '/handovers/admin/counts', pick: (d) => d?.unseen || 0 } },
  { id: 'decisions', ar: 'طلبات المستفيدين والاستشارات', en: 'Registrations & Consultations', icon: '📋', color: '#be123c', solid: '#9f1239', endpoint: null },
  { id: 'archive',   ar: 'الأرشيف',           en: 'Archive',            icon: '🗂', color: '#475569', solid: '#475569', endpoint: null },
  // What the manager deleted (requests, plans, kits) — restorable, no badge.
  { id: 'trash',     ar: 'المحذوف مؤخرًا',     en: 'Recently deleted',   icon: '🗑', color: '#64748b', solid: '#475569', endpoint: null }
];

const countOf = (ep) => {
  const url = typeof ep === 'string' ? ep : ep.url;
  const pick = typeof ep === 'string' ? (d) => (Array.isArray(d) ? d.length : 0) : ep.pick;
  return api.get(url).then(({ data }) => Number(pick(data)) || 0).catch(() => 0);
};
// Every queue's pending count: { tabId: n } — also used by the dashboard's
// sidebar badge on «الاعتمادات والطلبات».
export const loadHubCounts = async () => {
  const next = {};
  await Promise.all(TABS.filter(t => t.endpoint).map(async (t) => {
    const eps = Array.isArray(t.endpoint) ? t.endpoint : [t.endpoint];
    const ns = await Promise.all(eps.map(countOf));
    next[t.id] = ns.reduce((a, b) => a + b, 0);
  }));
  return next;
};

// دعم تنفيذ المشاريع: two queues in one tab.
const SUPPORT_KEY = 'approvalsHubSupport';
const SupportQueues = ({ theme, onCount }) => {
  const [view, setViewState] = useState(() => { try { return localStorage.getItem(SUPPORT_KEY) === 'exec' ? 'exec' : 'requests'; } catch { return 'requests'; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem(SUPPORT_KEY, v); } catch { /* ignore */ } };
  const [n, setN] = useState({ requests: 0, exec: 0 });
  useEffect(() => {
    let live = true;
    Promise.all([countOf('/project-support/pending'), countOf(FOLLOW_WAITING)]).then(([a, b]) => { if (live) setN({ requests: a, exec: b }); });
    return () => { live = false; };
  }, []);
  const upd = useCallback((k) => (v) => setN(s => (s[k] === v ? s : { ...s, [k]: v })), []);
  const onReq = useMemo(() => upd('requests'), [upd]);
  const onExec = useMemo(() => upd('exec'), [upd]);
  useEffect(() => { onCount?.(n.requests + n.exec); }, [n, onCount]);
  return (
    <div>
      <div className="ap-sub-switch" role="tablist" aria-label="دعم تنفيذ المشاريع">
        <button type="button" role="tab" aria-selected={view === 'requests'} className={view === 'requests' ? 'on' : ''} onClick={() => setView('requests')}>
          📝 طلبات الدعم الجديدة {n.requests > 0 && <b>{n.requests}</b>}
        </button>
        <button type="button" role="tab" aria-selected={view === 'exec'} className={view === 'exec' ? 'on' : ''} onClick={() => setView('exec')}>
          🛠 تنفيذ المشاريع المقبولة {n.exec > 0 && <b>{n.exec}</b>}
        </button>
      </div>
      {view === 'requests'
        ? <SupportReviewBoard api={api} mode="manager" theme={theme} onCount={onReq} />
        : <FollowUpBoard api={api} mode="manager" hub theme={theme} onCount={onExec} />}
    </div>
  );
};

// المنتجات: the requests + the approved products' execution.
const PRODUCTS_KEY = 'approvalsHubProducts';
const ProductQueues = ({ theme, onCount }) => {
  const [view, setViewState] = useState(() => { try { return localStorage.getItem(PRODUCTS_KEY) === 'exec' ? 'exec' : 'requests'; } catch { return 'requests'; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem(PRODUCTS_KEY, v); } catch { /* ignore */ } };
  const [n, setN] = useState({ requests: 0, exec: 0 });
  useEffect(() => {
    let live = true;
    Promise.all([countOf(PRODUCT_OPEN), countOf(PRODUCT_EXEC_WAITING)]).then(([a, b]) => { if (live) setN({ requests: a, exec: b }); });
    return () => { live = false; };
  }, []);
  const upd = useCallback((k) => (v) => setN(s => (s[k] === v ? s : { ...s, [k]: v })), []);
  const onReq = useMemo(() => upd('requests'), [upd]);
  const onExec = useMemo(() => upd('exec'), [upd]);
  useEffect(() => { onCount?.(n.requests + n.exec); }, [n, onCount]);
  return (
    <div>
      <div className="ap-sub-switch" role="tablist" aria-label="المنتجات">
        <button type="button" role="tab" aria-selected={view === 'requests'} className={view === 'requests' ? 'on' : ''} onClick={() => setView('requests')}>
          📝 طلبات إنشاء المنتجات {n.requests > 0 && <b>{n.requests}</b>}
        </button>
        <button type="button" role="tab" aria-selected={view === 'exec'} className={view === 'exec' ? 'on' : ''} onClick={() => setView('exec')}>
          🛠 تنفيذ المنتجات المعتمدة {n.exec > 0 && <b>{n.exec}</b>}
        </button>
      </div>
      {view === 'requests'
        ? <ManagerRequestsTab types={PRODUCT_TYPES} onCount={onReq} />
        : <ProductExecutionBoard api={api} mode="manager" theme={theme} onCount={onExec} />}
    </div>
  );
};

// `sub` ({ id, n }): open a queue from outside (the dashboard's old
// «الطلبات» tab and links to it) — n changes on every request.
const PRODUCT_TYPES = ['product'];
const HUB_KEY = 'approvalsHubTab';
const ApprovalsHub = ({ sub, onTotal }) => {
  const { i18n } = useTranslation();
  const isRTL = i18n.language === 'ar';

  const [active, setActiveState] = useState(() => {
    if (sub?.id && TABS.some(t => t.id === sub.id)) return sub.id;
    try { const s = localStorage.getItem(HUB_KEY); return TABS.some(t => t.id === s) ? s : 'overtime'; } catch { return 'overtime'; }
  });
  const setActive = useCallback((id) => { setActiveState(id); try { localStorage.setItem(HUB_KEY, id); } catch { /* ignore */ } }, []);
  useEffect(() => { if (sub?.id && TABS.some(t => t.id === sub.id)) setActive(sub.id); }, [sub?.id, sub?.n, setActive]);
  const [counts, setCounts] = useState({});
  const theme = useHostTheme();

  // Poll pending counts every 45s so the tab badges stay fresh
  // without hitting the API too aggressively.
  const loadCounts = useCallback(async () => { setCounts(await loadHubCounts()); }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => {
    const iv = setInterval(loadCounts, 45000);
    return () => clearInterval(iv);
  }, [loadCounts]);

  // Re-load counts when the active queue changes so switching feels
  // instant even if a background poll hasn't fired.
  useEffect(() => { loadCounts(); }, [active, loadCounts]);

  const totalPending = Object.values(counts).reduce((a, b) => a + b, 0);
  useEffect(() => { onTotal?.(totalPending); }, [totalPending, onTotal]);
  const setOne = useCallback((id) => (n) => setCounts(c => (c[id] === n ? c : { ...c, [id]: n })), []);
  const onSupport = useMemo(() => setOne('support'), [setOne]);
  const onRequests = useMemo(() => setOne('requests'), [setOne]);
  const onCustody = useMemo(() => setOne('custody'), [setOne]);
  const onServices = useMemo(() => setOne('services'), [setOne]);
  const onBorrowing = useMemo(() => setOne('borrowing'), [setOne]);
  const onProducts = useMemo(() => setOne('products'), [setOne]);
  const onHandovers = useMemo(() => setOne('handovers'), [setOne]);

  return (
    <div>
      {/* Segmented switcher */}
      <div className="ap-hub-bar">
        <div className="ap-hub-total">
          {totalPending > 0 ? (
            <>
              <span className="ap-hub-total-dot" />
              <b>{totalPending}</b>
              <span>{isRTL ? 'طلبات مفتوحة — بانتظار الاعتماد أو الإسناد أو قيد التنفيذ' : 'open — awaiting a decision or in progress'}</span>
            </>
          ) : (
            <>
              <span style={{ color: 'var(--fx-green-ink, #16a34a)' }}>✓</span>
              <span>{isRTL ? 'لا توجد طلبات مفتوحة' : 'Nothing open'}</span>
            </>
          )}
        </div>
        <div className="ap-hub-tabs">
          {TABS.map(t => {
            const isActive = active === t.id;
            const count = counts[t.id] || 0;
            return (
              <button
                key={t.id}
                className={`ap-hub-tab ${isActive ? 'is-active' : ''}`}
                style={{ '--tab-color': t.color, '--tab-solid': t.solid }}
                onClick={() => setActive(t.id)}
              >
                <span className="ap-hub-tab-icon">{t.icon}</span>
                <span className="ap-hub-tab-label">{isRTL ? t.ar : t.en}</span>
                {count > 0 && (
                  <span
                    className="ap-hub-tab-badge"
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* One queue at a time — no more stacked headings */}
      <div className="ap-hub-panel">
        {active === 'overtime'  && <OvertimeApprovals />}
        {active === 'visit'     && <FablabVisitApprovals />}
        {active === 'volunteer' && <VolunteerOpportunityApprovals />}
        {active === 'support'   && <SupportQueues theme={theme} onCount={onSupport} />}
        {active === 'workspaces' && <WorkspaceRequests isRTL={isRTL} />}
        {active === 'services'  && <ServiceAssignBoard api={api} mode="manager" theme={theme} onCount={onServices} />}
        {active === 'custody'   && <CustodyBoard api={api} base="/custody" theme={theme} onOpen={onCustody} />}
        {active === 'borrowing' && <BorrowBoard api={api} mode="manager" theme={theme} onCount={onBorrowing} />}
        {active === 'kits'      && <TrainingKitApprovals />}
        {active === 'plans'     && <PlanApprovals />}
        {active === 'requests'  && <ManagerRequestsTab types={OTHER_REQUEST_TYPES} onCount={onRequests} />}
        {active === 'products'  && <ProductQueues theme={theme} onCount={onProducts} />}
        {active === 'handovers' && <StandaloneHandovers api={api} mode="manager" theme={theme} onCount={onHandovers} />}
        {active === 'decisions' && <RequestDecisionLog api={api} base="/decision-log/admin" theme={theme} />}
        {active === 'archive'   && <ApprovalArchiveTab />}
        {active === 'trash'     && <RecentlyDeleted theme={theme} />}
      </div>
    </div>
  );
};

export default ApprovalsHub;
