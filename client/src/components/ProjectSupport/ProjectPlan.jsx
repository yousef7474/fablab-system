import React, { useMemo, useState } from 'react';
import { toast } from 'react-toastify';

// خطة تنفيذ المشروع المدعوم. Once the manager assigns an accepted project,
// the employee prepares its execution plan — the steps and how long each
// takes, the start and end dates, the material cost line by line, what the
// project needs — and sends it to the manager, who approves it (execution
// starts) or returns it with notes. Server: projectFollowUpController.
//   PUT  /project-followups/mine/:id/plan         { plan }  (a draft)
//   POST /project-followups/mine/:id/plan/submit  { plan }

const BASE = '/project-followups';
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const fmt = (d) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const money = (n) => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`;
const uid = () => Math.random().toString(36).slice(2, 9);
const addDays = (ymd, n) => { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const span = (a, b) => (a && b && b >= a ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1 : 0);
const days = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومان' : n >= 3 && n <= 10 ? `${n} أيام` : `${n} يومًا`);
const ACTION = { submitted: 'رُفعت للاعتماد', approved: 'اعتُمدت', returned: 'أُعيدت للتعديل' };

const blank = () => ({
  steps: [{ id: uid(), title: '', desc: '', days: '' }],
  costs: [],
  startDate: '', endDate: '', needs: '', notes: ''
});
const fromSaved = (p) => (p ? {
  steps: (p.steps || []).map(s => ({ ...s, id: s.id || uid(), days: s.days || '' })),
  costs: (p.costs || []).map(c => ({ ...c, id: c.id || uid() })),
  startDate: p.startDate || '', endDate: p.endDate || '', needs: p.needs || '', notes: p.notes || ''
} : blank());

// The plan, read-only: what the manager approves and the employee follows.
export const PlanView = ({ plan, history, approvedAt, approvedBy, done }) => {
  if (!plan) return <div className="tq-empty">لم تُعدّ خطة التنفيذ بعد</div>;
  const total = plan.total ?? (plan.costs || []).reduce((a, c) => a + (c.qty || 0) * (c.unitCost || 0), 0);
  const stepDays = (plan.steps || []).reduce((a, s) => a + (Number(s.days) || 0), 0);
  return (
    <div className="pp-view">
      <div className="pp-facts">
        <div><small>البداية</small><b>{fmt(plan.startDate)}</b></div>
        <div><small>النهاية</small><b>{fmt(plan.endDate)}</b></div>
        <div><small>المدة الكاملة</small><b>{days(plan.durationDays || span(plan.startDate, plan.endDate))}</b></div>
        <div><small>الخطوات</small><b>{(plan.steps || []).length}</b></div>
        <div className="money"><small>التكلفة المادية</small><b>{money(total)}</b></div>
      </div>
      <h5>خطوات التنفيذ {stepDays ? <small>— مجموع المدد {days(stepDays)}</small> : null}</h5>
      <ol className="pp-steps">
        {(plan.steps || []).map((s, i) => (
          <li key={s.id || i} className={done != null && i < done ? 'is-done' : ''}>
            <span className="pp-n" aria-hidden="true">{done != null && i < done ? '✓' : i + 1}</span>
            <div><b>{s.title}</b>{s.desc && <p>{s.desc}</p>}</div>
            {s.days ? <span className="pp-days">{days(Number(s.days))}</span> : null}
          </li>
        ))}
      </ol>
      {(plan.costs || []).length > 0 && (
        <>
          <h5>التكلفة المادية</h5>
          <table className="pp-costs">
            <thead><tr><th>البند</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead>
            <tbody>
              {plan.costs.map((c, i) => <tr key={c.id || i}><td>{c.item}</td><td>{c.qty}</td><td>{money(c.unitCost)}</td><td>{money((c.qty || 0) * (c.unitCost || 0))}</td></tr>)}
            </tbody>
            <tfoot><tr><td colSpan={3}>الإجمالي</td><td>{money(total)}</td></tr></tfoot>
          </table>
        </>
      )}
      {plan.needs && <><h5>الاحتياجات</h5><p className="pp-text">{plan.needs}</p></>}
      {plan.notes && <><h5>ملاحظات وتفاصيل أخرى</h5><p className="pp-text">{plan.notes}</p></>}
      <div className="pp-foot">
        {plan.version ? <span>الإصدار {plan.version}{plan.submittedAt ? ` — رُفع ${fmt(plan.submittedAt)}` : ''}</span> : <span>مسودة لم تُرفع بعد</span>}
        {approvedAt && <span className="ok">✓ اعتمدها {approvedBy} — {fmt(approvedAt)}</span>}
      </div>
      {Array.isArray(history) && history.length > 0 && (
        <details className="pp-hist">
          <summary>سجل الخطة ({history.length})</summary>
          <ul>{history.slice().reverse().map((h, i) => <li key={i}><b>{ACTION[h.action] || h.action}</b> — {h.by} · {fmt(h.at)}{h.version ? ` · الإصدار ${h.version}` : ''}{h.note ? <div className="pp-hnote">{h.note}</div> : null}</li>)}</ul>
        </details>
      )}
    </div>
  );
};

// The employee's editor (followStatus 'planning').
export const PlanEditor = ({ api, id, saved, returnNote, onSaved }) => {
  const [p, setP] = useState(() => fromSaved(saved));
  const [busy, setBusy] = useState('');
  const set = (k, v) => setP(x => ({ ...x, [k]: v }));
  const setRow = (k, rid, patch) => setP(x => ({ ...x, [k]: x[k].map(r => (r.id === rid ? { ...r, ...patch } : r)) }));
  const delRow = (k, rid) => setP(x => ({ ...x, [k]: x[k].filter(r => r.id !== rid) }));
  const move = (rid, dir) => setP(x => {
    const i = x.steps.findIndex(s => s.id === rid); const j = i + dir;
    if (i < 0 || j < 0 || j >= x.steps.length) return x;
    const steps = x.steps.slice(); [steps[i], steps[j]] = [steps[j], steps[i]];
    return { ...x, steps };
  });
  const stepDays = useMemo(() => p.steps.reduce((a, s) => a + (Number(s.days) || 0), 0), [p.steps]);
  const total = useMemo(() => p.costs.reduce((a, c) => a + (Number(c.qty) || 0) * (Number(c.unitCost) || 0), 0), [p.costs]);
  const duration = span(p.startDate, p.endDate);
  const payload = () => ({
    ...p,
    steps: p.steps.map(s => ({ ...s, days: Number(s.days) || 0 })),
    costs: p.costs.map(c => ({ ...c, qty: Number(c.qty) || 0, unitCost: Number(c.unitCost) || 0 }))
  });
  const save = async (submit) => {
    setBusy(submit ? 'submit' : 'save');
    try {
      const { data } = submit
        ? await api.post(`${BASE}/mine/${id}/plan/submit`, { plan: payload() })
        : await api.put(`${BASE}/mine/${id}/plan`, { plan: payload() });
      toast.success(data?.messageAr || 'تم');
      onSaved?.(submit);
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy('');
  };

  return (
    <section className="pp-edit" aria-labelledby="pp-edit-h">
      <h4 id="pp-edit-h">🗺 خطة تنفيذ المشروع</h4>
      <p className="pp-intro">حدّد خطوات التنفيذ ومدة كل خطوة، وتاريخ البداية والنهاية، والتكلفة المادية بندًا بندًا، وكل ما يحتاجه المشروع — ثم ارفعها للمدير. بعد اعتمادها تبدأ التنفيذ وتوثّق كل خطوة.</p>
      {returnNote && <div className="tq-note amber"><b>أعاد المدير الخطة للتعديل: </b>{returnNote}</div>}

      <div className="pp-block">
        <div className="pp-block-h"><b>1. خطوات التنفيذ</b><small>{p.steps.length} {p.steps.length === 1 ? 'خطوة' : 'خطوات'}{stepDays ? ` · مجموع المدد ${days(stepDays)}` : ''}</small></div>
        {p.steps.map((s, i) => (
          <div key={s.id} className="pp-row step">
            <span className="pp-n" aria-hidden="true">{i + 1}</span>
            <div className="pp-row-main">
              <input className="tq-in" value={s.title} maxLength={300} placeholder="عنوان الخطوة — مثال: تصميم النموذج ثلاثي الأبعاد" aria-label={`عنوان الخطوة ${i + 1}`} onChange={(e) => setRow('steps', s.id, { title: e.target.value })} />
              <textarea className="tq-in" rows={2} value={s.desc} maxLength={2000} placeholder="التفاصيل: ما الذي سيُنفّذ، ومن يشارك، والأجهزة المستخدمة" aria-label={`تفاصيل الخطوة ${i + 1}`} onChange={(e) => setRow('steps', s.id, { desc: e.target.value })} />
            </div>
            <label className="pp-days-in"><span>المدة (أيام)</span><input type="number" min={0} max={365} className="tq-in" dir="ltr" value={s.days} onChange={(e) => setRow('steps', s.id, { days: e.target.value })} /></label>
            <div className="pp-row-tools">
              <button type="button" className="tq-link" disabled={i === 0} onClick={() => move(s.id, -1)} aria-label="تقديم الخطوة">▲</button>
              <button type="button" className="tq-link" disabled={i === p.steps.length - 1} onClick={() => move(s.id, 1)} aria-label="تأخير الخطوة">▼</button>
              <button type="button" className="tq-link danger" disabled={p.steps.length === 1} onClick={() => delRow('steps', s.id)} aria-label={`حذف الخطوة ${i + 1}`}>✕</button>
            </div>
          </div>
        ))}
        <button type="button" className="tq-btn sm ghost" onClick={() => set('steps', [...p.steps, { id: uid(), title: '', desc: '', days: '' }])}>＋ إضافة خطوة</button>
      </div>

      <div className="pp-block">
        <div className="pp-block-h"><b>2. المدة الكاملة</b><small>{duration ? `${days(duration)}` : 'حدّد البداية والنهاية'}</small></div>
        <div className="pp-dates">
          <label><span>تاريخ البداية</span><input type="date" className="tq-in" value={p.startDate} onChange={(e) => set('startDate', e.target.value)} /></label>
          <label><span>تاريخ النهاية</span><input type="date" className="tq-in" value={p.endDate} min={p.startDate || undefined} onChange={(e) => set('endDate', e.target.value)} /></label>
          {p.startDate && stepDays > 0 && (
            <button type="button" className="tq-btn sm ghost" onClick={() => set('endDate', addDays(p.startDate, stepDays - 1))}>اضبط النهاية على مجموع مدد الخطوات ({days(stepDays)})</button>
          )}
        </div>
      </div>

      <div className="pp-block">
        <div className="pp-block-h"><b>3. التكلفة المادية</b><small>الإجمالي {money(total)}</small></div>
        {p.costs.length > 0 && (
          <div className="pp-cost-head" aria-hidden="true"><span>البند</span><span>الكمية</span><span>سعر الوحدة (ر.س)</span><span>الإجمالي</span><span /></div>
        )}
        {p.costs.map((c, i) => (
          <div key={c.id} className="pp-row cost">
            <input className="tq-in" value={c.item} maxLength={300} placeholder="مثال: خيوط PLA 1 كجم" aria-label={`البند ${i + 1}`} onChange={(e) => setRow('costs', c.id, { item: e.target.value })} />
            <input type="number" min={0} className="tq-in" dir="ltr" value={c.qty} aria-label={`كمية البند ${i + 1}`} onChange={(e) => setRow('costs', c.id, { qty: e.target.value })} />
            <input type="number" min={0} step="0.01" className="tq-in" dir="ltr" value={c.unitCost} aria-label={`سعر وحدة البند ${i + 1}`} onChange={(e) => setRow('costs', c.id, { unitCost: e.target.value })} />
            <b className="pp-line">{money((Number(c.qty) || 0) * (Number(c.unitCost) || 0))}</b>
            <button type="button" className="tq-link danger" onClick={() => delRow('costs', c.id)} aria-label={`حذف البند ${i + 1}`}>✕</button>
          </div>
        ))}
        <button type="button" className="tq-btn sm ghost" onClick={() => set('costs', [...p.costs, { id: uid(), item: '', qty: 1, unitCost: '' }])}>＋ إضافة بند تكلفة</button>
      </div>

      <div className="pp-block">
        <div className="pp-block-h"><b>4. الاحتياجات والتفاصيل</b></div>
        <label className="pp-field"><span>ما يحتاجه المشروع</span>
          <textarea className="tq-in" rows={3} value={p.needs} maxLength={5000} placeholder="الأجهزة والمعامل وساعات العمل، والمواد غير المتوفرة، والدعم الفني أو الاستشاري…" onChange={(e) => set('needs', e.target.value)} />
        </label>
        <label className="pp-field"><span>ملاحظات وتفاصيل أخرى</span>
          <textarea className="tq-in" rows={2} value={p.notes} maxLength={5000} placeholder="المخاطر المتوقعة، دور صاحب المشروع، نقاط المتابعة…" onChange={(e) => set('notes', e.target.value)} />
        </label>
      </div>

      <div className="tq-actions pp-submit">
        <button type="button" className="tq-btn sm primary" disabled={!!busy} onClick={() => save(true)}>{busy === 'submit' ? 'جارٍ الرفع…' : '📤 رفع الخطة للمدير'}</button>
        <button type="button" className="tq-btn sm ghost" disabled={!!busy} onClick={() => save(false)}>{busy === 'save' ? 'جارٍ الحفظ…' : 'حفظ مسودة'}</button>
      </div>
    </section>
  );
};
