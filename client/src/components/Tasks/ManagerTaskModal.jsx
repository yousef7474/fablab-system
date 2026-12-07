import React, { useEffect, useState } from 'react';
import { STATUS } from './taskModel';
import './Tasks.css';

const PRIORITIES = [
  { key: 'high', label: 'عالية', hint: 'تُعرض أولًا لدى الموظف' },
  { key: 'medium', label: 'متوسطة', hint: 'الافتراضية' },
  { key: 'low', label: 'منخفضة', hint: 'عند توفر الوقت' }
];
const AR_DAY = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
const dayText = (ymd) => { try { return AR_DAY.format(new Date(`${ymd}T12:00:00`)); } catch { return ymd; } };
const daysBetween = (a, b) => (a && b && b >= a ? Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 864e5) + 1 : 1);

const Section = ({ n, title, hint, children }) => (
  <section className="mtm-sec">
    <header><span className="mtm-n">{n}</span><div><h4>{title}</h4>{hint && <p>{hint}</p>}</div></header>
    <div className="mtm-sec-body">{children}</div>
  </section>
);

const Switch = ({ checked, onChange, title, text }) => (
  <label className={`mtm-switch ${checked ? 'on' : ''}`}>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span className="mtm-knob" aria-hidden="true" />
    <span className="mtm-switch-txt"><b>{title}</b>{text && <small>{text}</small>}</span>
  </label>
);

/**
 * The manager's «مهمة جديدة / تعديل المهمة» dialog. State lives in the
 * dashboard (taskForm) so the create / update handlers stay as they are.
 */
