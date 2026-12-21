import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import '../Tasks/Tasks.css';
import './SupportReviewBoard.css';
import './FollowUpBoard.css';

/**
 * متابعة المشاريع المدعومة وقصص النجاح.
 *
 *   mode="employee" — «متابعة المشاريع» in the employee dashboard: the
 *     accepted projects the manager assigned to me. I document every step
 *     (notes + files) and, at the end, the outcome — wins and awards.
 *   mode="manager"  — «قصص النجاح» in the manager dashboard: assign accepted
 *     projects to a staff member, follow each step as it comes in, approve
 *     the documented outcome as a success story (or ask for more / close).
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
  active: { tone: 'blue', text: 'قيد المتابعة' },
  completed: { tone: 'violet', text: 'بانتظار اعتماد المدير' },
  success: { tone: 'green', text: '🏆 قصة نجاح' },
  closed: { tone: 'gray', text: 'مغلقة' }
};
const stateOf = (r) => (r.followEmployeeId ? (r.followStatus || 'active') : 'unassigned');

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
const FilePicker = ({ api, id, files, setFiles, disabled }) => {
  const [busy, setBusy] = useState(0);
  const pick = async (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of list) {
      if (file.size > 25 * 1048576) { toast.error(`«${file.name}» أكبر من 25 MB`); continue; }
      setBusy(n => n + 1);
      try {
        const { data } = await api.post(`${BASE}/mine/${id}/files`, file, {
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
        📎 إرفاق ملفات
        <input type="file" multiple hidden disabled={disabled} onChange={pick} />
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

const Timeline = ({ api, entries, fileUrl, canDelete, onDelete, fresh = [] }) => {
  if (!entries.length) return <div className="tq-empty">لا توجد خطوات موثّقة بعد</div>;
  return (
    <ol className="fu-timeline">
      {entries.map((e, i) => (
        <li key={e.entryId} className={`fu-entry ${e.kind === 'result' ? 'is-result' : ''} ${fresh.includes(e.entryId) ? 'is-new' : ''}`}>
          <span className="fu-dot" aria-hidden="true">{e.kind === 'result' ? '🏆' : i + 1}</span>
          <div className="fu-entry-body">
            <div className="fu-entry-head">
              <b>{e.title}</b>
              {fresh.includes(e.entryId) && <span className="tq-pill red">جديد</span>}
              <small>{e.stepDate ? `${fmt(e.stepDate)} · ` : ''}وُثّقت {fmtT(e.createdAt)}{e.authorName ? ` — ${e.authorName}` : ''}</small>
            </div>
            {e.body && <p className="fu-text">{e.body}</p>}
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

const StoryCard = ({ r, onOpen }) => (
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
    <button type="button" className="tq-btn sm" onClick={() => onOpen(r)}>القصة كاملة والتوثيق</button>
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
  const [ask, setAsk] = useState(null);         // { kind: 'return' | 'close', note }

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
        {st === 'success' && <button type="button" className="tq-btn sm" onClick={() => printStory(d, d.entries)}>🖨️ طباعة القصة</button>}
      </div>
      <h3 className="fu-title">{d.projectTitle || fullName(d)} <span className="psb-no" dir="ltr">{d.number}</span></h3>

      <ProjectInfo r={d} api={api} requestFiles={d.requestFiles} mode={mode} />

      {d.followNote && <div className="tq-note blue"><b>ملاحظة المدير عند الإسناد{d.followAssignedBy ? ` (${d.followAssignedBy})` : ''}: </b>{d.followNote}</div>}
      {d.followReturnNote && st === 'active' && <div className="tq-note amber"><b>طلب المدير استكمال التوثيق: </b>{d.followReturnNote}</div>}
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
          {(st === 'unassigned' || st === 'active' || st === 'completed') && !assign && (
            <button type="button" className={`tq-btn sm ${st === 'unassigned' ? 'primary' : ''}`} onClick={() => setAssign({ employeeId: d.followEmployeeId || '', note: d.followNote || '' })}>
              {st === 'unassigned' ? '🧭 إسناد المتابعة لمسؤول' : '↺ تغيير المسؤول'}
            </button>
          )}
          {st === 'completed' && !story && <button type="button" className="tq-btn sm ok" onClick={() => setStory(storyDraft())}>🏆 اعتماد قصة نجاح</button>}
          {st === 'success' && !story && <button type="button" className="tq-btn sm" onClick={() => setStory(storyDraft())}>✎ تعديل القصة</button>}
          {st === 'completed' && !ask && <button type="button" className="tq-btn sm" onClick={() => setAsk({ kind: 'return', note: '' })}>↩ طلب استكمال التوثيق</button>}
          {(st === 'active' || st === 'completed') && !ask && <button type="button" className="tq-btn sm danger" onClick={() => setAsk({ kind: 'close', note: '' })}>إغلاق المتابعة</button>}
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
        <div className={`psb-decide ${ask.kind === 'close' ? 'rejected' : ''}`}>
          <label htmlFor="fu-ask">{ask.kind === 'close' ? 'سبب إغلاق المتابعة دون قصة نجاح' : 'ما المطلوب استكماله في التوثيق'} <i>*</i></label>
          <textarea id="fu-ask" className="tq-in" rows={3} value={ask.note} onChange={(e) => setAsk(a => ({ ...a, note: e.target.value }))} autoFocus />
          <div className="tq-actions">
            <button type="button" className={`tq-btn sm ${ask.kind === 'close' ? 'danger' : 'blue'}`} disabled={busy || !ask.note.trim()} onClick={() => run(() => api.post(`${BASE}/admin/${id}/${ask.kind}`, { note: ask.note }), 'تم')}>{busy ? 'جارٍ الحفظ…' : ask.kind === 'close' ? 'إغلاق المتابعة' : 'إعادة للمسؤول'}</button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setAsk(null)}>إلغاء</button>
          </div>
        </div>
      )}

      {/* ── Employee actions ── */}
      {mode === 'employee' && st === 'active' && !step && !done && (
        <div className="fu-actions">
          <button type="button" className="tq-btn sm primary" onClick={() => setStep({ title: '', body: '', stepDate: today(), files: [] })}>＋ توثيق خطوة</button>
          <button type="button" className="tq-btn sm ok" onClick={() => setDone({ outcome: d.followOutcome || '', awards: d.followAwards || '', files: [] })}>🏁 انتهى المشروع — توثيق النتائج والجوائز</button>
        </div>
      )}
      {mode === 'employee' && st === 'completed' && <div className="tq-note violet">وُثّقت النتائج وأُرسلت للمدير — بانتظار اعتمادها قصةَ نجاح.</div>}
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
          <label htmlFor="fu-d-o">ملخص نتائج المشروع وما تحقق <i>*</i></label>
          <textarea id="fu-d-o" className="tq-in" rows={4} value={done.outcome} onChange={(e) => setDone(s => ({ ...s, outcome: e.target.value }))} placeholder="ما الذي أُنجز، وأثر الدعم المقدم، ودور صاحب المشروع في التنفيذ…" />
          <label htmlFor="fu-d-a">الفوز والجوائز والنتائج المتميزة <small>— المسابقة، المركز، الجهة، التاريخ (إن وُجدت)</small></label>
          <textarea id="fu-d-a" className="tq-in" rows={3} value={done.awards} onChange={(e) => setDone(s => ({ ...s, awards: e.target.value }))} />
          <small className="fu-hint">أرفق ما يوثّق الفوز والجوائز: الشهادات، صور التكريم، الخطابات، الروابط المحفوظة كملف.</small>
          <FilePicker api={api} id={id} files={done.files} setFiles={(fn) => setDone(s => ({ ...s, files: typeof fn === 'function' ? fn(s.files) : fn }))} disabled={busy} />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm ok" disabled={busy || done.outcome.trim().length < 20}
              onClick={() => run(() => api.post(`${BASE}/mine/${id}/complete`, { outcome: done.outcome, awards: done.awards, fileIds: done.files.map(f => f.fileId) }), 'أُرسل التوثيق للمدير')}>
              {busy ? 'جارٍ الإرسال…' : 'إرسال التوثيق للمدير'}
            </button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setDone(null)}>إلغاء</button>
          </div>
        </div>
      )}

      <h4 className="fu-sub">خطوات التنفيذ الموثّقة <span className="tq-pill outline">{d.entries.length}</span></h4>
      <Timeline api={api} entries={d.entries} fileUrl={fileUrl} fresh={fresh} canDelete={mode === 'employee' && st === 'active'} onDelete={delStep} />
    </div>
  );
};

