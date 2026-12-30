import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { timeAgo, errText } from './taskModel';
import './Tasks.css';

const ICON = {
  task_assigned: '📌', task_self: '📝', task_accepted: '✅', task_rejected: '⛔',
  psr_new: '💜', task_status: '🔄', task_progress: '📍', task_day: '☑️', task_overdue: '⏰',
  plan_submitted: '🗓', plan_pm_approved: '🗓', plan_approved: '✅', plan_returned: '↩️', plan_disruption: '⚠️', report_submitted: '📊',
  product_submitted: '🧩', product_pm_approved: '🧩', product_approved: '✅', product_returned: '↩️', product_exec_step: '🪜', product_exec_done: '🏁', product_exec_handover: '✍', workshop_eval_done: '📏', workshop_eval_approved: '✅',
  media_submitted: '📣', media_pm_approved: '📣', media_design_ready: '🎨', media_approved: '✅', media_returned: '↩️',
  custody_entry: '🧾', custody_exit: '↪️', kit_transfer: '🎒', finance_submitted: '💰', feedback_complaint: '⚠️'
};
const FILTERS = [
  { key: '', label: 'الكل' },
  { key: 'unread', label: 'غير المقروءة' },
  { key: 'task_rejected', label: 'الرفض' },
  { key: 'task_overdue', label: 'المتأخرة' },
  { key: 'task_status,task_progress', label: 'تحديثات الحالة' },
  { key: 'task_self', label: 'مهام أضافها الموظفون' },
  { key: 'plan_submitted,plan_pm_approved,plan_approved,plan_returned,plan_disruption,report_submitted', label: 'الخطط والتقارير' },
  { key: 'product_submitted,product_pm_approved,product_approved,product_returned,product_exec_step,product_exec_done,product_exec_handover', label: 'المنتجات' },
  { key: 'media_submitted,media_pm_approved,media_design_ready,media_approved,media_returned', label: 'التصميم' },
  { key: 'workshop_eval_done,workshop_eval_approved', label: 'تقييم الورش' },
  { key: 'finance_submitted', label: 'طلبات الصرف' },
  { key: 'custody_entry,custody_exit', label: 'العهد' },
  { key: 'feedback_complaint', label: 'الشكاوى' }
];
const dayLabel = (v) => {
  const d = new Date(v); const t = new Date();
  const k = (x) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
  if (k(d) === k(t)) return 'اليوم';
  const y = new Date(t); y.setDate(t.getDate() - 1);
  if (k(d) === k(y)) return 'أمس';
  return d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
};

/** Polls the unread count for a nav badge: manager → /notifications/manager, PM → /notifications/pm. */
export const useUnreadNotifications = (api, audience, enabled = true, every = 30000) => {
  const [unread, setUnread] = useState(0);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const { data } = await api.get(`/notifications/${audience}/count`);
      setUnread(data.unread || 0);
    } catch { /* offline or not allowed — keep the last count */ }
  }, [api, audience, enabled]);
  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    const id = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, every);
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(id); window.removeEventListener('focus', onFocus); };
  }, [refresh, enabled, every]);
  return [unread, refresh, setUnread];
};

/**
 * «الإشعارات» for the manager and the project manager: every answer
 * (accept / reject + reason), status change, finished day, overdue task
 * and task an employee added for themselves — newest first, refreshed
 * live every 20 seconds.
 */
