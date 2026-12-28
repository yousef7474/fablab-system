import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { STATUS, ACCEPTANCE, PRIORITY, PROGRESS, newestFirst, whenText, errText, timeAgo } from './taskModel';
import './Tasks.css';

const Pill = ({ tone, children, title }) => <span className={`tq-pill ${tone}`} title={title}>{children}</span>;

// One card per task: a task shared by several employees is one group.
const groupRows = (rows) => {
  const by = new Map();
  rows.forEach(r => {
    const k = r.groupId || r.taskId;
    if (!by.has(k)) by.set(k, { key: k, groupId: r.groupId, head: r, rows: [] });
    by.get(k).rows.push(r);
  });
  return [...by.values()];
};

// Where a group sits on the board: any overdue → overdue, any reply still
// missing → awaiting, everyone done → done, everyone rejected → closed.
const groupBucket = (g) => {
  const live = g.rows.filter(r => r.acceptance !== 'rejected' && r.status !== 'cancelled');
  if (!live.length) return 'closed';
  // An employee reported it done: the assigner confirms first.
  if (live.some(r => r.awaitingConfirmation)) return 'confirm';
  if (live.some(r => r.acceptance === 'accepted' && r.status === 'overdue')) return 'overdue';
  if (live.some(r => r.acceptance === 'awaiting')) return 'awaiting';
  if (live.every(r => r.status === 'completed')) return 'done';
  if (live.every(r => ['completed', 'uncompleted'].includes(r.status))) return 'closed';
  return 'active';
};
const GROUPS = [
  { key: 'confirm', label: 'بانتظار تأكيد الإكمال', tone: 'amber' },
  { key: 'overdue', label: 'متأخرة', tone: 'red' },
  { key: 'awaiting', label: 'بانتظار رد الموظف', tone: 'violet' },
  { key: 'active', label: 'قيد التنفيذ', tone: 'blue' },
  { key: 'done', label: 'مكتملة', tone: 'green' },
  { key: 'closed', label: 'مرفوضة ومغلقة', tone: 'gray' }
];
const SOURCES = [
  { key: 'all', label: 'الكل' },
  { key: 'admin', label: 'أسندها المدير' },
  { key: 'pm', label: 'من إدارة المشاريع' },
  { key: 'employee', label: 'أضافها الموظفون' }
];
const sourceOf = (r) => (r.assignerType === 'admin' ? 'admin' : r.assignerType === 'pm' ? 'pm' : 'employee');
const sourceText = (r) => {
  if (r.assignerType === 'admin') return `المدير${r.creator?.fullName ? `: ${r.creator.fullName}` : ''}`;
  if (r.assignerType === 'pm') return `إدارة المشاريع${r.employeeCreator?.name ? `: ${r.employeeCreator.name}` : ''}`;
  return `أضافها ${r.employeeCreator?.name || r.assignee?.name || 'الموظف'}`;
};