// ───────────────────────── Board ─────────────────────────

const FollowUpBoard = ({ api, mode = 'employee', theme, onCount }) => {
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
    (rows || []).forEach(r => { const s = stateOf(r); c[s] = (c[s] || 0) + 1; c.unread += r.unread || 0; });
    return c;
  }, [rows]);
  useEffect(() => {
    if (!rows) return;
    onCount?.(mode === 'manager' ? (counts.unassigned || 0) + (counts.completed || 0) + counts.unread : (counts.active || 0));
  }, [rows, counts, mode, onCount]);

  const filters = mode === 'manager'
    ? [
      { key: 'unassigned', label: 'بانتظار الإسناد', dot: 'amber' },
      { key: 'active', label: 'قيد المتابعة', dot: 'blue' },
      { key: 'completed', label: 'بانتظار اعتمادي', dot: 'violet' },
      { key: 'success', label: '🏆 قصص النجاح', dot: 'green' },
      { key: 'closed', label: 'مغلقة', dot: 'gray' },
      { key: 'all', label: 'الكل' }
    ]
    : [
      { key: 'active', label: 'قيد المتابعة', dot: 'blue' },
      { key: 'completed', label: 'بانتظار اعتماد المدير', dot: 'violet' },
      { key: 'success', label: '🏆 قصص نجاح', dot: 'green' },
      { key: 'closed', label: 'مغلقة', dot: 'gray' },
      { key: 'all', label: 'الكل' }
    ];
  const firstBusy = mode === 'manager'
    ? ['completed', 'unassigned', 'active', 'success'].find(k => counts[k]) || 'success'
    : ['active', 'completed', 'success'].find(k => counts[k]) || 'all';
  const active = filter || firstBusy;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || [])
      .filter(r => active === 'all' || stateOf(r) === active)
      .filter(r => !s || [fullName(r), r.projectTitle, r.number, r.followEmployeeName, r.successTitle].some(v => String(v || '').toLowerCase().includes(s)));
  }, [rows, active, q]);

  if (!rows) return <div className="tq" data-theme={theme}><div className="tq-empty">جارٍ التحميل…</div></div>;

  const intro = mode === 'manager'
    ? 'المشاريع التي قبلتَ دعمها: أسند كل مشروع لمسؤول القسم ليتابع تنفيذه ويشرف عليه، وتصلك كل خطوة يوثّقها أولًا بأول. وعند الفوز أو تحقيق نتائج متميزة يوثّقها المسؤول بملفاتها، فتعتمدها قصةَ نجاح.'
    : 'المشاريع المدعومة التي أسندها إليك المدير: تابع خطوات التنفيذ وأشرف عليها، ووثّق كل خطوة بملاحظاتها وملفاتها — تصل للمدير أولًا بأول. وعند انتهاء المشروع وثّق النتائج والفوز والجوائز ليعتمدها المدير قصةَ نجاح.';

  return (
    <div className="tq psb fu" data-theme={theme} dir="rtl">
      <div className="tq-head">
        <div>
          <h2>{mode === 'manager' ? 'قصص النجاح ومتابعة المشاريع المدعومة' : 'متابعة المشاريع المدعومة'}</h2>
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
            shown.length ? <div className="fu-stories">{shown.map(r => <StoryCard key={r.requestId} r={r} onOpen={(x) => setOpenId(x.requestId)} />)}</div>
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
                          <span>👤 <b>{fullName(r)}</b></span>
                          {mode === 'manager' && <span>🧭 {r.followEmployeeName || 'لم يُسند بعد'}</span>}
                          <span>🪜 {r.steps} {r.steps === 1 ? 'خطوة' : 'خطوات'}</span>
                          {r.last && <span>آخر تحديث: {fmt(r.last.at)}</span>}
                        </div>
                      </div>
                      <div className="fu-pills">
                        {mode === 'manager' && r.unread > 0 && <span className="tq-pill red">{r.unread} جديدة</span>}
                        <span className={`tq-pill ${STATUS[st].tone}`}>{STATUS[st].text}</span>
                      </div>
                    </div>
                    {mode === 'employee' && r.followReturnNote && st === 'active' && <div className="tq-note amber">طلب المدير استكمال التوثيق: {r.followReturnNote}</div>}
                    <div className="tq-actions">
                      <button type="button" className={`tq-btn sm ${st === 'unassigned' || st === 'completed' ? 'primary' : ''}`} onClick={() => setOpenId(r.requestId)}>
                        {mode === 'manager' ? (st === 'unassigned' ? 'إسناد المتابعة' : st === 'completed' ? 'مراجعة النتائج' : 'فتح المتابعة') : 'فتح وتوثيق'}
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