const NotificationsPanel = ({ api, audience = 'manager', theme, onUnreadChange }) => {
  const [items, setItems] = useState(null);
  const [unread, setUnread] = useState(0);
  const [filter, setFilter] = useState('');
  const [more, setMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const base = `/notifications/${audience}`;
  const filterRef = useRef(filter);
  filterRef.current = filter;

  const query = (f, before) => {
    const p = new URLSearchParams({ limit: '40' });
    if (f === 'unread') p.set('unread', '1'); else if (f) p.set('type', f);
    if (before) p.set('before', before);
    return `${base}?${p.toString()}`;
  };

  const load = useCallback(async (silent) => {
    try {
      const { data } = await api.get(query(filterRef.current));
      setItems(prev => {
        // keep older pages already loaded when a live refresh lands
        if (silent && prev && prev.length > 40) {
          const ids = new Set(data.items.map(i => i.notificationId));
          return [...data.items, ...prev.filter(i => !ids.has(i.notificationId) && i.createdAt < (data.items[data.items.length - 1]?.createdAt || ''))];
        }
        return data.items;
      });
      if (!silent) setMore(data.items.length >= 40);
      setUnread(data.unread || 0);
      onUnreadChange?.(data.unread || 0);
    } catch (err) {
      if (!silent) { toast.error(errText(err, 'تعذّر تحميل الإشعارات')); setItems([]); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, base, onUnreadChange]);

  useEffect(() => { setItems(null); load(false); }, [filter, load]);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 20000);
    return () => clearInterval(id);
  }, [load]);

  const loadMore = async () => {
    if (!items?.length) return;
    setLoadingMore(true);
    try {
      const { data } = await api.get(query(filter, items[items.length - 1].createdAt));
      setItems(list => [...list, ...data.items]);
      setMore(data.items.length >= 40);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحميل المزيد'));
    } finally {
      setLoadingMore(false);
    }
  };
  const markRead = async (ids) => {
    try {
      const { data } = await api.post(`${base}/read`, ids ? { ids } : { all: true });
      const now = new Date().toISOString();
      setItems(list => (list || []).map(i => (!ids || ids.includes(i.notificationId) ? { ...i, readAt: i.readAt || now } : i)));
      const left = ids ? Math.max(0, unread - (data.updated || 0)) : 0;
      setUnread(left);
      onUnreadChange?.(left);
    } catch (err) {
      toast.error(errText(err, 'تعذّر التحديث'));
    }
  };

  let lastDay = null;
  return (
    <div className="tq" data-theme={theme}>
      <div className="tq-head">
        <div>
          <h2>الإشعارات {unread > 0 && <span className="tq-badge" style={{ verticalAlign: 'middle', marginInlineStart: 6 }}>{unread}</span>}</h2>
          <p>ردود الموظفين على المهام (القبول، والرفض وسببه)، وتحديثات الحالة، والمهام المتأخرة، والمهام التي يضيفها الموظفون لأنفسهم. تتحدّث تلقائيًا.</p>
        </div>
        <button type="button" className="tq-btn" onClick={() => markRead(null)} disabled={!unread}>✓ تعليم الكل كمقروء</button>
      </div>
      <div className="tq-tools">
        <div className="tq-seg" role="radiogroup" aria-label="تصفية الإشعارات">
          {FILTERS.map(f => <button type="button" key={f.key || 'all'} role="radio" aria-checked={filter === f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>{f.label}</button>)}
        </div>
      </div>

      {!items ? <div className="tq-empty">جارٍ التحميل…</div> : !items.length ? <div className="tq-empty">لا توجد إشعارات</div> : (
        <div className="tq-feed" aria-live="polite">
          {items.map(n => {
            const d = dayLabel(n.createdAt);
            const sep = d !== lastDay ? <div className="tq-daysep">{d}</div> : null;
            lastDay = d;
            return (
              <React.Fragment key={n.notificationId}>
                {sep}
                <div className={`tq-n ${n.readAt ? '' : 'unread'}`} onClick={() => !n.readAt && markRead([n.notificationId])}>
                  <span className={`ic ${n.tone || 'info'}`} aria-hidden="true">{ICON[n.type] || '🔔'}</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="t">{n.title}</div>
                    {n.body && <div className="b">{n.body}</div>}
                  </div>
                  <span className="w">
                    {!n.readAt && <span className="u" title="غير مقروء" />}
                    {timeAgo(n.createdAt)}
                  </span>
                </div>
              </React.Fragment>
            );
          })}
          {more && <button type="button" className="tq-btn" onClick={loadMore} disabled={loadingMore} style={{ justifySelf: 'center', marginTop: 8 }}>{loadingMore ? 'جارٍ التحميل…' : 'إشعارات أقدم'}</button>}
        </div>
      )}
    </div>
  );
};

export default NotificationsPanel;
