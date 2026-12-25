import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import { useHostTheme } from '../TrainingKits/KitParts';
import { STATUS as TASK_STATUS, ACCEPTANCE } from '../Tasks/taskModel';
import { STATUS as MEDIA_STATUS } from '../Requests/media/mediaModel';
import '../TrainingKits/TrainingKits.css';
import './ManagerHub.css';

// Review-flow statuses shared by kits, plans and workshop / finance /
// product requests.
const DOC_STATUS = {
  draft: { label: 'مسودة', tone: 'muted' },
  pm_review: { label: 'لدى مسؤول إدارة المشاريع', tone: 'amber' },
  manager_review: { label: 'بانتظار اعتمادك', tone: 'cyan' },
  returned: { label: 'معادة للتعديل', tone: 'red' },
  approved: { label: 'معتمدة', tone: 'mint' }
};
const TQ_TONE = { slate: 'muted', blue: 'cyan', green: 'mint', amber: 'amber', red: 'red', gray: 'muted', violet: 'violet' };
const NOTE_TONE = { good: 'mint', bad: 'red', warn: 'amber', info: 'cyan' };
const NOTE_ICON = { good: '✓', bad: '✕', warn: '!', info: 'i' };
const REQ = {
  workshop: { label: 'طلب ورشة', icon: '🛠' },
  finance: { label: 'طلب صرف', icon: '💳' },
  product: { label: 'طلب منتج', icon: '📦' },
  meeting: { label: 'لقاء تقني', icon: '🎤' },
  media: { label: 'طلب تصميم', icon: '🎨' }
};

const ago = (at) => {
  if (!at) return '';
  const d = new Date(at);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'الآن';
  if (s < 3600) return `قبل ${Math.round(s / 60)} د`;
  if (s < 86400) return `قبل ${Math.round(s / 3600)} س`;
  if (s < 172800) return 'أمس';
  if (s < 7 * 86400) return `قبل ${Math.floor(s / 86400)} أيام`;
  return d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short' });
};
// A just-sent training kit reaches the PM and the manager together.
const KIT_SENT = {
  none: { label: 'بانتظار مراجعتك أو إدارة المشاريع', tone: 'amber' },
  manager: { label: 'قيد مراجعتك', tone: 'cyan' },
  pm: { label: 'قيد مراجعة إدارة المشاريع', tone: 'amber' }
};
const docStatus = (r) => (r.type === 'media' ? (MEDIA_STATUS[r.status] || DOC_STATUS.draft)
  : r.kitLock !== undefined && r.status === 'pm_review' ? KIT_SENT[r.kitLock || 'none']
  : (DOC_STATUS[r.status] || DOC_STATUS.draft));
const sar = (n) => (n == null ? '' : `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`);

const Pill = ({ tone, children }) => <span className={`tk-pill ${tone || 'muted'}`}>{children}</span>;

const Panel = ({ icon, title, count, onMore, moreText = 'عرض الكل', children, className = '' }) => (
  <section className={`mh-panel ${className}`}>
    <header>
      <h4><span aria-hidden="true">{icon}</span>{title}{count != null && <b className="mh-count">{count}</b>}</h4>
      {onMore && <button type="button" className="mh-more" onClick={onMore}>{moreText} ←</button>}
    </header>
    <div className="mh-panel-body">{children}</div>
  </section>
);

const Empty = ({ children }) => <div className="mh-empty">{children}</div>;

const DocRow = ({ r, onClick }) => {
  const st = docStatus(r);
  return (
    <button type="button" className="mh-row" onClick={onClick}>
      <span className="mh-row-main">
        <b>{r.title}</b>
        <small>
          {r.number && <span className="mono">{r.number}</span>}
          {r.author && <span>{r.author}</span>}
          {r.type && REQ[r.type] && <span>{REQ[r.type].icon} {REQ[r.type].label}</span>}
          {r.totalAmount ? <span className="mono">{sar(r.totalAmount)}</span> : null}
        </small>
      </span>
      <span className="mh-row-side">
        <Pill tone={st.tone}>{st.label}</Pill>
        <time dateTime={r.at}>{ago(r.at)}</time>
      </span>
    </button>
  );
};

/**
 * «المراجعة» — the manager's overview: what waits for a decision, the
 * latest notifications, kits, plans and requests, and task updates.
 * `onNavigate(tab)` opens the matching dashboard tab.
 */
