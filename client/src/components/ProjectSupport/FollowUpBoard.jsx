import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import '../Tasks/Tasks.css';
import './SupportReviewBoard.css';
import './FollowUpBoard.css';
import { PlanEditor, PlanView } from './ProjectPlan';
import { openSuccessPoster } from './successPoster';
import ProjectFinance from './ProjectFinance';
import ProjectHandover from './ProjectHandover';

/**
 * متابعة المشاريع المدعومة وقصص النجاح.
 *
 *   mode="employee" — «متابعة المشاريع» in the employee dashboard: the
 *     accepted projects the manager assigned to me. I prepare the execution
 *     plan (steps, duration, cost, needs) for the manager's approval, then
 *     document every step (notes + files) and, at the end, close the project
 *     with its outcome and proof — photos, wins and awards.
 *   mode="manager"  — «قصص النجاح» in the manager dashboard: assign accepted
 *     projects to a staff member, approve or return his plan, follow each
 *     step as it comes in, approve the delivered project as a success story
 *     with its poster (or return it for more / close it).
 *     hub — inside «الاعتمادات والطلبات ← دعم تنفيذ المشاريع»: only what
 *     waits for the manager (to assign, plans, deliveries).
 *
 * API: /project-followups/mine… (employee) and /project-followups/admin… (manager).
 */

