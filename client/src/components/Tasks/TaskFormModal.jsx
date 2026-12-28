import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { errText, todayIso } from './taskModel';
import './Tasks.css';

/**
 * «مهمة جديدة» for an employee (their own task, optionally with
 * colleagues who then accept / reject it) and for the project manager
 * (who may assign it to others without being part of it, and decide who
 * changes its status). POST /employee/my-tasks.
 */
const TaskFormModal = ({ api, theme, mode = 'employee', onClose, onCreated }) => {
  const [people, setPeople] = useState([]);
  const [isPM, setIsPM] = useState(mode === 'pm');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  // Overlaps the server found (other tasks, approved plan time): shown
  // once; the next submit creates the task anyway.
  const [conflicts, setConflicts] = useState(null);
  const [f, setF] = useState({
    title: '', description: '', dueDate: todayIso(), dueDateEnd: '', dueTime: '', dueTimeEnd: '',
    priority: 'medium', notes: '', colleagueIds: [], includeSelf: mode !== 'pm', employeeCanChangeStatus: true
  });
  const set = (k, v) => { setConflicts(null); setF(x => ({ ...x, [k]: v })); };

  useEffect(() => {
    api.get('/employee/colleagues').then(({ data }) => { setPeople(data.employees || []); setIsPM(!!data.isPM); }).catch(() => {});
  }, [api]);

  const chosen = useMemo(() => people.filter(p => f.colleagueIds.includes(p.employeeId)), [people, f.colleagueIds]);
  const shown = people.filter(p => !q.trim() || p.name.includes(q.trim()));
  const toggle = (id) => set('colleagueIds', f.colleagueIds.includes(id) ? f.colleagueIds.filter(x => x !== id) : [...f.colleagueIds, id]);

  const submit = async (e) => {
    e.preventDefault();
    if (!f.title.trim() || !f.dueDate) { toast.error('اكتب عنوان المهمة وتاريخ البداية'); return; }
    if (f.dueDateEnd && f.dueDateEnd < f.dueDate) { toast.error('تاريخ النهاية قبل تاريخ البداية'); return; }
    if (f.dueTime && f.dueTimeEnd && f.dueTimeEnd <= f.dueTime) { toast.error('وقت النهاية قبل وقت البداية'); return; }
    if (isPM && !f.includeSelf && !f.colleagueIds.length) { toast.error('اختر موظفًا واحدًا على الأقل'); return; }
    setBusy(true);
    try {
      const { data } = await api.post('/employee/my-tasks', {
        ...f,
        dueDateEnd: f.dueDateEnd && f.dueDateEnd !== f.dueDate ? f.dueDateEnd : null,
        dueTime: f.dueTime || null,
        dueTimeEnd: f.dueTimeEnd || null,
        confirmConflicts: !!conflicts
      });
      toast.success(f.colleagueIds.length
        ? `أُنشئت المهمة وأُرسلت إلى ${f.colleagueIds.length === 1 ? chosen[0]?.name : `${f.colleagueIds.length} موظفين`} لقبولها`
        : 'أُنشئت المهمة وأُضيفت إلى جدولك');
      onCreated?.(data);
      onClose();
    } catch (err) {
      if (err?.response?.status === 409 && Array.isArray(err.response.data?.conflicts)) {
        setConflicts(err.response.data.conflicts);
        return;
      }
      toast.error(errText(err, 'تعذّر إنشاء المهمة'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tq tq-scrim" data-theme={theme} onClick={() => !busy && onClose()}>
      <form className="tq-modal" role="dialog" aria-modal="true" aria-labelledby="tq-new-t" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3 id="tq-new-t">{isPM && mode === 'pm' ? 'إسناد مهمة' : 'مهمة جديدة'}</h3>
        <p>تظهر المهمة في جدولك اليومي والتقويم السنوي، وإن حدّدت وقتها تُحجز تلك الأوقات فلا يُسجَّل فيها موعد استشارة أو مستفيد. من تضيفه إليها يصله بريد ليقبلها أو يرفضها.</p>
        <div className="tq-form">
          <div className="tq-f wide">
            <label htmlFor="tq-title">عنوان المهمة <i>*</i></label>
            <input id="tq-title" className="tq-in" value={f.title} onChange={(e) => set('title', e.target.value)} maxLength={250} autoFocus />
          </div>
          <div className="tq-f wide">
            <label htmlFor="tq-desc">الوصف</label>
            <textarea id="tq-desc" rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} />
          </div>
          <div className="tq-f">
            <label htmlFor="tq-d1">من تاريخ <i>*</i></label>
            <input id="tq-d1" type="date" className="tq-in" value={f.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
          </div>
          <div className="tq-f">
            <label htmlFor="tq-d2">إلى تاريخ</label>
            <input id="tq-d2" type="date" className="tq-in" value={f.dueDateEnd} min={f.dueDate} onChange={(e) => set('dueDateEnd', e.target.value)} />
            <small>لمهمة على أكثر من يوم: تبقى مهمة واحدة، وتسجّل إنجاز كل يوم بعلامة ✓.</small>
          </div>
          <div className="tq-f">
            <label htmlFor="tq-t1">من الساعة</label>
            <input id="tq-t1" type="time" className="tq-in" value={f.dueTime} onChange={(e) => set('dueTime', e.target.value)} />
          </div>
          <div className="tq-f">
            <label htmlFor="tq-t2">إلى الساعة</label>
            <input id="tq-t2" type="time" className="tq-in" value={f.dueTimeEnd} onChange={(e) => set('dueTimeEnd', e.target.value)} />
            {f.dueTime && f.dueTimeEnd && <small>تُحجز هذه الأوقات في جدول قسمك.</small>}
          </div>
          <div className="tq-f wide">
            <span className="tq-lbl" id="tq-pri">الأولوية</span>
            <div className="tq-seg" role="radiogroup" aria-labelledby="tq-pri">
              {[['high', 'عالية'], ['medium', 'متوسطة'], ['low', 'منخفضة']].map(([v, l]) => (
                <button type="button" key={v} role="radio" aria-checked={f.priority === v} className={f.priority === v ? 'on' : ''} onClick={() => set('priority', v)}>{l}</button>
              ))}
            </div>
          </div>

          <div className="tq-f wide">
            <span className="tq-lbl">{isPM && mode === 'pm' ? 'الموظفون المسندة إليهم المهمة' : 'زملاء معك في المهمة (اختياري)'}</span>
            <div className="tq-pick">
              {chosen.length > 0 && (
                <div className="tq-pick-chosen">
                  {chosen.map(p => <button type="button" key={p.employeeId} onClick={() => toggle(p.employeeId)} title="إزالة">{p.name} ✕</button>)}
                </div>
              )}
              <input className="tq-in" placeholder="ابحث باسم الموظف…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث عن موظف" />
              <div className="tq-pick-list">
                {shown.map(p => (
                  <label key={p.employeeId}>
                    <input type="checkbox" checked={f.colleagueIds.includes(p.employeeId)} onChange={() => toggle(p.employeeId)} />
                    {p.name}
                    {p.section && <small>{p.section}</small>}
                  </label>
                ))}
                {!shown.length && <div style={{ padding: 10, color: 'var(--tq-muted)', fontSize: 13 }}>لا يوجد موظفون مطابقون</div>}
              </div>
            </div>
          </div>

          {isPM && (
            <>
              <label className="tq-check tq-f wide">
                <input type="checkbox" checked={f.includeSelf} onChange={(e) => set('includeSelf', e.target.checked)} />
                <span>أنا أيضًا ضمن هذه المهمة (تظهر في جدولي)</span>
              </label>
              {f.colleagueIds.length > 0 && (
                <div className="tq-f wide">
                  <span className="tq-lbl" id="tq-ctl">من يغيّر حالة المهمة؟</span>
                  <div className="tq-seg" role="radiogroup" aria-labelledby="tq-ctl">
                    <button type="button" role="radio" aria-checked={f.employeeCanChangeStatus} className={f.employeeCanChangeStatus ? 'on' : ''} onClick={() => set('employeeCanChangeStatus', true)}>الموظف (قيد التنفيذ / مكتملة)</button>
                    <button type="button" role="radio" aria-checked={!f.employeeCanChangeStatus} className={!f.employeeCanChangeStatus ? 'on' : ''} onClick={() => set('employeeCanChangeStatus', false)}>أنا فقط</button>
                  </div>
                  <small>«متأخرة» تُسجَّل تلقائيًا في الحالتين عند انتهاء الموعد.</small>
                </div>
              )}
            </>
          )}

          <div className="tq-f wide">
            <label htmlFor="tq-notes">ملاحظات</label>
            <textarea id="tq-notes" rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
          </div>
        </div>
        {conflicts && (
          <div className="tq-note amber" role="alert">
            <b>⚠ يتعارض وقت المهمة مع:</b>
            {conflicts.map(c => (
              <div key={c.employeeId}>
                {conflicts.length > 1 || c.employeeName ? <b>{c.employeeName}: </b> : null}
                {c.tasks.map((t, i) => (
                  <span key={i}>{i ? '، ' : ''}{t.kind === 'plan' ? '📅 ' : ''}«{t.title}» ({t.dueDate}{t.dueDateEnd ? ` → ${t.dueDateEnd}` : ''}{t.dueTime ? ` ${String(t.dueTime).slice(0, 5)}` : ''}{t.dueTimeEnd ? `–${String(t.dueTimeEnd).slice(0, 5)}` : ''})</span>
                ))}
              </div>
            ))}
            <div>غيّر التاريخ أو الوقت، أو اضغط «إنشاء رغم التعارض».</div>
          </div>
        )}
        <div className="tq-modal-actions">
          <button type="button" className="tq-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
          <button type="submit" className="tq-btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : conflicts ? 'إنشاء رغم التعارض' : f.colleagueIds.length ? 'إنشاء وإرسال للقبول' : 'إنشاء المهمة'}</button>
        </div>
      </form>
    </div>
  );
};

export default TaskFormModal;