const ManagerReview = ({ onNavigate }) => {
  const theme = useHostTheme();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (quiet) => {
    if (!quiet) setBusy(true);
    try {
      const { data: d } = await api.get('/manager-review');
      setData(d);
    } catch (err) {
      if (!quiet) toast.error(err?.response?.data?.messageAr || 'تعذّر تحميل المراجعة');
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => load(true), 60000);
    return () => clearInterval(t);
  }, [load]);

  const go = (tab) => () => onNavigate && onNavigate(tab);

  if (!data) {
    return (
      <div className="tk mh" data-theme={theme} dir="rtl">
        <div className="mh-skel">{[0, 1, 2, 3].map(i => <i key={i} />)}</div>
      </div>
    );
  }
  const w = data.waiting || {};
  const t = data.tasks || {};
  const waitItems = [
    { key: 'kits', label: 'حقائب تدريبية', icon: '🎒', n: w.kits, tab: 'training-kits' },
    { key: 'plans', label: 'خطط تنفيذية', icon: '🗓', n: w.plans, tab: 'execution-plans' },
    { key: 'workshop', label: 'طلبات ورش', icon: '🛠', n: w.workshop, tab: 'requests' },
    { key: 'finance', label: 'طلبات صرف', icon: '💳', n: w.finance, tab: 'requests' },
    { key: 'product', label: 'طلبات منتجات', icon: '📦', n: w.product, tab: 'requests' },
    { key: 'meeting', label: 'لقاءات تقنية', icon: '🎤', n: w.meeting, tab: 'requests' },
    { key: 'media', label: 'طلبات تصميم', icon: '🎨', n: w.media, tab: 'requests' },
    { key: 'custody', label: 'عهد بانتظار الاعتماد', icon: '📋', n: w.custody, tab: 'approvals:custody' },
    { key: 'workspaces', label: 'حجوزات مساحات عمل', icon: '🏢', n: w.workspaces, tab: 'approvals:workspaces' }
  ];
  const pending = waitItems.filter(x => x.n > 0);
  const today = new Date().toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="tk mh" data-theme={theme} dir="rtl">
      <div className="mh-hero">
        <div>
          <small>{today}</small>
          <h2>المراجعة الشاملة</h2>
          <p>كل ما وصل أو تغيّر مؤخرًا في المنصة: ما ينتظر قرارك، الإشعارات، آخر الحقائب والخطط والطلبات، وتحديثات المهام.</p>
        </div>
        <button type="button" className="tk-btn" onClick={() => load()} disabled={busy}>{busy ? 'جارٍ التحديث…' : '⟳ تحديث'}</button>
      </div>

      <div className="mh-kpis">
        <button type="button" className={`mh-kpi ${w.total ? 'hot' : ''}`} onClick={pending[0] ? go(pending[0].tab) : undefined}>
          <span>بانتظار قرارك</span><b>{w.total || 0}</b><small>{w.total ? `في ${pending.length} ${pending.length === 1 ? 'قسم' : 'أقسام'}` : 'لا شيء معلّق'}</small>
        </button>
        <button type="button" className={`mh-kpi ${t.overdue ? 'bad' : ''}`} onClick={go('tasks')}>
          <span>مهام متأخرة</span><b>{t.overdue || 0}</b><small>{t.active || 0} قيد التنفيذ</small>
        </button>
        <button type="button" className={`mh-kpi ${t.awaiting ? 'warn' : ''}`} onClick={go('tasks')}>
          <span>بانتظار رد الموظف</span><b>{t.awaiting || 0}</b><small>{t.rejected || 0} مرفوضة</small>
        </button>
        <button type="button" className="mh-kpi good" onClick={go('tasks')}>
          <span>مهام أُنجزت هذا الأسبوع</span><b>{t.doneWeek || 0}</b><small>آخر 7 أيام</small>
        </button>
        <button type="button" className={`mh-kpi ${data.unread ? 'info' : ''}`} onClick={go('notifications')}>
          <span>إشعارات غير مقروءة</span><b>{data.unread || 0}</b><small>من {data.notifications.length} الأحدث</small>
        </button>
        <div className="mh-kpi plain">
          <span>المرفوع هذا الأسبوع</span><b>{(data.week?.kits || 0) + (data.week?.plans || 0)}</b><small>{data.week?.kits || 0} حقيبة · {data.week?.plans || 0} خطة</small>
        </div>
      </div>

      {pending.length > 0 ? (
        <div className="mh-wait" role="list" aria-label="بانتظار قرارك">
          {pending.map(x => (
            <button type="button" role="listitem" key={x.key} onClick={go(x.tab)}>
              <span aria-hidden="true">{x.icon}</span>{x.label}<b>{x.n}</b>
            </button>
          ))}
        </div>
      ) : (
        <div className="tk-note mint mh-allclear"><span className="tk-note-ico">✓</span><div><b>لا شيء ينتظر اعتمادك الآن</b>كل الحقائب والخطط والطلبات والعهد والحجوزات تمت مراجعتها.</div></div>
      )}

      <div className="mh-grid">
        <Panel icon="🔔" title="آخر الإشعارات" count={data.unread || null} onMore={go('notifications')} className="tall">
          {data.notifications.length ? data.notifications.map(n => (
            <div key={n.id} className={`mh-note ${n.read ? '' : 'unread'}`}>
              <span className={`mh-note-ico ${NOTE_TONE[n.tone] || 'cyan'}`} aria-hidden="true">{NOTE_ICON[n.tone] || 'i'}</span>
              <span className="mh-row-main">
                <b>{n.title}</b>
                {n.body && <small className="clamp">{n.body}</small>}
                <small>{n.actor && <span>{n.actor}</span>}<time dateTime={n.at}>{ago(n.at)}</time></small>
              </span>
            </div>
          )) : <Empty>لا توجد إشعارات</Empty>}
        </Panel>

        <Panel icon="🎒" title="آخر الحقائب التدريبية" onMore={go('training-kits')}>
          {data.kits.length ? data.kits.map(r => <DocRow key={r.id} r={r} onClick={go('training-kits')} />) : <Empty>لم تُرفع حقائب بعد</Empty>}
        </Panel>

        <Panel icon="🗓" title="آخر الخطط التنفيذية" onMore={go('execution-plans')}>
          {data.plans.length ? data.plans.map(r => <DocRow key={r.id} r={r} onClick={go('execution-plans')} />) : <Empty>لم تُرفع خطط بعد</Empty>}
        </Panel>

        <Panel icon="📨" title="آخر الطلبات" onMore={go('requests')}>
          {data.requests.length ? data.requests.map(r => <DocRow key={`${r.type}-${r.id}`} r={r} onClick={go('requests')} />) : <Empty>لا توجد طلبات</Empty>}
        </Panel>

        <Panel icon="✅" title="آخر تحديثات المهام" onMore={go('tasks')}>
          {data.taskUpdates.length ? data.taskUpdates.map(x => {
            const acc = x.acceptance !== 'accepted' ? ACCEPTANCE[x.acceptance] : null;
            const st = acc || TASK_STATUS[x.status] || TASK_STATUS.pending;
            return (
              <button type="button" key={x.id} className="mh-row" onClick={go('tasks')}>
                <span className="mh-row-main">
                  <b>{x.title}</b>
                  <small>
                    {x.who && <span>👤 {x.who}</span>}
                    {x.dueDate && <span className="mono">{x.dueDate}{x.dueDateEnd && x.dueDateEnd !== x.dueDate ? ` → ${x.dueDateEnd}` : ''}</span>}
                    {x.note && <span className="clamp">«{x.note}»</span>}
                  </small>
                </span>
                <span className="mh-row-side">
                  <Pill tone={TQ_TONE[st.tone] || 'muted'}>{st.icon} {st.label}</Pill>
                  <time dateTime={x.at}>{ago(x.at)}</time>
                </span>
              </button>
            );
          }) : <Empty>لا تحديثات خلال آخر 30 يومًا</Empty>}
        </Panel>
      </div>

      <p className="mh-foot">
        يتحدّث تلقائيًا كل دقيقة · آخر تحديث {new Date(data.generatedAt).toLocaleTimeString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}
        {data.lastMessage && <> · آخر رسالة للموظفين: «{data.lastMessage.subject}» {ago(data.lastMessage.createdAt)}</>}
      </p>
    </div>
  );
};

export default ManagerReview;