const ManagerTaskModal = ({
  theme, form, setForm, editing, employees, sectionLabels = {}, colorOf, loading, onClose, onSubmit, onStatus
}) => {
  const [q, setQ] = useState('');
  const set = (patch) => setForm({ ...form, ...patch });
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !loading) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [loading, onClose]);

  const ids = form.selectAllEmployees ? employees.map(e => e.employeeId) : (form.employeeIds || []);
  const chosen = employees.filter(e => ids.includes(e.employeeId));
  const s = q.trim();
  const shown = employees.filter(e => !s || `${e.name} ${sectionLabels[e.section] || e.section || ''}`.includes(s));
  const toggle = (id) => {
    const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
    set({ selectAllEmployees: false, employeeIds: next, employeeId: next.length === 1 ? next[0] : '' });
  };
  const setAll = (on) => set({ selectAllEmployees: on, employeeId: on ? 'all' : '', employeeIds: on ? employees.map(e => e.employeeId) : [] });

  const days = daysBetween(form.dueDate, form.dueDateEnd);
  const timeBad = form.dueTime && form.dueTimeEnd && form.dueTimeEnd <= form.dueTime;
  const dateBad = form.dueDateEnd && form.dueDate && form.dueDateEnd < form.dueDate;
  const missing = [
    !String(form.title || '').trim() && 'العنوان',
    !ids.length && 'الموظفون',
    !form.dueDate && 'تاريخ البداية'
  ].filter(Boolean);
  const canSubmit = !loading && !missing.length && !timeBad && !dateBad;
  const single = editing && !(editing.groupRows?.length > 1);

  return (
    <div className="tq tq-scrim mtm-scrim" data-theme={theme} onClick={() => !loading && onClose()}>
      <form className="mtm" role="dialog" aria-modal="true" aria-labelledby="mtm-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); if (canSubmit) onSubmit(); }}>
        <header className="mtm-head">
          <span className="mtm-ico" aria-hidden="true">{editing ? '✎' : '＋'}</span>
          <div className="mtm-head-txt">
            <small>{editing ? 'تعديل مهمة مسندة' : 'إسناد مهمة جديدة'}</small>
            <h3 id="mtm-title">{String(form.title || '').trim() || (editing ? 'تعديل المهمة' : 'مهمة جديدة')}</h3>
          </div>
          <button type="button" className="mtm-x" onClick={onClose} aria-label="إغلاق" disabled={loading}>✕</button>
        </header>

        <div className="mtm-body">
          <Section n="1" title="تفاصيل المهمة" hint="ما المطلوب إنجازه؟ يصل العنوان والوصف للموظف في البريد ولوحة المهام.">
            <div className="tq-f">
              <label htmlFor="mtm-t">العنوان <i>*</i></label>
              <input id="mtm-t" className="tq-in" value={form.title} maxLength={250} autoFocus placeholder="مثال: تجهيز معمل الإلكترونيات لورشة الأحد"
                onChange={(e) => set({ title: e.target.value })} />
            </div>
            <div className="tq-f">
              <label htmlFor="mtm-d">الوصف</label>
              <textarea id="mtm-d" rows={3} value={form.description} placeholder="الخطوات أو المخرجات المتوقعة (اختياري)"
                onChange={(e) => set({ description: e.target.value })} />
            </div>
            <div className="tq-f">
              <span className="tq-lbl" id="mtm-pri">الأولوية</span>
              <div className="mtm-pri" role="radiogroup" aria-labelledby="mtm-pri">
                {PRIORITIES.map(p => (
                  <button type="button" key={p.key} role="radio" aria-checked={form.priority === p.key}
                    className={`p-${p.key} ${form.priority === p.key ? 'on' : ''}`} onClick={() => set({ priority: p.key })}>
                    <i aria-hidden="true" /><b>{p.label}</b><small>{p.hint}</small>
                  </button>
                ))}
              </div>
            </div>
          </Section>

          <Section n="2" title="المكلَّفون" hint="يصل كل موظف بريد ليقبل المهمة أو يرفضها مع ذكر السبب.">
            <div className="mtm-pick">
              <div className="mtm-pick-bar">
                <input className="tq-in" placeholder="ابحث بالاسم أو القسم…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث عن موظف" />
                <button type="button" className={`mtm-all ${form.selectAllEmployees ? 'on' : ''}`} onClick={() => setAll(!form.selectAllEmployees)} aria-pressed={!!form.selectAllEmployees}>
                  {form.selectAllEmployees ? '✓ كل الموظفين' : 'تحديد الكل'} <b>{employees.length}</b>
                </button>
              </div>
              {chosen.length > 0 && !form.selectAllEmployees && (
                <div className="mtm-chips">
                  {chosen.map(e => <button type="button" key={e.employeeId} onClick={() => toggle(e.employeeId)} title="إزالة">{e.name}<span aria-hidden="true">✕</span></button>)}
                </div>
              )}
              <div className="mtm-people">
                {shown.map(e => {
                  const on = ids.includes(e.employeeId);
                  return (
                    <label key={e.employeeId} className={on ? 'on' : ''}>
                      <input type="checkbox" checked={on} onChange={() => toggle(e.employeeId)} />
                      <span className="mtm-av" style={{ background: colorOf ? colorOf(e.employeeId) : undefined }}>{(e.name || 'م').charAt(0)}</span>
                      <span className="mtm-who"><b>{e.name}</b><small>{sectionLabels[e.section] || e.section || '—'}</small></span>
                      <span className="mtm-tick" aria-hidden="true">{on ? "✓" : ""}</span>
                    </label>
                  );
                })}
                {!shown.length && <div className="mtm-none">لا يوجد موظفون مطابقون</div>}
              </div>
            </div>
          </Section>

          <Section n="3" title="الموعد" hint="مهمة على أكثر من يوم تبقى مهمة واحدة، ويسجّل الموظف إنجاز كل يوم.">
            <div className="mtm-grid">
              <div className="tq-f">
                <label htmlFor="mtm-d1">من تاريخ <i>*</i></label>
                <input id="mtm-d1" type="date" className="tq-in" value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
              </div>
              <div className="tq-f">
                <label htmlFor="mtm-d2">إلى تاريخ</label>
                <input id="mtm-d2" type="date" className="tq-in" value={form.dueDateEnd} min={form.dueDate} onChange={(e) => set({ dueDateEnd: e.target.value })} />
              </div>
              <div className="tq-f">
                <label htmlFor="mtm-t1">من الساعة</label>
                <input id="mtm-t1" type="time" className="tq-in" value={form.dueTime} onChange={(e) => set({ dueTime: e.target.value })} />
              </div>
              <div className="tq-f">
                <label htmlFor="mtm-t2">إلى الساعة</label>
                <input id="mtm-t2" type="time" className="tq-in" value={form.dueTimeEnd} min={form.dueTime} onChange={(e) => set({ dueTimeEnd: e.target.value })} />
              </div>
            </div>
            {(dateBad || timeBad) && <div className="mtm-warn">⚠ {dateBad ? 'تاريخ النهاية قبل تاريخ البداية' : 'وقت النهاية قبل وقت البداية'}</div>}
            {form.dueDate && !dateBad && (
              <div className="mtm-when">
                📅 {dayText(form.dueDate)}{days > 1 ? ` ← ${dayText(form.dueDateEnd)} · ${days} أيام` : ''}
                {form.dueTime ? ` · ${form.dueTime}${form.dueTimeEnd ? `–${form.dueTimeEnd}` : ''}` : ' · طوال اليوم'}
              </div>
            )}
          </Section>

          <Section n="4" title="الإعدادات">
            <div className="mtm-switches">
              <Switch checked={!!form.blocksCalendar} onChange={(v) => set({ blocksCalendar: v })}
                title="حجز الوقت في الجدول"
                text={form.blocksCalendar && (!form.dueTime || !form.dueTimeEnd) ? '⚠ حدّد وقت البداية والنهاية ليُحجز الموعد' : 'لا يُسجَّل في هذا الوقت موعد استشارة أو مستفيد'} />
              <Switch checked={form.employeeCanChangeStatus === false} onChange={(v) => set({ employeeCanChangeStatus: !v })}
                title="أنا فقط أغيّر الحالة وأغلق المهمة"
                text="الموظف يقبلها ويسجّل إنجاز الأيام فقط · «متأخرة» تُسجَّل تلقائيًا بعد انتهاء الموعد" />
            </div>
            {single && (
              <div className="tq-f" style={{ marginTop: 12 }}>
                <label htmlFor="mtm-st">الحالة الحالية</label>
                <select id="mtm-st" value={form.status || editing.status} onChange={(e) => onStatus(editing.id, e.target.value)}>
                  {['pending', 'in_progress', 'completed', 'cancelled', 'uncompleted', 'overdue'].map(k => <option key={k} value={k}>{STATUS[k]?.label || k}</option>)}
                </select>
              </div>
            )}
            <div className="tq-f" style={{ marginTop: 12 }}>
              <label htmlFor="mtm-n">ملاحظات للموظف</label>
              <textarea id="mtm-n" rows={2} value={form.notes} placeholder="تعليمات إضافية (اختياري)" onChange={(e) => set({ notes: e.target.value })} />
            </div>
          </Section>
        </div>

        <footer className="mtm-foot">
          <div className="mtm-sum">
            {missing.length
              ? <span className="miss">ينقص: {missing.join('، ')}</span>
              : <span>{form.selectAllEmployees ? `كل الموظفين (${ids.length})` : ids.length === 1 ? chosen[0]?.name : `${ids.length} موظفين`} · {days > 1 ? `${days} أيام` : 'يوم واحد'} · أولوية {PRIORITIES.find(p => p.key === form.priority)?.label || '—'}</span>}
          </div>
          <button type="button" className="tq-btn ghost" onClick={onClose} disabled={loading}>إلغاء</button>
          <button type="submit" className="tq-btn primary" disabled={!canSubmit}>
            {loading ? 'جارٍ الحفظ…' : editing ? 'حفظ التعديلات' : ids.length > 1 ? `إسناد وإرسال (${ids.length})` : 'إسناد وإرسال'}
          </button>
        </footer>
      </form>
    </div>
  );
};

export default ManagerTaskModal;
