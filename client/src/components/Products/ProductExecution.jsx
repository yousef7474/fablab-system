import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import '../Tasks/Tasks.css';
import '../ProjectSupport/SupportReviewBoard.css';
import '../ProjectSupport/FollowUpBoard.css';
import ProjectFinance, { download, printHtml } from '../ProjectSupport/ProjectFinance';
import ProjectHandover, { Thumb } from '../ProjectSupport/ProjectHandover';
import { FilePicker, Timeline } from '../ProjectSupport/FollowUpBoard';
import './ProductExecution.css';

/**
 * تنفيذ المنتجات المعتمدة — after the manager's final approval of a product
 * request, the same execution mechanism as «دعم تنفيذ المشاريع»:
 *
 *   mode="employee" — the section head who wrote the request: documents
 *     the execution step by step (notes + photos) as it goes, records the
 *     finance requests and every invoice, fills who receives the product,
 *     marks it done with the final photo(s), and hands it over (the
 *     beneficiary signs the handover form).
 *   mode="manager" — follows every product: approves finance requests,
 *     signs the handover form, accepts the delivery (or returns it), and
 *     prints the final file: the steps with their photos, the finance file
 *     with every invoice image and the final cost, and the signed handover.
 *
 * API: /product-executions/{mine|admin}…
 */