const PersonRow = ({ r, canSet, onStatus, onRemove, onReturn, busy }) => {
  const acc = ACCEPTANCE[r.acceptance] || ACCEPTANCE.accepted;
  const st = STATUS[r.status] || STATUS.pending;
  // Only the assigner closes it: the employee's own progress.
  const pr = !r.employeeCanChangeStatus && r.acceptance === 'accepted' && r.employeeProgress ? PROGRESS[r.employeeProgress] : null;
  const confirmed = r.status === 'completed' && r.employeeProgress === 'completed';
  return (
    <div className={`tq-person ${r.awaitingConfirmation ? 'confirm' : ''}`}>
      <span className="name">{r.assignee?.name || '—'}</span>
      <span className="tq-badges">
        {r.acceptance !== 'accepted'
          ? <Pill tone={acc.tone}>{acc.icon} {acc.label}</Pill>
          : <Pill tone={st.tone}>{st.icon} {st.label}{confirmed ? ' — مؤكَّدة' : ''}{r.completedLate ? ' (بعد الموعد)' : ''}</Pill>}
        {pr && !confirmed && <Pill tone={pr.tone} title={r.employeeProgressAt ? `حدّثها الموظف ${timeAgo(r.employeeProgressAt)}` : ''}>الموظف: {pr.icon} {pr.label}</Pill>}
        {r.dayCount > 1 && r.acceptance === 'accepted' && <Pill tone="outline" title="الأيام المنجزة">{r.daysDone}/{r.dayCount} أيام</Pill>}
      </span>
      <span className="why">
        {r.acceptance === 'rejected' && r.responseReason && <><span className="r">سبب الرفض: </span>{r.responseReason}{r.responseNote ? ' · ' : ''}</>}
        {r.responseNote && <>ملاحظة الموظف: {r.responseNote}</>}
        {r.statusNote && <>{(r.responseNote || r.responseReason) ? ' · ' : ''}آخر تحديث: {r.statusNote}</>}
        {pr && !confirmed && r.employeeProgressNote && <>{(r.responseNote || r.responseReason || r.statusNote) ? ' · ' : ''}مع التحديث: {r.employeeProgressNote}</>}
        {r.awaitingConfirmation && <span className="ask">أبلغ الموظف بإكمالها{r.status === 'overdue' ? ' بعد موعدها' : ''}{r.employeeProgressAt ? ` ${timeAgo(r.employeeProgressAt)}` : ''} — {r.status === 'overdue' ? 'تبقى «متأخرة» حتى تتحقق وتؤكد الإكمال النهائي.' : 'تحقق ثم أكّد الإكمال النهائي.'}</span>}
        {!r.awaitingConfirmation && r.completionReturnNote && !confirmed && <span className="back">أعدتها: {r.completionReturnNote}</span>}
      </span>
      <span className="ctl">
        {canSet && r.awaitingConfirmation && (
          <>
            <button type="button" className="tq-btn ok sm" disabled={busy} onClick={() => onStatus(r, 'completed')}>✓ تأكيد الإكمال</button>
            <button type="button" className="tq-btn sm" disabled={busy} onClick={() => onReturn(r)}>↩ لم تكتمل بعد</button>
          </>
        )}
        {canSet && (
          <select value={r.status} disabled={busy} onChange={(e) => onStatus(r, e.target.value)} aria-label={`حالة مهمة ${r.assignee?.name || ''}`}>
            {['pending', 'in_progress', 'completed', 'overdue', 'uncompleted', 'cancelled', ...(r.status === 'pending_review' ? ['pending_review'] : [])].map(s => (
              <option key={s} value={s}>{STATUS[s].label}</option>
            ))}
          </select>
        )}
        {onRemove && <button type="button" className="tq-btn sm ghost" onClick={() => onRemove(r)} title="إزالة هذا الموظف من المهمة">✕</button>}
      </span>
    </div>
  );
};

/**
 * The assigner's view of tasks: the manager (all tasks she / the project
 * manager / employees created — GET /tasks/grouped) or the project manager
 * (tasks she assigned — GET /employee/assigned-tasks). Each task shows every
 * assignee's answer (accept / reject + reason + notes), status and day
 * progress, and lets the assigner change the status or close it.
 */