const BASE = '/project-followups';
const errText = (err, fallback) => err?.response?.data?.messageAr || err?.response?.data?.message || fallback;
const fmt = (d) => (d ? new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const fmtT = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const bytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const fullName = (r) => `${r.firstName || ''}${r.lastName ? ` ${r.lastName}` : ''}`.trim();
const today = () => new Date().toISOString().slice(0, 10);

const STATUS = {
  unassigned: { tone: 'amber', text: 'بانتظار الإسناد' },
  planning: { tone: 'amber', text: 'إعداد خطة التنفيذ' },
  plan_review: { tone: 'violet', text: 'الخطة بانتظار الاعتماد' },
  active: { tone: 'blue', text: 'قيد التنفيذ' },
  completed: { tone: 'violet', text: 'مُسلَّم — بانتظار الاعتماد' },
  success: { tone: 'green', text: '🏆 قصة نجاح' },
  closed: { tone: 'gray', text: 'مغلقة' }
};
const stateOf = (r) => (r.followEmployeeId ? (r.followStatus || 'active') : 'unassigned');

// The manager's note forms.
const ASK = {
  'plan/approve': { label: 'ملاحظة مع اعتماد الخطة (اختياري)', ph: 'توجيهات للتنفيذ، نقاط تريد متابعتها…', btn: '✓ اعتماد الخطة وبدء التنفيذ', tone: 'ok', required: false },
  'plan/return': { label: 'ما المطلوب تعديله في الخطة', ph: 'مثال: قسّم خطوة التصنيع، راجع تكلفة المواد، المدة طويلة…', btn: 'إعادة الخطة للمسؤول', tone: 'blue', required: true },
  return: { label: 'ما المطلوب تعديله أو استكماله في التسليم', ph: 'صور أوضح للمشروع النهائي، إثبات الجائزة…', btn: 'إعادة للمسؤول', tone: 'blue', required: true },
  close: { label: 'سبب إغلاق المتابعة دون قصة نجاح', ph: '', btn: 'إغلاق المتابعة', tone: 'danger', required: true }
};

const download = async (api, url, name) => {
  try {
    const { data } = await api.get(url, { responseType: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data);
    a.download = name || 'file';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (err) { toast.error(errText(err, 'تعذّر تنزيل الملف')); }
};

// Files picked for a step / the outcome: uploaded at once, attached on save.
// (Also used by the product execution — root '/product-executions'.)
export const FilePicker = ({ api, id, files, setFiles, disabled, root = BASE, accept, label = '📎 إرفاق ملفات' }) => {
  const [busy, setBusy] = useState(0);
  const pick = async (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of list) {
      if (file.size > 25 * 1048576) { toast.error(`«${file.name}» أكبر من 25 MB`); continue; }
      setBusy(n => n + 1);
      try {
        const { data } = await api.post(`${root}/mine/${id}/files`, file, {
          headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-File-Type': file.type || 'application/octet-stream' }
        });
        setFiles(fs => [...fs, data]);
      } catch (err) { toast.error(errText(err, `تعذّر رفع «${file.name}»`)); }
      setBusy(n => n - 1);
    }
  };
  return (
    <div className="fu-files-pick">
      <label className={`tq-btn sm ${disabled ? 'is-off' : ''}`}>
        {label}
        <input type="file" multiple hidden disabled={disabled} accept={accept} onChange={pick} />
      </label>
      {busy > 0 && <small>جارٍ الرفع…</small>}
      {files.map(f => (
        <span key={f.fileId} className="fu-chip">{f.name} <small dir="ltr">{bytes(f.size)}</small>
          <button type="button" aria-label={`إزالة ${f.name}`} onClick={() => setFiles(fs => fs.filter(x => x.fileId !== f.fileId))}>✕</button>
        </span>
      ))}
    </div>
  );
};

// thumb(f): optional — the step's photos shown as thumbnails.
const isPic = (f) => /^image\//i.test(String(f?.mime || ''));
export const Timeline = ({ api, entries, fileUrl, canDelete, onDelete, fresh = [], thumb, resultIcon = '🏆' }) => {
  if (!entries.length) return <div className="tq-empty">لا توجد خطوات موثّقة بعد</div>;
  return (
    <ol className="fu-timeline">
      {entries.map((e, i) => (
        <li key={e.entryId} className={`fu-entry ${e.kind === 'result' ? 'is-result' : ''} ${fresh.includes(e.entryId) ? 'is-new' : ''}`}>
          <span className="fu-dot" aria-hidden="true">{e.kind === 'result' ? resultIcon : i + 1}</span>
          <div className="fu-entry-body">
            <div className="fu-entry-head">
              <b>{e.title}</b>
              {fresh.includes(e.entryId) && <span className="tq-pill red">جديد</span>}
              <small>{e.stepDate ? `${fmt(e.stepDate)} · ` : ''}وُثّقت {fmtT(e.createdAt)}{e.authorName ? ` — ${e.authorName}` : ''}</small>
            </div>
            {e.body && <p className="fu-text">{e.body}</p>}
            {thumb && (e.files || []).some(isPic) && <div className="ph-thumbs fu-thumbs">{e.files.filter(isPic).map(f => <React.Fragment key={f.fileId}>{thumb(f)}</React.Fragment>)}</div>}
            {(e.files || []).length > 0 && (
              <div className="psb-files">
                {e.files.map(f => (
                  <button type="button" key={f.fileId} className="psb-file" onClick={() => download(api, fileUrl(f.fileId), f.name)} title="تنزيل">
                    <span>⬇</span><b>{f.name}</b><small dir="ltr">{bytes(f.size)}</small>
                  </button>
                ))}
              </div>
            )}
            {canDelete && e.kind === 'step' && (
              <button type="button" className="tq-link fu-del" onClick={() => onDelete(e)}>حذف الخطوة</button>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
};

const ProjectInfo = ({ r, api, requestFiles, mode }) => (
  <div className="fu-info">
    <dl className="psb-info">
      <div><dt>صاحب المشروع</dt><dd>{fullName(r)}</dd></div>
      <div><dt>الجوال</dt><dd dir="ltr"><a href={`tel:${r.phoneNumber}`}>{r.phoneNumber}</a></dd></div>
      <div><dt>البريد</dt><dd dir="ltr"><a href={`mailto:${r.email}`}>{r.email}</a></dd></div>
      {r.city && <div><dt>المدينة</dt><dd>{r.city}</dd></div>}
      <div><dt>قُبل</dt><dd>{fmt(r.approvedAt)}{r.managerName ? ` — ${r.managerName}` : ''}</dd></div>
      {r.followEmployeeName && <div><dt>المسؤول عن المتابعة</dt><dd>{r.followEmployeeName}</dd></div>}
    </dl>
    <details className="fu-more">
      <summary>وصف المشروع{mode === 'employee' && requestFiles?.length ? ' ومرفقات الطلب' : ''}</summary>
      <p className="tq-desc psb-desc">{r.description}</p>
      {r.managerResponse && <div className="tq-note green"><b>رد القبول: </b>{r.managerResponse}</div>}
      {mode === 'employee' && requestFiles?.length > 0 && (
        <div className="psb-files">
          {requestFiles.map(f => (
            <button type="button" key={f.index} className="psb-file" onClick={() => download(api, `${BASE}/mine/${r.requestId}/request-files/${f.index}`, f.fileName)}>
              <span>⬇</span><b>{f.fileName}</b>
            </button>
          ))}
        </div>
      )}
    </details>
  </div>
);

const StoryCard = ({ r, onOpen, onPoster }) => (
  <article className="fu-story">
    <div className="fu-story-top"><span className="fu-trophy" aria-hidden="true">🏆</span><small>{fmt(r.successAt)}</small></div>
    <h4>{r.successTitle}</h4>
    <p>{(r.successStory || '').slice(0, 260)}{(r.successStory || '').length > 260 ? '…' : ''}</p>
    {r.followAwards && !(r.successStory || '').includes(r.followAwards.split('\n')[0]) && <div className="fu-awards"><b>الجوائز والإنجازات: </b>{r.followAwards.split('\n')[0]}</div>}
    <div className="fu-story-meta">
      <span>👤 {fullName(r)}</span>
      <span>🧭 {r.followEmployeeName}</span>
      <span className="psb-no" dir="ltr">{r.number}</span>
    </div>
    <div className="tq-actions">
      <button type="button" className="tq-btn sm" onClick={() => onOpen(r)}>القصة كاملة والتوثيق</button>
      {onPoster && <button type="button" className="tq-btn sm ok" onClick={() => onPoster(r)}>🖼 الملصق</button>}
    </div>
  </article>
);

const printStory = (r, entries) => {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const w = window.open('', '_blank');
  if (!w) { toast.error('اسمح بالنوافذ المنبثقة للطباعة'); return; }
  const steps = (entries || []).filter(e => e.kind === 'step');
  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(r.successTitle)}</title>
  <style>body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#0f172a;margin:28px;line-height:1.85}h1{font-size:22px;margin:0 0 4px;color:#b91c1c}
  .meta{color:#475569;font-size:13px;margin-bottom:16px}.box{border:1px solid #e2e8f0;border-radius:10px;padding:12px 16px;margin:12px 0;white-space:pre-wrap}
  h2{font-size:16px;margin:18px 0 6px}ol{padding-inline-start:20px}li{margin-bottom:6px}small{color:#64748b}</style></head><body>
  <h1>🏆 ${esc(r.successTitle)}</h1>
  <div class="meta">قصة نجاح — فاب لاب الأحساء · ${esc(r.number)} · ${esc(fullName(r))} · تابعه: ${esc(r.followEmployeeName || '—')} · اعتمدها: ${esc(r.successBy || '')} ${esc(fmt(r.successAt))}</div>
  <div class="box">${esc(r.successStory)}</div>
  ${r.followAwards ? `<h2>الجوائز والإنجازات</h2><div class="box">${esc(r.followAwards)}</div>` : ''}
  ${steps.length ? `<h2>خطوات التنفيذ الموثّقة</h2><ol>${steps.map(e => `<li><b>${esc(e.title)}</b> <small>${esc(fmt(e.stepDate || e.createdAt))}</small>${e.body ? `<div>${esc(e.body)}</div>` : ''}</li>`).join('')}</ol>` : ''}
  <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`);
  w.document.close();
};

// ───────────────────────── Detail ─────────────────────────

const Detail = ({ api, mode, id, onBack, onChanged, employees }) => {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState([]);
  // employee forms
  const [step, setStep] = useState(null);       // { title, body, stepDate, files }
  const [done, setDone] = useState(null);       // { outcome, awards, files }
  // manager forms
  const [assign, setAssign] = useState(null);   // { employeeId, note }
  const [story, setStory] = useState(null);     // { title, story }
  const [ask, setAsk] = useState(null);         // { kind: 'return' | 'close' | 'plan/approve' | 'plan/return', note }

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(mode === 'manager' ? `${BASE}/admin/${id}` : `${BASE}/mine/${id}`);
      setD(data);
      if (data.newEntries?.length) { setFresh(data.newEntries); onChanged?.(); }
    } catch (err) { toast.error(errText(err, 'تعذّر تحميل المشروع')); onBack(); }
  }, [api, mode, id, onBack, onChanged]);
  useEffect(() => { load(); }, [load]);

  if (!d) return <div className="tq-empty">جارٍ التحميل…</div>;
  const st = stateOf(d);
  const pill = STATUS[st];
  const fileUrl = (fileId) => (mode === 'manager' ? `${BASE}/admin/files/${fileId}` : `${BASE}/mine/files/${fileId}`);
  const run = async (fn, okText) => {
    setBusy(true);
    try {
      const { data } = await fn();
      toast.success(data?.messageAr || okText);
      setStep(null); setDone(null); setAssign(null); setStory(null); setAsk(null);
      await load();
      onChanged?.();
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  const delStep = (e) => {
    if (!window.confirm(`حذف الخطوة «${e.title}»؟`)) return;
    run(() => api.delete(`${BASE}/mine/${id}/entries/${e.entryId}`), 'حُذفت الخطوة');
  };
  const storyDraft = () => ({
    title: d.successTitle || d.projectTitle || '',
    // The awards are shown in their own box on the card and the print.
    story: d.successStory || d.followOutcome || ''
  });

  return (
    <div className="fu-detail">
      <div className="fu-detail-bar">
        <button type="button" className="tq-btn sm ghost" onClick={onBack}>→ رجوع للقائمة</button>
        <span className={`tq-pill ${pill.tone}`}>{pill.text}</span>
        {st === 'success' && <button type="button" className="tq-btn sm ok" onClick={() => openSuccessPoster(api, d, d.entries, fileUrl)}>🖼 ملصق قصة النجاح</button>}
        {st === 'success' && <button type="button" className="tq-btn sm" onClick={() => printStory(d, d.entries)}>🖨️ التقرير الكامل</button>}
      </div>
      <h3 className="fu-title">{d.projectTitle || fullName(d)} <span className="psb-no" dir="ltr">{d.number}</span>{d.source === 'consultation' && <span className="tq-pill violet" title={`حوّلها ${d.engineerName || 'مهندس الاستشارات'} إلى التنفيذ بعد الاستشارة`}>💡 من استشارة {d.sourceRef || ''}</span>}</h3>

      <ProjectInfo r={d} api={api} requestFiles={d.requestFiles} mode={mode} />

      {d.followNote && <div className="tq-note blue"><b>ملاحظة المدير عند الإسناد{d.followAssignedBy ? ` (${d.followAssignedBy})` : ''}: </b>{d.followNote}</div>}
      {d.followReturnNote && st === 'active' && <div className="tq-note amber"><b>أعاد المدير المشروع لاستكمال التسليم: </b>{d.followReturnNote}</div>}
      {mode === 'manager' && d.followPlanNote && st === 'planning' && <div className="tq-note amber"><b>أعدتَ الخطة للتعديل: </b>{d.followPlanNote}</div>}
      {d.followClosedNote && st === 'closed' && <div className="tq-note"><b>سبب الإغلاق: </b>{d.followClosedNote}</div>}

      {st === 'success' && (
        <section className="fu-story-full" aria-labelledby="fu-story-h">
          <h4 id="fu-story-h">🏆 {d.successTitle}</h4>
          <p className="fu-text">{d.successStory}</p>
          <small>اعتمدها {d.successBy} — {fmt(d.successAt)}</small>
        </section>
      )}

      {/* ── Manager actions ── */}
      {mode === 'manager' && (
        <div className="fu-actions">
          {['unassigned', 'planning', 'plan_review', 'active', 'completed'].includes(st) && !assign && (
            <button type="button" className={`tq-btn sm ${st === 'unassigned' ? 'primary' : ''}`} onClick={() => setAssign({ employeeId: d.followEmployeeId || '', note: d.followNote || '' })}>
              {st === 'unassigned' ? '🧭 إسناد المتابعة لمسؤول' : '↺ تغيير المسؤول'}
            </button>
          )}
          {st === 'plan_review' && !ask && <button type="button" className="tq-btn sm ok" onClick={() => setAsk({ kind: 'plan/approve', note: '' })}>✓ اعتماد خطة التنفيذ</button>}
          {st === 'plan_review' && !ask && <button type="button" className="tq-btn sm" onClick={() => setAsk({ kind: 'plan/return', note: '' })}>↩ إعادة الخطة للتعديل</button>}
          {st === 'completed' && !story && <button type="button" className="tq-btn sm ok" onClick={() => setStory(storyDraft())}>🏆 اعتماد قصة نجاح</button>}
          {st === 'success' && !story && <button type="button" className="tq-btn sm" onClick={() => setStory(storyDraft())}>✎ تعديل القصة</button>}
          {st === 'completed' && !ask && <button type="button" className="tq-btn sm" onClick={() => setAsk({ kind: 'return', note: '' })}>↩ إعادة للمسؤول للتعديل</button>}
          {['planning', 'plan_review', 'active', 'completed'].includes(st) && !ask && <button type="button" className="tq-btn sm danger" onClick={() => setAsk({ kind: 'close', note: '' })}>إغلاق المتابعة</button>}
          {(st === 'closed') && <button type="button" className="tq-btn sm" disabled={busy} onClick={() => run(() => api.post(`${BASE}/admin/${id}/reopen`), 'أُعيد فتح المتابعة')}>↺ إعادة فتح المتابعة</button>}
        </div>
      )}
      {mode === 'manager' && assign && (
        <div className="psb-decide approved">
          <label htmlFor="fu-emp">المسؤول عن متابعة المشروع والإشراف عليه <i>*</i> <small>— يصله المشروع في «متابعة المشاريع» بلوحة الموظف مع بريد إلكتروني</small></label>
          <select id="fu-emp" value={assign.employeeId} onChange={(e) => setAssign(a => ({ ...a, employeeId: e.target.value }))}>
            <option value="">اختر الموظف…</option>
            {employees.map(e => <option key={e.employeeId} value={e.employeeId}>{e.name}{e.section ? ` — ${e.section}` : ''}</option>)}
          </select>
          <textarea className="tq-in" rows={2} value={assign.note} onChange={(e) => setAssign(a => ({ ...a, note: e.target.value }))} placeholder="ملاحظة للمسؤول (اختياري): ما المطلوب متابعته، المواعيد، نقاط الإشراف…" />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm ok" disabled={busy || !assign.employeeId} onClick={() => run(() => api.post(`${BASE}/admin/${id}/assign`, assign), 'أُسند المشروع')}>{busy ? 'جارٍ الحفظ…' : 'إسناد'}</button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setAssign(null)}>إلغاء</button>
          </div>
        </div>
      )}
      {mode === 'manager' && story && (
        <div className="psb-decide approved">
          <label htmlFor="fu-st-t">عنوان قصة النجاح <i>*</i></label>
          <input id="fu-st-t" className="tq-in" value={story.title} maxLength={300} onChange={(e) => setStory(s => ({ ...s, title: e.target.value }))} />
          <label htmlFor="fu-st-b">نص القصة <i>*</i> <small>— من توثيق المسؤول؛ عدّله كما سيُقرأ</small></label>
          <textarea id="fu-st-b" className="tq-in" rows={7} value={story.story} onChange={(e) => setStory(s => ({ ...s, story: e.target.value }))} />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm ok" disabled={busy || !story.title.trim() || story.story.trim().length < 20} onClick={() => run(() => api.post(`${BASE}/admin/${id}/success`, story), 'اعتُمدت قصة النجاح')}>{busy ? 'جارٍ الحفظ…' : st === 'success' ? 'حفظ' : '🏆 اعتماد قصة نجاح'}</button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setStory(null)}>إلغاء</button>
          </div>
        </div>
      )}
      {mode === 'manager' && ask && (
        <div className={`psb-decide ${ask.kind === 'close' ? 'rejected' : ask.kind === 'plan/approve' ? 'approved' : ''}`}>
          <label htmlFor="fu-ask">{ASK[ask.kind].label} {ASK[ask.kind].required && <i>*</i>}</label>
          <textarea id="fu-ask" className="tq-in" rows={3} value={ask.note} onChange={(e) => setAsk(a => ({ ...a, note: e.target.value }))} placeholder={ASK[ask.kind].ph} autoFocus />
          <div className="tq-actions">
            <button type="button" className={`tq-btn sm ${ASK[ask.kind].tone}`} disabled={busy || (ASK[ask.kind].required && !ask.note.trim())} onClick={() => run(() => api.post(`${BASE}/admin/${id}/${ask.kind}`, { note: ask.note }), 'تم')}>{busy ? 'جارٍ الحفظ…' : ASK[ask.kind].btn}</button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setAsk(null)}>إلغاء</button>
          </div>
        </div>
      )}

      {/* ── Employee actions ── */}
      {/* ── The execution plan ── */}
      {mode === 'employee' && st === 'planning' && (
        <PlanEditor api={api} id={id} saved={d.followPlan} returnNote={d.followPlanNote} onSaved={async () => { await load(); onChanged?.(); }} />
      )}
      {st === 'plan_review' && (
        <section className="pp-box" aria-labelledby="pp-h">
          <h4 id="pp-h">🗺 خطة التنفيذ {mode === 'employee' ? '— مرسلة للمدير وبانتظار اعتماده' : `— رفعها ${d.followEmployeeName || 'المسؤول'} للاعتماد`}</h4>
          <PlanView plan={d.followPlan} history={d.followPlanHistory} />
        </section>
      )}
      {mode === 'manager' && st === 'planning' && (
        <div className="tq-note">🗺 {d.followEmployeeName} يُعدّ خطة التنفيذ الآن — تصلك للاعتماد فور رفعها.{d.followPlan?.steps?.length ? ` (مسودة: ${d.followPlan.steps.length} خطوات)` : ''}</div>
      )}
      {['active', 'completed', 'success', 'closed'].includes(st) && d.followPlan?.version > 0 && (
        <details className="pp-box" open={st === 'active' && mode === 'employee'}>
          <summary><b>🗺 خطة التنفيذ المعتمدة</b> <small>{d.followPlan.steps?.length || 0} خطوات · {d.followPlan.durationDays || 0} يومًا{d.followPlan.total ? ` · ${Number(d.followPlan.total).toLocaleString('en-US')} ر.س` : ''} — التوثيق: {d.steps} من {d.followPlan.steps?.length || 0}</small></summary>
          <PlanView plan={d.followPlan} history={d.followPlanHistory} approvedAt={d.followPlanApprovedAt} approvedBy={d.followPlanApprovedBy} />
        </details>
      )}

      {mode === 'employee' && st === 'active' && !step && !done && (
        <div className="fu-actions">
          <button type="button" className="tq-btn sm primary" onClick={() => setStep({ title: '', body: '', stepDate: today(), files: [] })}>＋ توثيق خطوة</button>
          <button type="button" className="tq-btn sm ok" onClick={() => setDone({ outcome: d.followOutcome || '', awards: d.followAwards || '', files: [] })}>🏁 إقفال المشروع وتسليمه للمدير</button>
        </div>
      )}
      {mode === 'employee' && st === 'completed' && <div className="tq-note violet">أُقفل المشروع وسُلّم للمدير مع الإثباتات — بانتظار اعتماده قصةَ نجاح.</div>}
      {mode === 'employee' && step && (
        <div className="psb-decide">
          <label htmlFor="fu-s-t">عنوان الخطوة <i>*</i> <small>— مثال: اجتماع التخطيط، تصميم النموذج الأولي، طباعة القطع، الاختبار الأول</small></label>
          <input id="fu-s-t" className="tq-in" value={step.title} maxLength={300} onChange={(e) => setStep(s => ({ ...s, title: e.target.value }))} />
          <div className="fu-two">
            <label className="fu-field"><span>تاريخ الخطوة</span><input type="date" className="tq-in" value={step.stepDate} max={today()} onChange={(e) => setStep(s => ({ ...s, stepDate: e.target.value }))} /></label>
          </div>
          <label htmlFor="fu-s-b">الملاحظات والتوثيق <small>— ما الذي تم، ومن شارك، ونسبة مشاركة صاحب المشروع، والخطوة التالية</small></label>
          <textarea id="fu-s-b" className="tq-in" rows={4} value={step.body} onChange={(e) => setStep(s => ({ ...s, body: e.target.value }))} />
          <FilePicker api={api} id={id} files={step.files} setFiles={(fn) => setStep(s => ({ ...s, files: typeof fn === 'function' ? fn(s.files) : fn }))} disabled={busy} />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm ok" disabled={busy || !step.title.trim() || (!step.body.trim() && !step.files.length)}
              onClick={() => run(() => api.post(`${BASE}/mine/${id}/entries`, { title: step.title, body: step.body, stepDate: step.stepDate, fileIds: step.files.map(f => f.fileId) }), 'وُثّقت الخطوة ووصلت للمدير')}>
              {busy ? 'جارٍ الحفظ…' : 'حفظ الخطوة'}
            </button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setStep(null)}>إلغاء</button>
          </div>
        </div>
      )}
      {mode === 'employee' && done && (
        <div className="psb-decide approved">
          <label htmlFor="fu-d-o">ملخص ما نُفّذ ونتائج المشروع <i>*</i></label>
          <textarea id="fu-d-o" className="tq-in" rows={4} value={done.outcome} onChange={(e) => setDone(s => ({ ...s, outcome: e.target.value }))} placeholder="ما الذي أُنجز، وأثر الدعم المقدم، ودور صاحب المشروع في التنفيذ…" />
          <label htmlFor="fu-d-a">الفوز والجوائز والنتائج المتميزة <small>— المسابقة، المركز، الجهة، التاريخ (إن وُجدت)</small></label>
          <textarea id="fu-d-a" className="tq-in" rows={3} value={done.awards} onChange={(e) => setDone(s => ({ ...s, awards: e.target.value }))} />
          <small className="fu-hint">أرفق <b>جميع الإثباتات والصور</b> (ملف واحد على الأقل): صور المشروع النهائي ومراحل تنفيذه، والفواتير، والشهادات وصور التكريم إن وُجدت — تظهر الصور في ملصق قصة النجاح.</small>
          <FilePicker api={api} id={id} files={done.files} setFiles={(fn) => setDone(s => ({ ...s, files: typeof fn === 'function' ? fn(s.files) : fn }))} disabled={busy} />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm ok" disabled={busy || done.outcome.trim().length < 20 || !done.files.length}
              onClick={() => run(() => api.post(`${BASE}/mine/${id}/complete`, { outcome: done.outcome, awards: done.awards, fileIds: done.files.map(f => f.fileId) }), 'سُلّم المشروع للمدير')}>
              {busy ? 'جارٍ الإرسال…' : 'إقفال وتسليم للمدير'}
            </button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setDone(null)}>إلغاء</button>
          </div>
        </div>
      )}

      {['active', 'completed', 'success', 'closed'].includes(st) && (
        <ProjectFinance api={api} mode={mode} id={id} st={st} onChanged={onChanged} />
      )}
      {['active', 'completed', 'success', 'closed'].includes(st) && (
        <ProjectHandover api={api} mode={mode} id={id} st={st} onChanged={onChanged} />
      )}

      {(d.entries.length > 0 || !['planning', 'plan_review'].includes(st)) && <>
      <h4 className="fu-sub">خطوات التنفيذ الموثّقة <span className="tq-pill outline">{d.entries.length}</span></h4>
      <Timeline api={api} entries={d.entries} fileUrl={fileUrl} fresh={fresh} canDelete={mode === 'employee' && st === 'active'} onDelete={delStep} />
      </>}
    </div>
  );
};

// ───────────────────────── Board ─────────────────────────

const WAITING = ['unassigned', 'plan_review', 'completed'];
const FollowUpBoard = ({ api, mode = 'employee', theme, onCount, hub = false }) => {
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(mode === 'manager' ? `${BASE}/admin` : `${BASE}/mine`);
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحميل المشاريع'));
      setRows([]);
    }
  }, [api, mode]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (mode !== 'manager') return;
    api.get(`${BASE}/admin/employees`).then(({ data }) => setEmployees(Array.isArray(data) ? data : [])).catch(() => {});
  }, [api, mode]);

  const counts = useMemo(() => {
    const c = { all: (rows || []).length, unread: 0 };
    (rows || []).forEach(r => { const s = stateOf(r); c[s] = (c[s] || 0) + 1; c.unread += r.unread || 0; if (r.financePending > 0) { c.finance = (c.finance || 0) + 1; c.financeReq = (c.financeReq || 0) + r.financePending; } });
    return c;
  }, [rows]);
  useEffect(() => {
    if (!rows) return;
    const waiting = WAITING.reduce((a, k) => a + (counts[k] || 0), 0) + (counts.financeReq || 0);
    // hub: what waits for the manager; «قصص النجاح» (viewing): new steps.
    onCount?.(mode === 'manager' ? (hub ? waiting : counts.unread) : (counts.active || 0) + (counts.planning || 0));
  }, [rows, counts, mode, onCount, hub]);

  const filters = hub
    ? [
      { key: 'unassigned', label: 'بانتظار الإسناد', dot: 'amber' },
      { key: 'plan_review', label: 'خطط بانتظار اعتمادي', dot: 'violet' },
      { key: 'completed', label: 'مشاريع مُسلَّمة للاعتماد', dot: 'green' },
      { key: 'finance', label: '💰 طلبات مالية بانتظار اعتمادي', dot: 'amber' },
      { key: 'planning', label: 'تُعدّ خطتها', dot: 'gray' },
      { key: 'active', label: 'قيد التنفيذ', dot: 'blue' }
    ]
    : mode === 'manager'
    ? [
      { key: 'unassigned', label: 'بانتظار الإسناد', dot: 'amber' },
      { key: 'planning', label: 'إعداد الخطة', dot: 'gray' },
      { key: 'plan_review', label: 'خطط بانتظار اعتمادي', dot: 'violet' },
      { key: 'finance', label: '💰 طلبات مالية', dot: 'amber' },
      { key: 'active', label: 'قيد التنفيذ', dot: 'blue' },
      { key: 'completed', label: 'مُسلَّمة بانتظار اعتمادي', dot: 'violet' },
      { key: 'success', label: '🏆 قصص النجاح', dot: 'green' },
      { key: 'closed', label: 'مغلقة', dot: 'gray' },
      { key: 'all', label: 'الكل' }
    ]
    : [
      { key: 'planning', label: 'إعداد خطة التنفيذ', dot: 'amber' },
      { key: 'plan_review', label: 'الخطة بانتظار الاعتماد', dot: 'violet' },
      { key: 'active', label: 'قيد التنفيذ', dot: 'blue' },
      { key: 'completed', label: 'مُسلَّمة للمدير', dot: 'violet' },
      { key: 'success', label: '🏆 قصص نجاح', dot: 'green' },
      { key: 'closed', label: 'مغلقة', dot: 'gray' },
      { key: 'all', label: 'الكل' }
    ];
  const firstBusy = hub
    ? ['plan_review', 'finance', 'completed', 'unassigned', 'active', 'planning'].find(k => counts[k]) || 'plan_review'
    : mode === 'manager'
    ? ['completed', 'plan_review', 'finance', 'unassigned', 'active', 'planning', 'success'].find(k => counts[k]) || 'success'
    : ['planning', 'active', 'plan_review', 'completed', 'success'].find(k => counts[k]) || 'all';
  const active = filter || firstBusy;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || [])
      .filter(r => active === 'all' || (active === 'finance' ? r.financePending > 0 : stateOf(r) === active))
      .filter(r => !s || [fullName(r), r.projectTitle, r.number, r.followEmployeeName, r.successTitle].some(v => String(v || '').toLowerCase().includes(s)));
  }, [rows, active, q]);

  if (!rows) return <div className="tq" data-theme={theme}><div className="tq-empty">جارٍ التحميل…</div></div>;

  const intro = hub
    ? 'بعد قبول طلب الدعم: أسند المشروع لموظف، فيُعدّ خطة التنفيذ (الخطوات والمدة والتكلفة والاحتياجات) وترفع لك للاعتماد. بعدها ينفّذ ويوثّق كل خطوة، ويرسل لك «نموذج طلب مالي» لكل ما يحتاج شراءه فتعتمده (وتطبعه للتوقيع) قبل الشراء، ويرفع الفواتير — ثم يُقفل المشروع ويسلّمه بالإثباتات والصور، فتعتمده قصةَ نجاح بملصقها أو تعيده للتعديل.'
    : mode === 'manager'
    ? 'المشاريع التي قبلتَ دعمها: أسند كل مشروع لموظف يُعدّ خطة التنفيذ وترفع لك للاعتماد، ثم ينفّذ ويوثّق كل خطوة أولًا بأول، ويرسل طلبات الشراء لاعتمادك ويرفع الفواتير، ويُقفل المشروع بالإثباتات والصور لتعتمده قصةَ نجاح — مع ملف كامل للمشروع بمراحله ومدته وتكلفته.'
    : 'المشاريع المدعومة التي أسندها إليك المدير: ابدأ بإعداد خطة التنفيذ (الخطوات والمدة الكاملة والتكلفة المادية والاحتياجات) وارفعها للمدير. بعد اعتمادها نفّذ ووثّق كل خطوة بملاحظاتها وملفاتها، وأرسل «نموذج طلب مالي» للمدير قبل شراء أي قطع أو خامات، وارفع كل فاتورة تدفعها. وعند الانتهاء أقفل المشروع وارفع الإثباتات والصور ليعتمده المدير قصةَ نجاح.';
  const poster = (r) => openSuccessPoster(api, r,
    () => api.get(mode === 'manager' ? `${BASE}/admin/${r.requestId}?peek=1` : `${BASE}/mine/${r.requestId}`).then(({ data }) => data.entries || []).catch(() => []),
    (fileId) => (mode === 'manager' ? `${BASE}/admin/files/${fileId}` : `${BASE}/mine/files/${fileId}`));

  return (
    <div className="tq psb fu" data-theme={theme} dir="rtl">
      <div className="tq-head">
        <div>
          <h2>{hub ? 'تنفيذ المشاريع المدعومة' : mode === 'manager' ? 'قصص النجاح ومتابعة المشاريع المدعومة' : 'متابعة المشاريع المدعومة'}</h2>
          <p>{intro}</p>
        </div>
      </div>
      {openId ? (
        <Detail api={api} mode={mode} id={openId} employees={employees} onBack={() => setOpenId(null)} onChanged={load} />
      ) : (
        <>
          <div className="tq-sum" role="tablist" aria-label="حالة المتابعة">
            {filters.map(f => (
              <button type="button" key={f.key} role="tab" aria-selected={active === f.key} className={active === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
                {f.dot && <i className={`tq-dot-${f.dot}`} />}{f.label} <b>{counts[f.key] || 0}</b>
              </button>
            ))}
            <input className="tq-in" style={{ marginInlineStart: 'auto', minWidth: 200 }} placeholder="بحث…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في المشاريع" />
          </div>
          {active === 'success' ? (
            shown.length ? <div className="fu-stories">{shown.map(r => <StoryCard key={r.requestId} r={r} onOpen={(x) => setOpenId(x.requestId)} onPoster={poster} />)}</div>
              : <div className="tq-empty">لا توجد قصص نجاح بعد — تُعتمد بعد أن يوثّق المسؤول نتائج المشروع والجوائز</div>
          ) : shown.length ? (
            <div className="tq-list">
              {shown.map(r => {
                const st = stateOf(r);
                return (
                  <article key={r.requestId} className={`tq-card psb-card fu-card is-${st}`}>
                    <div className="tq-card-top">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <h4>{r.projectTitle || fullName(r)}</h4>
                        <div className="tq-meta">
                          <span className="psb-no" dir="ltr">{r.number}</span>
                          {r.source === 'consultation' && <span className="tq-pill violet">💡 من استشارة {r.sourceRef || ''}</span>}
                          <span>👤 <b>{fullName(r)}</b></span>
                          {mode === 'manager' && <span>🧭 {r.followEmployeeName || 'لم يُسند بعد'}</span>}
                          <span>🪜 {r.steps} {r.steps === 1 ? 'خطوة' : 'خطوات'}</span>
                          {r.last && <span>آخر تحديث: {fmt(r.last.at)}</span>}
                        </div>
                      </div>
                      <div className="fu-pills">
                        {mode === 'manager' && r.unread > 0 && <span className="tq-pill red">{r.unread} جديدة</span>}
                        {r.financePending > 0 && <span className="tq-pill amber">💰 {r.financePending === 1 ? 'طلب مالي' : `${r.financePending} طلبات مالية`} {mode === 'manager' ? 'بانتظار اعتمادك' : 'بانتظار المدير'}</span>}
                        {r.handover?.status === 'signed' && <span className="tq-pill green" title={`نموذج الاستلام ${r.handover.number}`}>✍ استلمه المستفيد</span>}
                        <span className={`tq-pill ${STATUS[st].tone}`}>{STATUS[st].text}</span>
                      </div>
                    </div>
                    {mode === 'employee' && r.followReturnNote && st === 'active' && <div className="tq-note amber">أعاد المدير المشروع لاستكمال التسليم: {r.followReturnNote}</div>}
                    {mode === 'employee' && r.followPlanNote && st === 'planning' && <div className="tq-note amber">أعاد المدير الخطة للتعديل: {r.followPlanNote}</div>}
                    {r.followPlan?.version > 0 && st !== 'planning' && <div className="fu-plan-mini">🗺 {r.followPlan.steps?.length || 0} خطوات · {r.followPlan.durationDays || 0} يومًا{r.followPlan.total ? ` · ${Number(r.followPlan.total).toLocaleString('en-US')} ر.س` : ''}{(r.financeApproved > 0 || r.financeSpent > 0) ? ` · 💰 المعتمد ${Number(r.financeApproved || 0).toLocaleString('en-US')} · المصروف ${Number(r.financeSpent || 0).toLocaleString('en-US')} ر.س` : ''}</div>}
                    <div className="tq-actions">
                      <button type="button" className={`tq-btn sm ${st === 'unassigned' || st === 'completed' ? 'primary' : ''}`} onClick={() => setOpenId(r.requestId)}>
                        {mode === 'manager'
                          ? (st === 'unassigned' ? 'إسناد لموظف' : st === 'plan_review' ? 'مراجعة الخطة' : st === 'completed' ? 'مراجعة التسليم' : r.financePending > 0 ? '💰 مراجعة الطلب المالي' : 'فتح المتابعة')
                          : (st === 'planning' ? 'إعداد الخطة' : st === 'active' ? 'فتح وتوثيق' : 'فتح')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="tq-empty">{mode === 'employee' && !rows.length ? 'لم يُسند إليك أي مشروع للمتابعة' : 'لا توجد مشاريع هنا'}</div>
          )}
        </>
      )}
    </div>
  );
};

export default FollowUpBoard;
