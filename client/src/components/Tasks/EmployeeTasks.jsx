import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import {
  STATUS, ACCEPTANCE, PRIORITY, BUCKETS, PROGRESS, PROGRESS_ORDER, bucketOf, newestFirst, assignerText, whenText,
  weekday, fmtDay, todayIso, errText, confirmerText, timeAgo
} from './taskModel';
import TaskFormModal from './TaskFormModal';
import './Tasks.css';

const Pill = ({ tone, children, title }) => <span className={`tq-pill ${tone}`} title={title}>{children}</span>;

// Accept / reject an assigned task: a reason is required to reject, notes optional.
const RespondModal = ({ task, decision: initial, theme, onClose, onDone, api }) => {
  const [decision, setDecision] = useState(initial);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (decision === 'reject' && !reason.trim()) { toast.error('اكتب سبب الرفض'); return; }
    setBusy(true);
    try {
      const { data } = await api.post(`/employee/my-tasks/${task.taskId}/respond`, { decision, reason, note });
      toast.success(decision === 'accept' ? 'قبلت المهمة — أُبلغ من أسندها' : 'رفضت المهمة — أُبلغ من أسندها بالسبب');
      onDone(data);
      onClose();
    } catch (err) {
      toast.error(errText(err, 'تعذّر إرسال الرد'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="tq tq-scrim" data-theme={theme} onClick={() => !busy && onClose()}>
      <div className="tq-modal" role="dialog" aria-modal="true" aria-labelledby="tq-resp-t" onClick={(e) => e.stopPropagation()}>
        <h3 id="tq-resp-t">الرد على المهمة: {task.title}</h3>
        <p>{assignerText(task)} · {whenText(task)}</p>
        <div className="tq-form">
          <div className="tq-f wide">
            <div className={`tq-seg ${decision === 'accept' ? 'green' : 'red'}`} role="radiogroup" aria-label="الرد">
              <button type="button" role="radio" aria-checked={decision === 'accept'} className={decision === 'accept' ? 'on' : ''} onClick={() => setDecision('accept')}>✓ قبول المهمة</button>
              <button type="button" role="radio" aria-checked={decision === 'reject'} className={decision === 'reject' ? 'on' : ''} onClick={() => setDecision('reject')}>✕ رفض المهمة</button>
            </div>
          </div>
          {decision === 'reject' && (
            <div className="tq-f wide">
              <label htmlFor="tq-reason">سبب الرفض <i>*</i></label>
              <textarea id="tq-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: لدي ورشة في نفس الوقت" autoFocus />
            </div>
          )}
          <div className="tq-f wide">
            <label htmlFor="tq-rnote">ملاحظات (اختياري)</label>
            <textarea id="tq-rnote" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="أي ملاحظة على المهمة لمن أسندها" />
          </div>
        </div>
        <div className="tq-modal-actions">
          <button type="button" className="tq-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
          <button type="button" className={`tq-btn ${decision === 'accept' ? 'ok' : 'danger'}`} onClick={send} disabled={busy}>
            {busy ? 'جارٍ الإرسال…' : decision === 'accept' ? 'تأكيد القبول' : 'تأكيد الرفض'}
          </button>
        </div>
      </div>
    </div>
  );
};

const TaskCard = ({ t, api, onChanged, onRespond }) => {
  const [open, setOpen] = useState(t.acceptance === 'awaiting' || t.status === 'overdue');
  const [busy, setBusy] = useState(false);
  const b = bucketOf(t);
  const today = todayIso();
  const multi = t.dayCount > 1;
  const accepted = t.acceptance === 'accepted';
  const canChange = accepted && t.employeeCanChangeStatus && !['cancelled', 'uncompleted'].includes(t.status);
  // Only the assigner changes the status: the employee reports progress.
  const reports = accepted && !t.employeeCanChangeStatus && !['completed', 'cancelled', 'uncompleted'].includes(t.status);
  const [pnote, setPnote] = useState('');
  const setProgress = async (progress) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/employee/my-tasks/${t.taskId}/progress`, { progress, note: pnote.trim() });
      setPnote('');
      toast.success(progress === 'completed' ? `أُبلغ ${confirmerText(t)} بإكمالها — بانتظار التأكيد النهائي` : `حالتك: ${PROGRESS[progress].label} — تظهر لـ${confirmerText(t)}`);
      onChanged(data.task);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحديث الحالة'));
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (status) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/employee/my-tasks/${t.taskId}/status`, { status });
      if (data.lateReported) toast.info(`أُبلغ ${confirmerText(t)} بإنجازها — تبقى «متأخرة» لأنها بعد موعدها، حتى يؤكد الإكمال`, { autoClose: 7000 });
      else if (data.awardedRating) toast.success('أحسنت! اكتملت المهمة ومُنحت نقطة');
      else if (data.becameOverdue) toast.warn('انتهى موعد المهمة، فحالتها «متأخرة» حتى تكتمل');
      else toast.success(`الحالة: ${STATUS[data.task?.status]?.label || ''}`);
      onChanged(data.task);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحديث الحالة'));
    } finally {
      setBusy(false);
    }
  };
  const checkDay = async (date, done) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/employee/my-tasks/${t.taskId}/days`, { date, done });
      if (data.lateReported) toast.info(`أنجزت كل الأيام — أُبلغ ${confirmerText(t)}، وتبقى «متأخرة» حتى يؤكد الإكمال`, { autoClose: 7000 });
      else if (data.awardedRating) toast.success('أنجزت كل أيام المهمة — اكتملت ومُنحت نقطة');
      onChanged(data.task);
    } catch (err) {
      toast.error(errText(err, 'تعذّر حفظ اليوم'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    const group = t.coAssignees.length > 0;
    if (!window.confirm(group ? `حذف «${t.title}» لك ولكل من أضفتهم إليها؟` : `حذف «${t.title}»؟`)) return;
    try {
      await api.delete(`/employee/my-tasks/${t.taskId}${group ? '?group=1' : ''}`);
      toast.success('حُذفت المهمة');
      onChanged(null, t.taskId);
    } catch (err) {
      toast.error(errText(err, 'تعذّر الحذف'));
    }
  };

  const st = t.acceptance === 'rejected' ? ACCEPTANCE.rejected : t.acceptance === 'awaiting' ? ACCEPTANCE.awaiting
    : t.awaitingConfirmation ? (t.status === 'overdue' ? { label: 'متأخرة — بانتظار تأكيد الإكمال', tone: 'red', icon: '⏳' } : { label: 'بانتظار تأكيد الإكمال', tone: 'amber', icon: '⏳' })
      : STATUS[t.status] || STATUS.pending;
  return (
    <article className={`tq-card b-${b}`}>
      <div className="tq-card-top">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h4>{t.title}</h4>
          <div className="tq-meta">
            <span>{assignerText(t)}</span>
            <span>📅 <b>{whenText(t)}</b></span>
            {multi && <span>{t.dayCount} أيام</span>}
          </div>
        </div>
        <div className="tq-badges">
          <Pill tone={st.tone}>{st.icon} {st.label}</Pill>
          {t.completedLate && <Pill tone="amber" title="اكتملت بعد موعدها">بعد الموعد</Pill>}
          {reports && t.employeeProgress && !t.awaitingConfirmation && <Pill tone={PROGRESS[t.employeeProgress]?.tone || 'slate'} title="حالتك التي يراها من أسند المهمة">حالتي: {PROGRESS[t.employeeProgress]?.label}</Pill>}
          {t.priority && <Pill tone={`outline`}>{PRIORITY[t.priority]?.label || t.priority}</Pill>}
        </div>
      </div>

      {/* A late task the manager / PM assigned: finishing it does not close it. */}
      {t.employeeCanChangeStatus && accepted && t.awaitingConfirmation && (
        <div className="tq-note amber">✓ أبلغتَ بإنجازها {t.employeeProgressAt ? timeAgo(t.employeeProgressAt) : ''} بعد موعدها — تبقى «متأخرة» لأن {confirmerText(t)} أسندها، حتى يؤكد الإكمال النهائي.</div>
      )}
      {t.employeeCanChangeStatus && accepted && !t.awaitingConfirmation && t.completionReturnNote && !['completed', 'cancelled', 'uncompleted'].includes(t.status) && (
        <div className="tq-note amber"><b>↩ لم تكتمل بعد — أعادها {confirmerText(t)}{t.completionReturnedAt ? ` ${timeAgo(t.completionReturnedAt)}` : ''}: </b>{t.completionReturnNote}</div>
      )}

      {reports && (
        <div className="tq-progress">
          {t.awaitingConfirmation
            ? <div className="tq-note green">✓ أبلغت بإكمال المهمة {t.employeeProgressAt ? timeAgo(t.employeeProgressAt) : ''} — بانتظار تأكيد {confirmerText(t)} النهائي.</div>
            : t.completionReturnNote && <div className="tq-note amber"><b>↩ لم تكتمل بعد — أعادها {confirmerText(t)}{t.completionReturnedAt ? ` ${timeAgo(t.completionReturnedAt)}` : ''}: </b>{t.completionReturnNote}</div>}
          <div className="tq-lbl">حالتك في المهمة — يغيّر {confirmerText(t)} حالتها الرسمية، ويرى ما تختاره هنا:</div>
          <div className="tq-seg tq-pseg" role="radiogroup" aria-label="حالتك في المهمة">
            {PROGRESS_ORDER.map(k => (
              <button type="button" key={k} role="radio" aria-checked={t.employeeProgress === k} className={`p-${k} ${t.employeeProgress === k ? 'on' : ''}`} disabled={busy} onClick={() => setProgress(k)}>
                {PROGRESS[k].icon} {PROGRESS[k].label}
              </button>
            ))}
          </div>
          <input className="tq-in" value={pnote} onChange={(e) => setPnote(e.target.value)} maxLength={2000} placeholder="ملاحظة مع التحديث (اختياري) — مثال: أنهيت التقرير وأرسلته بالبريد" aria-label="ملاحظة مع التحديث" />
        </div>
      )}

      {t.coAssignees.length > 0 && (
        <div className="tq-co">
          <span>معك في المهمة:</span>
          {t.coAssignees.map(c => (
            <Pill key={c.taskId} tone={c.acceptance === 'rejected' ? 'gray' : c.acceptance === 'awaiting' ? 'violet' : STATUS[c.status]?.tone || 'slate'} title={c.acceptance === 'accepted' ? STATUS[c.status]?.label : ACCEPTANCE[c.acceptance]?.label}>
              {c.name} · {c.acceptance === 'accepted' ? STATUS[c.status]?.label : ACCEPTANCE[c.acceptance]?.label}
            </Pill>
          ))}
        </div>
      )}

      {multi && accepted && (
        <div className="tq-prog">
          <span>أُنجز {t.daysDone} من {t.dayCount} أيام</span>
          <span className="bar"><i style={{ width: `${Math.round((t.daysDone / t.dayCount) * 100)}%` }} /></span>
        </div>
      )}

      {open && (
        <>
          {t.description && <p className="tq-desc">{t.description}</p>}
          {t.notes && <div className="tq-note"><b>ملاحظات: </b>{t.notes}</div>}
          {t.acceptance === 'rejected' && t.responseReason && <div className="tq-note red"><b>سبب رفضك: </b>{t.responseReason}</div>}
          {t.responseNote && <div className="tq-note"><b>ملاحظاتك عند الرد: </b>{t.responseNote}</div>}
          {accepted && !t.employeeCanChangeStatus && <div className="tq-note">يغيّر {confirmerText(t)} حالة هذه المهمة. حدّث حالتك أعلاه{multi ? ' وسجّل إنجاز الأيام' : ''} ليطّلع عليها، وعند إكمالها اختر «مكتملة» ليؤكدها.</div>}
          {t.employeeProgressNote && !t.employeeCanChangeStatus && <div className="tq-note"><b>ملاحظتك مع آخر تحديث: </b>{t.employeeProgressNote}</div>}
          {multi && accepted && (
            <>
              <div className="tq-lbl" style={{ marginTop: 12 }}>أيام المهمة — علّم كل يوم أنجزته:</div>
              <div className="tq-days">
                {t.days.map(d => {
                  const future = d.date > today;
                  return (
                    <label key={d.date} className={`tq-day ${d.done ? 'done' : ''} ${d.date === today ? 'today' : ''} ${future ? 'future' : ''}`} title={future ? 'يوم لم يأتِ بعد' : ''}>
                      <input type="checkbox" checked={d.done} disabled={busy || future} onChange={(e) => checkDay(d.date, e.target.checked)} />
                      <span>{weekday(d.date)}<small>{fmtDay(d.date)}{d.date === today ? ' · اليوم' : ''}</small></span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}

      <div className="tq-actions">
        {t.acceptance === 'awaiting' && (
          <>
            <button type="button" className="tq-btn ok sm" onClick={() => onRespond(t, 'accept')}>✓ قبول</button>
            <button type="button" className="tq-btn danger sm" onClick={() => onRespond(t, 'reject')}>✕ رفض</button>
          </>
        )}
        {canChange && t.status !== 'in_progress' && t.status !== 'completed' && t.status !== 'overdue' && (
          <button type="button" className="tq-btn blue sm" disabled={busy} onClick={() => setStatus('in_progress')}>▶ قيد التنفيذ</button>
        )}
        {canChange && t.status !== 'completed' && !t.awaitingConfirmation && (
          <button type="button" className="tq-btn ok sm" disabled={busy} onClick={() => setStatus('completed')}>✓ مكتملة</button>
        )}
        {canChange && t.status === 'completed' && (
          <button type="button" className="tq-btn sm" disabled={busy} onClick={() => setStatus('in_progress')}>↺ إعادة فتح</button>
        )}
        {t.selfCreated && accepted && !['pending_review', 'completed'].includes(t.status) && (
          <button type="button" className="tq-btn sm" disabled={busy} onClick={() => setStatus('pending_review')} title="أرسلها للمدير ليراجعها ويقيّمها">↑ للمراجعة</button>
        )}
        <span className="tq-sp" />
        {(t.description || t.notes || multi || t.responseNote || t.responseReason) && (
          <button type="button" className="tq-link" onClick={() => setOpen(v => !v)}>{open ? 'إخفاء التفاصيل' : multi ? 'التفاصيل وأيام المهمة' : 'التفاصيل'}</button>
        )}
        {t.createdByEmployeeId && t.selfCreated && <button type="button" className="tq-link" onClick={remove}>حذف</button>}
      </div>
    </article>
  );
};

/**
 * لوحة الموظف › المهام: tasks waiting for an answer first, then overdue,
 * in progress and completed — each group newest first. Multi-day tasks
 * stay one task with a checkbox per day.
 */
const EmployeeTasks = ({ api, theme, onChanged }) => {
  const [tasks, setTasks] = useState(null);
  const [only, setOnly] = useState(null); // a bucket key, or null for all
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [responding, setResponding] = useState(null); // { task, decision }
  const [showAll, setShowAll] = useState({});

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/employee/my-tasks');
      setTasks(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحميل المهام'));
      setTasks([]);
    }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const changed = (task, removedId) => {
    setTasks(list => (removedId ? list.filter(x => x.taskId !== removedId) : list.map(x => (x.taskId === task.taskId ? task : x))));
    onChanged?.();
  };

  const groups = useMemo(() => {
    const s = q.trim();
    const by = {};
    (tasks || []).filter(t => !s || `${t.title} ${t.description || ''}`.includes(s)).forEach(t => { (by[bucketOf(t)] = by[bucketOf(t)] || []).push(t); });
    Object.values(by).forEach(l => l.sort(newestFirst));
    return by;
  }, [tasks, q]);

  if (!tasks) return <div className="tq"><div className="tq-empty">جارٍ تحميل المهام…</div></div>;
  const visible = BUCKETS.filter(x => (only ? x.key === only : x.key !== 'closed' || (groups.closed || []).length));
  const LIMIT = 8;

  return (
    <div className="tq" data-theme={theme}>
      <div className="tq-head">
        <div>
          <h2>المهام</h2>
          <p>المهام المسندة إليك والتي أضفتها لنفسك. اقبل المهام الجديدة أو ارفضها، وحدّث حالتها — يصل كل تحديث للمدير أو لمسؤول إدارة المشاريع.</p>
        </div>
        <button type="button" className="tq-btn primary" onClick={() => setCreating(true)}>＋ مهمة جديدة</button>
      </div>

      <div className="tq-sum" role="tablist" aria-label="تصنيف المهام">
        <button type="button" className={!only ? 'on' : ''} onClick={() => setOnly(null)}>الكل <b>{tasks.filter(t => bucketOf(t) !== 'closed').length}</b></button>
        {BUCKETS.map(x => (
          <button type="button" key={x.key} className={only === x.key ? 'on' : ''} onClick={() => setOnly(only === x.key ? null : x.key)}>
            <i className={`tq-dot-${x.tone}`} />{x.label} <b>{(groups[x.key] || []).length}</b>
          </button>
        ))}
        <input className="tq-in" style={{ marginInlineStart: 'auto', minWidth: 200 }} placeholder="بحث في المهام…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في المهام" />
      </div>

      {visible.map(x => {
        const list = groups[x.key] || [];
        if (!list.length && !only && x.key !== 'active') return null;
        const cut = showAll[x.key] ? list : list.slice(0, LIMIT);
        return (
          <section key={x.key} className="tq-group" aria-labelledby={`tq-g-${x.key}`}>
            <div className="tq-group-head">
              <h3 id={`tq-g-${x.key}`}><i className={`tq-dot-${x.tone}`} style={{ width: 10, height: 10, borderRadius: '50%', display: 'inline-block' }} />{x.label} <span className="tq-pill outline">{list.length}</span></h3>
              {x.hint && <small>{x.hint}</small>}
            </div>
            {list.length ? (
              <div className="tq-list">
                {cut.map(t => <TaskCard key={t.taskId} t={t} api={api} onChanged={changed} onRespond={(task, decision) => setResponding({ task, decision })} />)}
              </div>
            ) : <div className="tq-empty">لا توجد مهام هنا</div>}
            {list.length > LIMIT && (
              <button type="button" className="tq-link" style={{ marginTop: 10 }} onClick={() => setShowAll(s => ({ ...s, [x.key]: !s[x.key] }))}>
                {showAll[x.key] ? 'عرض أقل' : `عرض الكل (${list.length})`}
              </button>
            )}
          </section>
        );
      })}

      {creating && <TaskFormModal api={api} theme={theme} onClose={() => setCreating(false)} onCreated={() => { load(); onChanged?.(); }} />}
      {responding && (
        <RespondModal api={api} theme={theme} task={responding.task} decision={responding.decision}
          onClose={() => setResponding(null)} onDone={(task) => changed(task)} />
      )}
    </div>
  );
};

export default EmployeeTasks;