const BASE = '/product-executions';
const errText = (err, fallback) => err?.response?.data?.messageAr || err?.response?.data?.message || fallback;
const fmt = (d) => (d ? new Date(String(d).length <= 10 ? `${d}T12:00:00` : d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const sar = (n) => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`;
const today = () => new Date().toISOString().slice(0, 10);
const isPic = (f) => /^image\//i.test(String(f?.mime || ''));

const STATUS = {
  active: { tone: 'blue', text: 'قيد التنفيذ' },
  completed: { tone: 'violet', text: 'اكتمل التنفيذ — بانتظار اعتماد المدير' },
  success: { tone: 'green', text: '✓ اعتمد المدير الإنجاز' },
  closed: { tone: 'gray', text: 'مغلق' }
};
const signWaiting = (r) => r.handover?.status === 'signed' && !r.handover?.managerSignedAt;

// What the final file still needs (shown as a checklist).
const checklistOf = (d, hand) => [
  { ok: d.steps > 0, text: 'خطوات التنفيذ موثّقة بالصور', hint: d.steps ? `${d.steps} ${d.steps === 1 ? 'خطوة' : 'خطوات'}` : 'وثّق كل خطوة أولًا بأول' },
  { ok: ['completed', 'success'].includes(d.status), text: 'إتمام التنفيذ مع الصورة النهائية', hint: d.completedAt ? fmt(d.completedAt) : '' },
  { ok: (d.financeSpent || 0) > 0, text: 'الفواتير وطلبات الصرف مرفوعة', hint: d.financeSpent ? `المصروف ${sar(d.financeSpent)}` : 'ارفع كل فاتورة بصورتها' },
  { ok: !!d.beneficiary?.name, text: 'بيانات المستفيد المستلم', hint: d.beneficiary?.name || '' },
  { ok: hand?.status === 'signed', text: 'توقيع المستفيد على نموذج الاستلام', hint: hand?.signedAt ? fmt(hand.signedAt) : '' },
  { ok: !!hand?.managerSignedAt, text: 'توقيع المدير على نموذج الاستلام', hint: hand?.managerSignedAt ? fmt(hand.managerSignedAt) : '' },
  { ok: d.status === 'success', text: 'اعتماد المدير لإنجاز المنتج', hint: d.acceptedAt ? `${d.acceptedBy || ''} · ${fmt(d.acceptedAt)}` : '' }
];

// ── Who receives the product (printed on the handover form) ──
const BLANK_BEN = { name: '', nationalId: '', phone: '', email: '', entity: '', city: '' };
const Beneficiary = ({ api, id, ben, canEdit, onSaved }) => {
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`${BASE}/mine/${id}/beneficiary`, f);
      toast.success(data.messageAr || 'حُفظ');
      setF(null);
      onSaved(data);
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  return (
    <section className="pp-box pe-ben" aria-labelledby="pe-ben-h">
      <div className="pf-head">
        <h4 id="pe-ben-h">👤 المستفيد المستلم</h4>
        {canEdit && !f && <button type="button" className="tq-btn sm" onClick={() => setF({ ...BLANK_BEN, ...Object.fromEntries(Object.entries(ben || {}).map(([k, v]) => [k, v || ''])) })}>{ben?.name ? '✎ تعديل' : '+ إضافة بيانات المستفيد'}</button>}
      </div>
      {f ? (
        <div className="pe-ben-form">
          <label className="pf-f">الاسم <i>*</i><input className="tq-in" value={f.name} maxLength={200} onChange={set('name')} /></label>
          <label className="pf-f">الجهة <small>(إن وُجدت)</small><input className="tq-in" value={f.entity} maxLength={200} onChange={set('entity')} /></label>
          <label className="pf-f">رقم الهوية / الإقامة<input className="tq-in" dir="ltr" inputMode="numeric" maxLength={10} value={f.nationalId} onChange={set('nationalId')} /></label>
          <label className="pf-f">رقم الجوال<input className="tq-in" dir="ltr" inputMode="tel" maxLength={20} value={f.phone} onChange={set('phone')} /></label>
          <label className="pf-f">البريد الإلكتروني<input className="tq-in" dir="ltr" type="email" maxLength={200} value={f.email} onChange={set('email')} /></label>
          <label className="pf-f">المدينة<input className="tq-in" maxLength={120} value={f.city} onChange={set('city')} /></label>
          <div className="tq-actions pe-span">
            <button type="button" className="tq-btn sm ok" disabled={busy || !f.name.trim() || (!f.phone.trim() && !f.nationalId.trim())} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setF(null)}>إلغاء</button>
            <small className="fu-hint">الاسم والجوال أو رقم الهوية مطلوبة قبل توقيع نموذج الاستلام.</small>
          </div>
        </div>
      ) : ben?.name ? (
        <dl className="ph-facts">
          <div><dt>الاسم</dt><dd>{ben.name}{ben.entity ? <small> — {ben.entity}</small> : null}</dd></div>
          <div><dt>الجوال</dt><dd dir="ltr">{ben.phone || '—'}</dd></div>
          <div><dt>الهوية</dt><dd dir="ltr">{ben.nationalId || '—'}</dd></div>
          <div><dt>البريد / المدينة</dt><dd>{[ben.email, ben.city].filter(Boolean).join(' · ') || '—'}</dd></div>
        </dl>
      ) : <p className="ph-muted">{canEdit ? 'من سيستلم المنتج؟ بياناته تُطبع في نموذج الاستلام الذي يوقّع عليه.' : 'لم تُضف بيانات المستفيد بعد.'}</p>}
    </section>
  );
};

const Detail = ({ api, mode, id, onBack, onChanged }) => {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(null);   // { title, body, stepDate, files }
  const [done, setDone] = useState(null);   // { outcome, files }
  const [ask, setAsk] = useState(null);     // { kind: 'accept' | 'return', note }
  const root = mode === 'manager' ? `${BASE}/admin/${id}` : `${BASE}/mine/${id}`;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(root);
      setD(data);
    } catch (err) { toast.error(errText(err, 'تعذّر تحميل التنفيذ')); onBack(); }
  }, [api, root, onBack]);
  useEffect(() => { load(); }, [load]);
  const changed = useCallback(() => { load(); onChanged?.(); }, [load, onChanged]);

  if (!d) return <div className="tq-empty">جارٍ التحميل…</div>;
  const st = d.status;
  const pill = STATUS[st] || STATUS.active;
  const fileUrl = (fileId) => (mode === 'manager' ? `${BASE}/admin/files/${fileId}` : `${BASE}/mine/files/${fileId}`);
  const run = async (fn, okText) => {
    setBusy(true);
    try {
      const { data } = await fn();
      toast.success(data?.messageAr || okText);
      setStep(null); setDone(null); setAsk(null);
      await load();
      onChanged?.();
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  const delStep = (e) => {
    if (!window.confirm(`حذف الخطوة «${e.title}»؟`)) return;
    run(() => api.delete(`${BASE}/mine/${id}/entries/${e.entryId}`), 'حُذفت الخطوة');
  };
  const reportUrl = `${root}/report`;
  const plan = d.plan || {};
  const checks = checklistOf(d, d.handover);
  const doneCount = checks.filter(c => c.ok).length;
  const thumb = (f) => <Thumb api={api} url={fileUrl(f.fileId)} name={f.name} />;

  return (
    <div className="fu-detail pe-detail">
      <div className="fu-detail-bar">
        <button type="button" className="tq-btn sm ghost" onClick={onBack}>→ رجوع للقائمة</button>
        <span className={`tq-pill ${pill.tone}`}>{pill.text}</span>
        <button type="button" className="tq-btn sm" onClick={() => printHtml(api, reportUrl, 'جارٍ تجهيز الملف النهائي…')}>📁 {st === 'success' ? 'التقرير النهائي' : 'ملف التنفيذ'}</button>
        <button type="button" className="tq-btn sm ghost" onClick={() => download(api, `${reportUrl}?format=pdf`, `ملف تنفيذ المنتج ${d.number}.pdf`)}>⬇ PDF</button>
      </div>
      <h3 className="fu-title">{d.title} <span className="psb-no" dir="ltr">{d.number}</span></h3>

      <dl className="ph-facts pe-facts">
        <div><dt>مسؤول التنفيذ</dt><dd>{d.employeeName || '—'}{d.project?.product?.section ? <small> — {d.project.product.section}</small> : null}</dd></div>
        <div><dt>الاعتماد النهائي</dt><dd>{fmt(d.approvedAt)}{d.project?.followPlanApprovedBy ? <small> — {d.project.followPlanApprovedBy}</small> : null}</dd></div>
        <div><dt>التكلفة المعتمدة</dt><dd>{sar(plan.total || d.amount)}</dd></div>
        <div><dt>الصرف الفعلي</dt><dd>{sar(d.financeSpent)}{d.financeApproved ? <small> · تكلفة إضافية معتمدة {sar(d.financeApproved)}</small> : null}</dd></div>
        <div><dt>الخطوات الموثّقة</dt><dd>{d.steps}{plan.steps?.length ? <small> · مراحل الطلب {plan.steps.length}</small> : null}</dd></div>
      </dl>

      <section className="pe-check" aria-label="اكتمال الملف النهائي">
        <div className="pe-check-head"><b>اكتمال الملف النهائي</b><span>{doneCount} / {checks.length}</span></div>
        <div className="pe-bar" aria-hidden="true"><i style={{ width: `${Math.round((doneCount / checks.length) * 100)}%` }} /></div>
        <ul>{checks.map(c => <li key={c.text} className={c.ok ? 'ok' : ''}><span aria-hidden="true">{c.ok ? '✓' : '○'}</span>{c.text}{c.hint ? <small> — {c.hint}</small> : null}</li>)}</ul>
      </section>

      {plan.steps?.length > 0 && (
        <details className="pp-box fu-plan-box">
          <summary><b>🗺 مراحل التنفيذ في الطلب المعتمد</b> <small>{plan.steps.length} مراحل{plan.durationDays ? ` · ${plan.durationDays} يومًا` : ''}{plan.startDate ? ` · ${fmt(plan.startDate)} ← ${fmt(plan.endDate)}` : ''}</small></summary>
          <ol className="pe-phases">{plan.steps.map(p => <li key={p.id}><b>{p.title}</b>{p.desc ? <small> — المخرج: {p.desc}</small> : null}{p.days ? <small> · {p.days} يوم</small> : null}</li>)}</ol>
        </details>
      )}

      {d.returnNote && st === 'active' && <div className="tq-note amber"><b>أعاد المدير التنفيذ للاستكمال: </b>{d.returnNote}</div>}
      {st === 'success' && <div className="tq-note green"><b>✓ اعتمد {d.acceptedBy || 'المدير'} إنجاز المنتج · {fmt(d.acceptedAt)}</b>{d.acceptNote ? ` — ${d.acceptNote}` : ''}</div>}
      {mode === 'employee' && st === 'completed' && <div className="tq-note violet">اكتمل التنفيذ وأُرسل للمدير مع الصورة النهائية — بانتظار اعتماده. يمكنك استكمال الفواتير ونموذج الاستلام.</div>}

      {/* ── Manager: accept / return ── */}
      {mode === 'manager' && !ask && ['completed', 'success'].includes(st) && (
        <div className="fu-actions">
          {st === 'completed' && <button type="button" className="tq-btn sm ok" onClick={() => setAsk({ kind: 'accept', note: '' })}>✓ اعتماد إنجاز المنتج</button>}
          <button type="button" className="tq-btn sm" onClick={() => setAsk({ kind: 'return', note: '' })}>{st === 'success' ? '↺ إعادة فتح التنفيذ' : '↩ إعادة للاستكمال'}</button>
        </div>
      )}
      {mode === 'manager' && ask && (
        <div className={`psb-decide ${ask.kind === 'accept' ? 'approved' : ''}`}>
          <label htmlFor="pe-ask">{ask.kind === 'accept' ? 'ملاحظة مع الاعتماد (اختياري)' : 'ما المطلوب استكماله'} {ask.kind === 'return' && <i>*</i>}</label>
          <textarea id="pe-ask" className="tq-in" rows={3} value={ask.note} onChange={(e) => setAsk(a => ({ ...a, note: e.target.value }))} placeholder={ask.kind === 'return' ? 'صور أوضح للمنتج النهائي، فاتورة ناقصة…' : ''} />
          {ask.kind === 'accept' && !d.handover?.managerSignedAt && <small className="fu-hint">تنبيه: لم يكتمل نموذج الاستلام بتوقيعك بعد — يمكنك الاعتماد الآن والتوقيع لاحقًا.</small>}
          <div className="tq-actions">
            <button type="button" className={`tq-btn sm ${ask.kind === 'accept' ? 'ok' : 'blue'}`} disabled={busy || (ask.kind === 'return' && ask.note.trim().length < 5)}
              onClick={() => run(() => api.post(`${root}/${ask.kind}`, { note: ask.note }), 'تم')}>{busy ? 'جارٍ الحفظ…' : ask.kind === 'accept' ? '✓ اعتماد الإنجاز' : 'إعادة لمسؤول القسم'}</button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setAsk(null)}>إلغاء</button>
          </div>
        </div>
      )}

      {/* ── Employee: document a step / finish ── */}
      {mode === 'employee' && st === 'active' && !step && !done && (
        <div className="fu-actions">
          <button type="button" className="tq-btn sm primary" onClick={() => setStep({ title: '', body: '', stepDate: today(), files: [] })}>＋ توثيق خطوة</button>
          <button type="button" className="tq-btn sm ok" onClick={() => setDone({ outcome: d.outcome || '', files: [] })}>🏁 تم الانتهاء من التنفيذ</button>
        </div>
      )}
      {mode === 'employee' && step && (
        <div className="psb-decide">
          <label htmlFor="pe-s-t">عنوان الخطوة <i>*</i> <small>— مثال: تجهيز الخامات، تصميم الملفات، القص بالليزر، التجميع، الاختبار</small></label>
          <input id="pe-s-t" className="tq-in" value={step.title} maxLength={300} onChange={(e) => setStep(s => ({ ...s, title: e.target.value }))} />
          <div className="fu-two">
            <label className="fu-field"><span>تاريخ الخطوة</span><input type="date" className="tq-in" value={step.stepDate} max={today()} onChange={(e) => setStep(s => ({ ...s, stepDate: e.target.value }))} /></label>
          </div>
          <label htmlFor="pe-s-b">الملاحظات والتوثيق <small>— ما الذي تم، والأجهزة والخامات المستخدمة، والخطوة التالية</small></label>
          <textarea id="pe-s-b" className="tq-in" rows={4} value={step.body} onChange={(e) => setStep(s => ({ ...s, body: e.target.value }))} />
          <FilePicker api={api} id={id} root={BASE} label="📷 إرفاق صور / ملفات" files={step.files} setFiles={(fn) => setStep(s => ({ ...s, files: typeof fn === 'function' ? fn(s.files) : fn }))} disabled={busy} />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm ok" disabled={busy || !step.title.trim() || (!step.body.trim() && !step.files.length)}
              onClick={() => run(() => api.post(`${BASE}/mine/${id}/entries`, { title: step.title, body: step.body, stepDate: step.stepDate, fileIds: step.files.map(f => f.fileId) }), 'وُثّقت الخطوة')}>
              {busy ? 'جارٍ الحفظ…' : 'حفظ الخطوة'}
            </button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setStep(null)}>إلغاء</button>
          </div>
        </div>
      )}
      {mode === 'employee' && done && (
        <div className="psb-decide approved">
          <label htmlFor="pe-d-o">ملخص ما نُفّذ وشكل المنتج النهائي <i>*</i></label>
          <textarea id="pe-d-o" className="tq-in" rows={4} value={done.outcome} onChange={(e) => setDone(s => ({ ...s, outcome: e.target.value }))} placeholder="ما الذي أُنجز، والكمية المنفّذة، ومطابقته للتصميم المعتمد، وأي ملاحظات…" />
          <small className="fu-hint">أرفق <b>الصورة النهائية للمنتج</b> (صورة واحدة على الأقل) — تظهر في التقرير النهائي تحت «الشكل النهائي للمنتج».</small>
          <FilePicker api={api} id={id} root={BASE} label="📷 الصورة النهائية" accept="image/*" files={done.files} setFiles={(fn) => setDone(s => ({ ...s, files: typeof fn === 'function' ? fn(s.files) : fn }))} disabled={busy} />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm ok" disabled={busy || done.outcome.trim().length < 20 || !done.files.some(isPic)}
              onClick={() => run(() => api.post(`${BASE}/mine/${id}/complete`, { outcome: done.outcome, fileIds: done.files.map(f => f.fileId) }), 'اكتمل التنفيذ')}>
              {busy ? 'جارٍ الإرسال…' : '✓ تم الانتهاء — إرسال للمدير'}
            </button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setDone(null)}>إلغاء</button>
          </div>
        </div>
      )}

      <h4 className="fu-sub">خطوات التنفيذ الموثّقة <span className="tq-pill outline">{d.entries.length}</span></h4>
      <Timeline api={api} entries={d.entries} fileUrl={fileUrl} thumb={thumb} resultIcon="🏁" canDelete={mode === 'employee' && st === 'active'} onDelete={delStep} />

      <Beneficiary api={api} id={id} ben={d.beneficiary} canEdit={mode === 'employee' && ['active', 'completed'].includes(st) && d.handover?.status !== 'signed'} onSaved={(x) => { setD(x); onChanged?.(); }} />
      <ProjectFinance api={api} mode={mode} id={id} st={st} onChanged={changed} base={BASE} product />
      <ProjectHandover api={api} mode={mode} id={id} st={`${st}:${d.beneficiary?.name || ''}`} onChanged={changed} base={BASE} />
    </div>
  );
};

const ProductExecutionBoard = ({ api, mode = 'employee', theme, onCount, embedded = false }) => {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    try {
      const { data } = await api.get(mode === 'manager' ? `${BASE}/admin` : `${BASE}/mine`);
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحميل تنفيذ المنتجات'));
      setRows([]);
    }
  }, [api, mode]);
  useEffect(() => { load(); }, [load]);
  const counts = useMemo(() => {
    const c = { all: (rows || []).length, finance: 0, financeReq: 0, sign: 0 };
    (rows || []).forEach(r => {
      c[r.status] = (c[r.status] || 0) + 1;
      if (r.financePending > 0) { c.finance++; c.financeReq += r.financePending; }
      if (signWaiting(r)) c.sign++;
    });
    return c;
  }, [rows]);
  useEffect(() => {
    if (!rows) return;
    onCount?.(mode === 'manager' ? (counts.completed || 0) + counts.financeReq + counts.sign : (counts.active || 0));
  }, [rows, counts, mode, onCount]);
  const filters = mode === 'manager'
    ? [
      { key: 'completed', label: 'بانتظار اعتماد الإنجاز', dot: 'violet' },
      { key: 'finance', label: '💰 طلبات مالية بانتظاري', dot: 'amber' },
      { key: 'sign', label: '✍ بانتظار توقيعي', dot: 'amber' },
      { key: 'active', label: 'قيد التنفيذ', dot: 'blue' },
      { key: 'success', label: 'مكتملة', dot: 'green' },
      { key: 'all', label: 'الكل' }
    ]
    : [
      { key: 'active', label: 'قيد التنفيذ', dot: 'blue' },
      { key: 'completed', label: 'بانتظار اعتماد المدير', dot: 'violet' },
      { key: 'success', label: 'مكتملة', dot: 'green' },
      { key: 'all', label: 'الكل' }
    ];
  const firstBusy = mode === 'manager'
    ? ['completed', 'finance', 'sign', 'active', 'success'].find(k => counts[k]) || 'all'
    : ['active', 'completed', 'success'].find(k => counts[k]) || 'all';
  const active = filter || firstBusy;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || [])
      .filter(r => active === 'all' || (active === 'finance' ? r.financePending > 0 : active === 'sign' ? signWaiting(r) : r.status === active))
      .filter(r => !s || [r.title, r.number, r.employeeName, r.benName].some(v => String(v || '').toLowerCase().includes(s)));
  }, [rows, active, q]);
  if (!rows) return <div className="tq" data-theme={theme}><div className="tq-empty">جارٍ التحميل…</div></div>;
  const intro = mode === 'manager'
    ? 'المنتجات التي اعتمدتها نهائيًا: يوثّق مسؤول القسم التنفيذ خطوة بخطوة بالصور، ويرسل لك الطلبات المالية لاعتمادها ويرفع كل فاتورة، ثم يرفع الصورة النهائية ويوقّع المستفيد نموذج الاستلام فتوقّعه أنت وتعتمد الإنجاز — ويصدر التقرير النهائي بكل الخطوات والصور والفواتير والتكلفة النهائية ونموذج الاستلام الموقّع.'
    : 'منتجاتك المعتمدة نهائيًا: وثّق التنفيذ خطوة بخطوة بالصور أولًا بأول، وارفع فاتورة كل شراء بصورتها — تُحسب على التكلفة المعتمدة في طلب المنتج، وإن احتجت أكثر منها فأرسل «طلب تكلفة إضافية». وعند الانتهاء اختر «تم الانتهاء من التنفيذ» مع الصورة النهائية، ثم سلّم المنتج للمستفيد ليوقّع نموذج الاستلام ويوقّعه المدير — فيصدر التقرير النهائي للمنتج.';
  return (
    <div className={`tq psb fu pe${embedded ? ' pe-embedded' : ''}`} data-theme={theme} dir="rtl">
      <div className="tq-head">
        <div>
          <h2>🛠 تنفيذ المنتجات المعتمدة</h2>
          <p>{intro}</p>
        </div>
      </div>
      {openId ? (
        <Detail api={api} mode={mode} id={openId} onBack={() => { setOpenId(null); load(); }} onChanged={load} />
      ) : (
        <>
          <div className="tq-sum" role="tablist" aria-label="حالة التنفيذ">
            {filters.map(f => (
              <button type="button" key={f.key} role="tab" aria-selected={active === f.key} className={active === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
                {f.dot && <i className={`tq-dot-${f.dot}`} />}{f.label} <b>{counts[f.key] || 0}</b>
              </button>
            ))}
            <input className="tq-in" style={{ marginInlineStart: 'auto', minWidth: 200 }} placeholder="بحث…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في المنتجات" />
          </div>
          {shown.length ? (
            <div className="tq-list">
              {shown.map(r => {
                const pill = STATUS[r.status] || STATUS.active;
                return (
                  <article key={r.requestId} className={`tq-card psb-card fu-card is-${r.status}`}>
                    <div className="tq-card-top">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <h4>{r.title}</h4>
                        <div className="tq-meta">
                          <span className="psb-no" dir="ltr">{r.number}</span>
                          {mode === 'manager' && <span>🧭 {r.employeeName || '—'}</span>}
                          <span>🪜 {r.steps} {r.steps === 1 ? 'خطوة' : 'خطوات'}{r.planSteps ? ` · ${r.planSteps} مراحل في الطلب` : ''}</span>
                          {r.benName && <span>👤 {r.benName}</span>}
                          {r.lastStep && <span>آخر توثيق: {fmt(r.lastStep.at)}</span>}
                        </div>
                      </div>
                      <div className="fu-pills">
                        {mode === 'manager' && r.unseen > 0 && <span className="tq-pill red">{r.unseen} جديدة</span>}
                        {r.financePending > 0 && <span className="tq-pill amber">💰 {r.financePending === 1 ? 'طلب تكلفة إضافية' : `${r.financePending} طلبات تكلفة إضافية`} {mode === 'manager' ? 'بانتظار اعتمادك' : 'بانتظار المدير'}</span>}
                        {signWaiting(r) && <span className="tq-pill amber">✍ {mode === 'manager' ? 'بانتظار توقيعك' : 'بانتظار توقيع المدير'}</span>}
                        {r.handover?.managerSignedAt && <span className="tq-pill green">✍ استلمه المستفيد</span>}
                        <span className={`tq-pill ${pill.tone}`}>{pill.text}</span>
                      </div>
                    </div>
                    {mode === 'employee' && r.returnNote && r.status === 'active' && <div className="tq-note amber">أعاد المدير التنفيذ للاستكمال: {r.returnNote}</div>}
                    <div className="fu-plan-mini">💰 التكلفة المعتمدة {sar(r.plannedTotal || r.amount)}{r.financeApproved > 0 ? ` + إضافي معتمد ${sar(r.financeApproved)}` : ''}{r.financeSpent > 0 ? ` · المصروف ${sar(r.financeSpent)}` : ''} · اعتُمد {fmt(r.approvedAt)}</div>
                    <div className="tq-actions">
                      <button type="button" className={`tq-btn sm ${r.status === 'completed' && mode === 'manager' ? 'primary' : r.status === 'active' && mode === 'employee' ? 'primary' : ''}`} onClick={() => setOpenId(r.requestId)}>
                        {mode === 'manager'
                          ? (r.status === 'completed' ? 'مراجعة الإنجاز' : r.financePending > 0 ? '💰 مراجعة طلب التكلفة الإضافية' : signWaiting(r) ? '✍ توقيع نموذج الاستلام' : 'فتح التنفيذ')
                          : (r.status === 'active' ? 'فتح وتوثيق' : 'فتح')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="tq-empty">{!rows.length ? (mode === 'employee' ? 'لا توجد منتجات معتمدة لك بعد — تظهر هنا بعد الاعتماد النهائي من المدير' : 'لا توجد منتجات معتمدة بعد') : 'لا توجد منتجات هنا'}</div>
          )}
        </>
      )}
    </div>
  );
};

export default ProductExecutionBoard;