const AssignedTasksBoard = ({ api, theme, mode = 'manager', onCreate, onEdit, reloadKey }) => {
  const [rows, setRows] = useState(null);
  const [only, setOnly] = useState(null);
  const [source, setSource] = useState('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(30);
  const isMgr = mode === 'manager';

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(isMgr ? '/tasks/grouped' : '/employee/assigned-tasks');
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحميل المهام'));
      setRows([]);
    }
  }, [api, isMgr]);
  useEffect(() => { load(); }, [load, reloadKey]);

  const groups = useMemo(() => {
    const s = q.trim();
    const list = groupRows(rows || [])
      .filter(g => source === 'all' || sourceOf(g.head) === source)
      .filter(g => !s || `${g.head.title} ${g.rows.map(r => r.assignee?.name || '').join(' ')}`.includes(s))
      .map(g => ({ ...g, bucket: groupBucket(g) }));
    // Completions waiting for the assigner's confirmation first.
    list.sort((a, b) => ((b.bucket === 'confirm') - (a.bucket === 'confirm')) || newestFirst(a.head, b.head));
    return list;
  }, [rows, q, source]);
  const counts = useMemo(() => groups.reduce((m, g) => ({ ...m, [g.bucket]: (m[g.bucket] || 0) + 1 }), {}), [groups]);

  // «لم تكتمل بعد» — the completion the employee reported goes back with a note.
  const [returning, setReturning] = useState(null);
  const [returnNote, setReturnNote] = useState('');
  const sendBack = async () => {
    if (!returnNote.trim()) { toast.error('اكتب ما الذي لم يكتمل بعد'); return; }
    setBusy(true);
    try {
      await api.patch(isMgr ? `/tasks/${returning.taskId}/progress-return` : `/employee/assigned-tasks/${returning.taskId}/progress-return`, { note: returnNote.trim() });
      toast.success(`أُعيدت المهمة إلى ${returning.assignee?.name || 'الموظف'} مع ملاحظاتك`);
      setReturning(null);
      setReturnNote('');
      await load();
    } catch (err) {
      toast.error(errText(err, 'تعذّر الإرسال'));
    } finally {
      setBusy(false);
    }
  };
  const setStatus = async (r, status) => {
    setBusy(true);
    try {
      if (isMgr) await api.patch(`/tasks/${r.taskId}/status`, { status });
      else await api.patch(`/employee/assigned-tasks/${r.taskId}/status`, { status });
      toast.success(r.awaitingConfirmation && status === 'completed' ? `أكّدت إكمال ${r.assignee?.name || 'الموظف'} للمهمة نهائيًا` : `${r.assignee?.name || ''}: ${STATUS[status]?.label}`);
      await load();
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحديث الحالة'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (g, r) => {
    const whole = !r;
    const msg = whole
      ? (g.rows.length > 1 ? `حذف «${g.head.title}» لكل الموظفين (${g.rows.length})؟` : `حذف «${g.head.title}»؟`)
      : `إزالة ${r.assignee?.name || 'الموظف'} من «${g.head.title}»؟`;
    if (!window.confirm(msg)) return;
    const id = whole ? g.head.taskId : r.taskId;
    const qs = whole && g.groupId ? '?group=1' : '';
    try {
      await api.delete(isMgr ? `/tasks/${id}${qs}` : `/employee/my-tasks/${id}${qs}`);
      toast.success(whole ? 'حُذفت المهمة' : 'أُزيل الموظف من المهمة');
      await load();
    } catch (err) {
      toast.error(errText(err, 'تعذّر الحذف'));
    }
  };

  if (!rows) return <div className="tq"><div className="tq-empty">جارٍ تحميل المهام…</div></div>;
  const shown = only ? groups.filter(g => g.bucket === only) : groups.filter(g => g.bucket !== 'closed');

  return (
    <div className="tq" data-theme={theme}>
      <div className="tq-head">
        <div>
          <h2>{isMgr ? 'إدارة المهام' : 'المهام المسندة'}</h2>
          <p>{isMgr
            ? 'كل مهمة ومن أُسندت إليهم: ردّ كل موظف (قبول / رفض وسببه)، حالته، وإنجاز الأيام. تُسجَّل «متأخرة» تلقائيًا عند انتهاء الموعد.'
            : 'المهام التي أسندتها: ردّ كل موظف وسبب الرفض، الحالة، وإنجاز الأيام. يمكنك تغيير الحالة أو إغلاق المهمة.'}</p>
        </div>
        {onCreate && <button type="button" className="tq-btn primary" onClick={onCreate}>＋ {isMgr ? 'إضافة مهمة' : 'إسناد مهمة'}</button>}
      </div>

      <div className="tq-sum">
        <button type="button" className={!only ? 'on' : ''} onClick={() => setOnly(null)}>الكل <b>{groups.filter(g => g.bucket !== 'closed').length}</b></button>
        {GROUPS.map(x => (
          <button type="button" key={x.key} className={only === x.key ? 'on' : ''} onClick={() => setOnly(only === x.key ? null : x.key)}>
            <i className={`tq-dot-${x.tone}`} />{x.label} <b>{counts[x.key] || 0}</b>
          </button>
        ))}
      </div>
      <div className="tq-tools">
        {isMgr && (
          <div className="tq-seg" role="radiogroup" aria-label="مصدر المهمة">
            {SOURCES.map(s => <button type="button" key={s.key} role="radio" aria-checked={source === s.key} className={source === s.key ? 'on' : ''} onClick={() => setSource(s.key)}>{s.label}</button>)}
          </div>
        )}
        <input className="tq-in" style={{ marginInlineStart: 'auto', minWidth: 220 }} placeholder="بحث بعنوان المهمة أو اسم الموظف…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث" />
      </div>

      {!shown.length && <div className="tq-empty">لا توجد مهام هنا</div>}
      <div className="tq-list">
        {shown.slice(0, limit).map(g => {
          const h = g.head;
          const tone = GROUPS.find(x => x.key === g.bucket)?.tone || 'slate';
          const canSet = isMgr || h.assignerType === 'pm';
          return (
            <article key={g.key} className={`tq-card b-${g.bucket === 'awaiting' ? 'awaiting' : g.bucket}`}>
              <div className="tq-card-top">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h4>{h.title}</h4>
                  <div className="tq-meta">
                    <span>📅 <b>{whenText(h)}</b></span>
                    {h.dayCount > 1 && <span>{h.dayCount} أيام</span>}
                    {isMgr && <span>{sourceText(h)}</span>}
                    {h.section && <span>{h.section}</span>}
                    <span>{h.employeeCanChangeStatus ? 'الموظف يحدّث الحالة' : 'الحالة يغيّرها من أسندها فقط — والموظف يحدّث حالته'}</span>
                  </div>
                </div>
                <div className="tq-badges">
                  <Pill tone={tone}>{GROUPS.find(x => x.key === g.bucket)?.label}</Pill>
                  {h.priority && <Pill tone="outline">{PRIORITY[h.priority]?.label || h.priority}</Pill>}
                  {g.rows.length > 1 && <Pill tone="outline">{g.rows.length} موظفين</Pill>}
                </div>
              </div>
              {h.description && <p className="tq-desc">{h.description}</p>}
              <div className="tq-people">
                {g.rows.map(r => (
                  <PersonRow key={r.taskId} r={r} busy={busy} canSet={canSet} onStatus={setStatus} onReturn={(x) => { setReturning(x); setReturnNote(''); }}
                    onRemove={g.rows.length > 1 ? (x) => remove(g, x) : null} />
                ))}
              </div>
              <div className="tq-actions">
                <span className="tq-sp" />
                {isMgr && onEdit && h.assignerType === 'admin' && <button type="button" className="tq-link" onClick={() => onEdit(h, g.rows)}>تعديل</button>}
                {(isMgr || h.assignerType === 'pm') && <button type="button" className="tq-link" onClick={() => remove(g)}>حذف المهمة</button>}
              </div>
            </article>
          );
        })}
      </div>
      {shown.length > limit && (
        <button type="button" className="tq-btn" style={{ marginTop: 12 }} onClick={() => setLimit(l => l + 30)}>عرض المزيد ({shown.length - limit})</button>
      )}

      {returning && (
        <div className="tq tq-scrim" data-theme={theme} onClick={() => !busy && setReturning(null)}>
          <div className="tq-modal" role="dialog" aria-modal="true" aria-labelledby="tq-back-t" onClick={(e) => e.stopPropagation()}>
            <h3 id="tq-back-t">لم تكتمل بعد: {returning.title}</h3>
            <p>تعود المهمة إلى <b>{returning.assignee?.name || 'الموظف'}</b> «قيد التنفيذ» مع ملاحظاتك، ويصله بريد بها. عندما يكملها يبلغك من جديد.</p>
            <div className="tq-form">
              <div className="tq-f wide">
                <label htmlFor="tq-back-note">ما الذي لم يكتمل؟ <i>*</i></label>
                <textarea id="tq-back-note" rows={3} value={returnNote} onChange={(e) => setReturnNote(e.target.value)} placeholder="مثال: ينقص رفع الصور إلى المجلد المشترك" autoFocus />
              </div>
            </div>
            <div className="tq-modal-actions">
              <button type="button" className="tq-btn ghost" onClick={() => setReturning(null)} disabled={busy}>إلغاء</button>
              <button type="button" className="tq-btn primary" onClick={sendBack} disabled={busy || !returnNote.trim()}>{busy ? 'جارٍ الإرسال…' : '↩ إعادتها للموظف'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AssignedTasksBoard;
