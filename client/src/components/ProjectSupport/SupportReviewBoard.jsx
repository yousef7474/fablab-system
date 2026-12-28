import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import '../Tasks/Tasks.css';
import './SupportReviewBoard.css';
import { QuotaLine, QuotaPanel } from './SupportQuota';

/**
 * طلبات دعم المشاريع — the review board. Requests sent with the
 * registration code are priority and sit in their own section.
 *
 * With a consultation engineer set (استشارات براءات الاختراع) the flow is:
 *   1. the engineer accepts / rejects with notes → emailed to the requester
 *   2. the manager confirms it (a confirmed acceptance sends the final
 *      approval email) or reverses it with a reply (emailed)
 * The project manager follows the requests (view only). Without an
 * engineer, any reviewer decides directly as before.
 *
 *   manager:  GET /project-support, POST …/:id/confirm | …/:id/admin-respond
 *   pm:       GET /project-support/pm/requests, POST …/:id/respond
 *   engineer: GET /project-support/engineer/requests, POST …/:id/respond
 */
const ROUTES = {
  manager: {
    flow: '/project-support/flow',
    list: '/project-support',
    one: (id) => `/project-support/${id}`,
    file: (id, i) => `/project-support/${id}/files/${i}`,
    decide: (id) => `/project-support/${id}/admin-respond`,
    confirm: (id) => `/project-support/${id}/confirm`
  },
  pm: {
    flow: '/project-support/pm/flow',
    list: '/project-support/pm/requests',
    one: (id) => `/project-support/pm/requests/${id}`,
    file: (id, i) => `/project-support/pm/requests/${id}/files/${i}`,
    decide: (id) => `/project-support/pm/requests/${id}/respond`
  },
  engineer: {
    flow: '/project-support/engineer/flow',
    list: '/project-support/engineer/requests',
    one: (id) => `/project-support/engineer/requests/${id}`,
    file: (id, i) => `/project-support/engineer/requests/${id}/files/${i}`,
    decide: (id) => `/project-support/engineer/requests/${id}/respond`
  }
};

const SUPPORT = { funding: '💰 دعم مالي', tech: '🛠 دعم فني', materials: '📦 مواد وأدوات', mentorship: '👨‍🏫 إرشاد وتوجيه', other: '🎯 أخرى' };
const typesOf = (r) => (Array.isArray(r?.supportTypes) ? r.supportTypes : r?.supportType ? [r.supportType] : []);
const ROLE = { manager: 'المدير', pm: 'إدارة المشاريع', admin: 'الإدارة' };
const OPEN = ['draft', 'pending'];
// The request's stage: 'engineer' (waiting for the engineer), 'review'
// (waiting for the manager's confirmation), 'open' (no engineer: waiting
// for anyone), 'approved' | 'rejected'.
const stageOf = (r, engineer) => {
  if (r.approvalStatus === 'review') return 'review';
  if (OPEN.includes(r.approvalStatus)) return engineer ? 'engineer' : 'open';
  return r.approvalStatus;
};
const reqNo = (n) => (n == null ? '—' : `PSR-${String(n).padStart(3, '0')}`);
const fmt = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
};
const bytes = (n) => { const b = Number(n) || 0; return b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`; };
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const Pill = ({ tone, children, title }) => <span className={`tq-pill ${tone}`} title={title}>{children}</span>;
const decisionWord = (d) => (d === 'approved' ? 'القبول' : 'الرفض');

const statusPill = (stage, mode, engineer) => ({
  engineer: { tone: 'amber', text: mode === 'engineer' ? '⏳ بانتظار مراجعتك' : `⏳ عند ${engineer?.name || 'المهندس'}` },
  review: { tone: 'blue', text: mode === 'manager' ? '🕓 بانتظار تأكيدك' : '🕓 بانتظار تأكيد المدير' },
  open: { tone: 'amber', text: '⏳ بانتظار القرار' },
  approved: { tone: 'green', text: '✓ مقبول' },
  rejected: { tone: 'red', text: '✕ مرفوض' }
}[stage] || { tone: 'amber', text: '⏳' });

// One request: summary row, details on open, decision with notes.
// After the manager accepts a project he assigns its follow-up to a staff
// member (متابعة المشاريع → قصص النجاح). The employee list is loaded once.
let employeesOnce = null;
const AssignFollow = ({ r, api, onDone, onCancel }) => {
  const [list, setList] = useState([]);
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    employeesOnce = employeesOnce || api.get('/project-followups/admin/employees').then(({ data }) => (Array.isArray(data) ? data : [])).catch(() => { employeesOnce = null; return []; });
    employeesOnce.then(setList);
  }, [api]);
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/project-followups/admin/${r.requestId}/assign`, { employeeId: pick, note: note.trim() });
      toast.success(data.messageAr || 'أُسند المشروع');
      onDone({ requestId: r.requestId, followEmployeeId: data.followEmployeeId, followEmployeeName: data.followEmployeeName, followStatus: data.followStatus });
    } catch (err) { toast.error(errText(err, 'تعذّر إسناد المشروع')); }
    setBusy(false);
  };
  return (
    <div className="psb-decide approved">
      <label htmlFor={`psb-f-${r.requestId}`}>🧭 إسناد متابعة المشروع لمسؤول القسم <small>— يتابع التنفيذ ويوثّق كل خطوة من لوحة الموظف، وتصلك الخطوات في «قصص النجاح»</small></label>
      <select id={`psb-f-${r.requestId}`} value={pick} onChange={(e) => setPick(e.target.value)}>
        <option value="">اختر الموظف المسؤول…</option>
        {list.map(e => <option key={e.employeeId} value={e.employeeId}>{e.name}{e.section ? ` — ${e.section}` : ''}</option>)}
      </select>
      <textarea className="tq-in" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة للمسؤول (اختياري)" />
      <div className="tq-actions">
        <button type="button" className="tq-btn sm ok" disabled={busy || !pick} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'إسناد'}</button>
        <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>لاحقًا</button>
      </div>
    </div>
  );
};

// deciding = { decision, via: 'engineer' | 'confirm' | 'decide' }
const RequestCard = ({ r, api, routes, mode, engineer, onDecided, assignNow = false, onAssignDone }) => {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(null);
  const [deciding, setDeciding] = useState(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const askAssign = assigning || assignNow;
  const stage = stageOf(r, engineer);
  const pill = statusPill(stage, mode, engineer);
  const name = `${r.firstName || ''} ${r.lastName || ''}`.trim();
  const final = stage === 'approved' || stage === 'rejected';
  // Turned into a project by the engineer after a patent consultation.
  const fromConsult = r.source === 'consultation';

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !full) {
      try { const { data } = await api.get(routes.one(r.requestId)); setFull(data); } catch (err) { toast.error(errText(err, 'تعذّر تحميل الطلب')); }
    }
  };
  const download = async (f) => {
    try {
      const { data } = await api.get(routes.file(r.requestId, f.index));
      const raw = atob(data.fileData);
      const arr = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i += 1) arr[i] = raw.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = data.fileName || `file.${data.fileType || 'bin'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 500);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تنزيل الملف'));
    }
  };
  const start = (decision, via) => {
    setDeciding({ decision, via });
    setNotes(via === 'engineer' && stage === 'review' && decision === r.engineerDecision ? (r.engineerResponse || '') : '');
    if (!open) toggle();
  };
  // A confirmation of the engineer's decision needs no notes; everything
  // else (his decision, a reversal, a direct decision) is emailed.
  const reversing = deciding?.via === 'confirm' && deciding.decision !== r.engineerDecision;
  const notesRequired = deciding && !(deciding.via === 'confirm' && !reversing);
  const send = async () => {
    if (notesRequired && !notes.trim()) { toast.error('اكتب الملاحظات — تصل لمقدم الطلب بالبريد'); return; }
    setBusy(true);
    try {
      const url = deciding.via === 'confirm' ? routes.confirm(r.requestId) : routes.decide(r.requestId);
      const { data } = await api.post(url, { decision: deciding.decision, response: notes.trim() });
      toast.success(data.messageAr || (deciding.decision === 'approved' ? 'قُبل الطلب' : 'رُفض الطلب'));
      setDeciding(null);
      // Accepted for good → the board keeps the card in view and asks who follows it.
      onDecided(data.row, mode === 'manager' && data.row?.approvalStatus === 'approved' && !data.row.followEmployeeId);
    } catch (err) {
      toast.error(errText(err, 'تعذّر حفظ القرار'));
    } finally {
      setBusy(false);
    }
  };

  const decideLabel = () => {
    if (!deciding) return '';
    if (deciding.via === 'confirm') {
      return reversing ? `ردك لمقدم الطلب — تغيّر القرار إلى ${decisionWord(deciding.decision)}` : 'ملاحظة للمستفيد (اختياري)';
    }
    return deciding.decision === 'approved' ? 'ملاحظات القبول' : 'سبب الرفض والملاحظات';
  };
  const decideHint = () => {
    if (!deciding) return '';
    if (deciding.via === 'engineer') return deciding.decision === 'approved' ? '— تصل لمقدم الطلب بالبريد مع إبلاغه أن الطلب أُحيل للإدارة للاعتماد النهائي' : '— تصل لمقدم الطلب بالبريد، ثم يؤكد المدير القرار';
    if (deciding.via === 'confirm') {
      if (reversing) return '— يصل لمقدم الطلب بالبريد';
      return deciding.decision === 'approved' ? '— تُرفق في بريد الاعتماد النهائي' : '— أُبلغ مقدم الطلب بسبب الرفض سابقًا، فلا يُرسل بريد آخر';
    }
    return '— تصل لمقدم الطلب بالبريد';
  };
  const confirmText = () => {
    if (!deciding) return '';
    if (deciding.via === 'confirm') return reversing ? `↺ تغيير إلى ${decisionWord(deciding.decision)} وإرسال الرد` : `✓ تأكيد ${decisionWord(deciding.decision)}`;
    return deciding.decision === 'approved' ? '✓ تأكيد القبول' : '✕ تأكيد الرفض';
  };

  // Which buttons this reviewer has on this request.
  const actions = [];
  if (mode === 'engineer') {
    if (stage === 'engineer') {
      actions.push({ key: 'a', cls: 'ok', text: '✓ قبول', on: () => start('approved', 'engineer') });
      actions.push({ key: 'r', cls: 'danger', text: '✕ رفض', on: () => start('rejected', 'engineer') });
    } else if (stage === 'review' && !fromConsult) {
      const other = r.engineerDecision === 'approved' ? 'rejected' : 'approved';
      actions.push({ key: 'c', cls: '', text: `↺ تغيير قراري إلى ${other === 'approved' ? 'قبول' : 'رفض'}`, on: () => start(other, 'engineer') });
    }
  } else if (mode === 'manager') {
    if (stage === 'review') {
      const same = r.engineerDecision;
      const other = same === 'approved' ? 'rejected' : 'approved';
      actions.push({ key: 's', cls: same === 'approved' ? 'ok' : 'danger', text: `✓ تأكيد ${decisionWord(same)}`, on: () => start(same, 'confirm') });
      actions.push({ key: 'o', cls: 'ghost', text: `قرار مخالف: ${other === 'approved' ? 'قبول' : 'رفض'}`, on: () => start(other, 'confirm') });
    } else if (stage === 'open') {
      actions.push({ key: 'a', cls: 'ok', text: '✓ قبول', on: () => start('approved', 'decide') });
      actions.push({ key: 'r', cls: 'danger', text: '✕ رفض', on: () => start('rejected', 'decide') });
    } else if (final) {
      actions.push({ key: 'x', cls: '', text: `↺ تغيير القرار إلى ${r.approvalStatus === 'approved' ? 'رفض' : 'قبول'}`, on: () => start(r.approvalStatus === 'approved' ? 'rejected' : 'approved', 'decide') });
    }
  }
  // The project manager follows the requests only — the final decision is
  // the manager's.

  return (
    <article className={`tq-card psb-card ${r.withCode ? 'is-code' : ''} ${actions.length && !final ? 'is-open' : ''}`}>
      <div className="tq-card-top">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h4>{r.projectTitle || name || '—'}</h4>
          <div className="tq-meta">
            <span className="psb-no" dir="ltr">{reqNo(r.requestNumber)}</span>
            <span>👤 <b>{name}</b></span>
            <span>📅 {fmt(r.createdAt)}</span>
            {r.fileCount > 0 && <span>📎 {r.fileCount === 1 ? 'ملف واحد' : r.fileCount === 2 ? 'ملفان' : `${r.fileCount} ملفات`}</span>}
          </div>
          {typesOf(r).length > 0 && <div className="psb-types">{typesOf(r).map(t => <span key={t}>{SUPPORT[t] || t}</span>)}</div>}
        </div>
        <div className="tq-badges">
          {r.withCode && <Pill tone="amber" title="قُدّم برمز التسجيل">🔑 برمز — أولوية</Pill>}
          {fromConsult && <Pill tone="violet" title="حوّلها مهندس الاستشارات بعد الاستشارة">💡 من استشارة {r.sourceRef || ''}</Pill>}
          <Pill tone={pill.tone}>{pill.text}</Pill>
        </div>
      </div>

      {r.engineerDecision && (
        <div className={`tq-note ${r.engineerDecision === 'approved' ? 'green' : 'red'} psb-eng`}>
          <b>{fromConsult ? `💡 حوّلها ${r.engineerName || 'المهندس'} إلى التنفيذ بعد الاستشارة ${r.sourceRef || ''}` : `${r.engineerDecision === 'approved' ? '✓ قبله' : '✕ رفضه'} ${r.engineerName || 'المهندس'}`}{r.engineerDecidedAt ? ` — ${fmt(r.engineerDecidedAt)}` : ''}: </b>
          {r.engineerResponse || '—'}
          <small className="psb-sent">{fromConsult ? '✉️ لم يُرسل شيء للمستفيد بعد — يصله بريد الاعتماد عند تأكيدك' : r.engineerEmailAt ? `✉️ أُبلغ مقدم الطلب ${fmt(r.engineerEmailAt)}` : '✉️ لم يُرسل البريد (لا يوجد بريد صالح أو تعذّر الإرسال)'}</small>
        </div>
      )}
      {final && (
        <div className={`tq-note ${r.approvalStatus === 'rejected' ? 'red' : 'green'}`}>
          <b>
            {r.engineerDecision
              ? (r.approvalStatus === r.engineerDecision ? `✓ أكّده ${r.managerName || 'المدير'}` : `↺ غيّره ${r.managerName || 'المدير'} إلى ${decisionWord(r.approvalStatus)}`)
              : `${r.approvalStatus === 'approved' ? '✓ قبله' : '✕ رفضه'} ${r.managerName || ROLE[r.decidedByRole] || ''}${r.decidedByRole ? ` (${ROLE[r.decidedByRole]})` : ''}`}
            {r.approvedAt || r.rejectedAt ? ` — ${fmt(r.approvedAt || r.rejectedAt)}` : ''}{r.managerResponse ? ': ' : ''}
          </b>
          {r.managerResponse || (r.engineerDecision ? '' : '—')}
        </div>
      )}
      {stage === 'engineer' && mode !== 'engineer' && (
        <div className="tq-note amber">⏳ يراجعه {engineer?.name} أولًا — يصل قراره لمقدم الطلب، ثم يُحال للمدير للتأكيد.</div>
      )}

      {open && (
        <div className="psb-detail">
          {!full ? <div className="tq-empty">جارٍ التحميل…</div> : (
            <>
              <dl className="psb-info">
                <div><dt>رقم الهوية</dt><dd dir="ltr">{full.nationalId}</dd></div>
                <div><dt>الجوال</dt><dd dir="ltr"><a href={`tel:${full.phoneNumber}`}>{full.phoneNumber}</a></dd></div>
                <div><dt>البريد</dt><dd dir="ltr"><a href={`mailto:${full.email}`}>{full.email}</a></dd></div>
                {full.city && <div><dt>المدينة</dt><dd>{full.city}</dd></div>}
                {full.age && <div><dt>العمر</dt><dd>{full.age}</dd></div>}
                {full.nationality && <div><dt>الجنسية</dt><dd>{full.nationality}</dd></div>}
                <div><dt>شرط المشاركة</dt><dd>{full.participationAck ? '✓ تعهّد بتنفيذ 60–70% من العمل بنفسه' : full.source === 'consultation' ? '— يُتفق عليه مع المستفيد (محوّل من استشارة)' : '— (قُدّم قبل اعتماد الشرط)'}</dd></div>
              </dl>
              <QuotaLine api={api} quota={full.quota} nationalId={full.nationalId} canEdit={mode === 'manager'} onChanged={(q) => setFull(f => ({ ...f, quota: q }))} />
              <div className="tq-lbl">وصف الطلب</div>
              <p className="tq-desc psb-desc">{full.description}</p>
              {full.files?.length > 0 && (
                <>
                  <div className="tq-lbl">المرفقات</div>
                  <div className="psb-files">
                    {full.files.map(f => (
                      <button type="button" key={f.index} className="psb-file" onClick={() => download(f)} title="تنزيل">
                        <span>⬇</span><b>{f.fileName}</b><small dir="ltr">{bytes(f.fileSize)}</small>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {deciding && (
        <div className={`psb-decide ${deciding.decision}`}>
          <label htmlFor={`psb-n-${r.requestId}`}>{decideLabel()} {notesRequired && <i>*</i>} <small>{decideHint()}</small></label>
          <textarea id={`psb-n-${r.requestId}`} className="tq-in" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} autoFocus
            placeholder={deciding.decision === 'approved' ? 'مثال: الفكرة أصيلة وقابلة للتنفيذ — سنتواصل معك لتحديد الاجتماع الأول' : 'مثال: المشروع خارج نطاق الدعم الحالي، ونقترح…'} />
          <div className="tq-actions">
            <button type="button" className={`tq-btn sm ${deciding.decision === 'approved' ? 'ok' : 'danger'}`} disabled={busy || (notesRequired && !notes.trim())} onClick={send}>
              {busy ? 'جارٍ الحفظ…' : confirmText()}
            </button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setDeciding(null)}>إلغاء</button>
          </div>
        </div>
      )}

      {r.approvalStatus === 'approved' && r.followEmployeeName && (
        <div className="tq-note psb-eng">🧭 يتابعه {r.followEmployeeName}{mode === 'manager' ? ' — تابع خطواته من «قصص النجاح»' : ''}</div>
      )}
      {mode === 'manager' && askAssign && (
        <AssignFollow r={r} api={api} onCancel={() => { setAssigning(false); onAssignDone?.(r.requestId); }} onDone={(row) => { setAssigning(false); onDecided(row); onAssignDone?.(r.requestId); }} />
      )}

      {!deciding && (
        <div className="tq-actions">
          {actions.map(a => <button type="button" key={a.key} className={`tq-btn sm ${a.cls}`} onClick={a.on}>{a.text}</button>)}
          {mode === 'manager' && r.approvalStatus === 'approved' && !r.followEmployeeId && !askAssign && (
            <button type="button" className="tq-btn sm primary" onClick={() => setAssigning(true)}>🧭 إسناد المتابعة</button>
          )}
          <span className="tq-sp" />
          <button type="button" className="tq-link" onClick={toggle}>{open ? 'إخفاء التفاصيل' : 'التفاصيل والمرفقات'}</button>
        </div>
      )}
    </article>
  );
};

const SupportReviewBoard = ({ api, mode = 'manager', theme, onCount, embedded = false }) => {
  const routes = ROUTES[mode];
  const [rows, setRows] = useState(null);
  const [flow, setFlow] = useState(undefined); // { engineer } once loaded
  const [filter, setFilter] = useState(null);
  const [q, setQ] = useState('');
  // Requests the manager just accepted: kept in view (whatever the filter)
  // until he assigns their follow-up or chooses «لاحقًا».
  const [pinned, setPinned] = useState([]);

  const load = useCallback(async () => {
    try {
      const [{ data }, f] = await Promise.all([api.get(routes.list), api.get(routes.flow).then(x => x.data).catch(() => ({ engineer: null }))]);
      setRows(Array.isArray(data) ? data : []);
      setFlow(f || { engineer: null });
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحميل الطلبات'));
      setRows([]);
      setFlow({ engineer: null });
    }
  }, [api, routes]);
  useEffect(() => { load(); }, [load]);
  const engineer = flow?.engineer || null;

  const filters = useMemo(() => (engineer
    ? [
      { key: 'engineer', label: mode === 'engineer' ? 'بانتظار مراجعتي' : `عند ${engineer.name}`, dot: 'amber' },
      { key: 'review', label: mode === 'manager' ? 'بانتظار تأكيدي' : 'بانتظار تأكيد المدير', dot: 'blue' },
      { key: 'approved', label: 'مقبولة', dot: 'green' },
      { key: 'rejected', label: 'مرفوضة', dot: 'red' },
      { key: 'all', label: 'الكل' }
    ]
    : [
      { key: 'open', label: 'بانتظار القرار', dot: 'amber' },
      { key: 'approved', label: 'مقبولة', dot: 'green' },
      { key: 'rejected', label: 'مرفوضة', dot: 'red' },
      { key: 'all', label: 'الكل' }
    ]), [engineer, mode]);
  // What needs this reviewer's action (the badge) and the default filter.
  const mine = engineer ? (mode === 'engineer' ? 'engineer' : mode === 'manager' ? 'review' : null) : (mode === 'manager' ? 'open' : null);
  const active = filter || mine || 'all';

  const counts = useMemo(() => {
    const c = { all: (rows || []).length };
    (rows || []).forEach(r => { const s = stageOf(r, engineer); c[s] = (c[s] || 0) + 1; });
    return c;
  }, [rows, engineer]);
  useEffect(() => { if (rows && flow) onCount?.(mine ? counts[mine] || 0 : 0); }, [rows, flow, mine, counts, onCount]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || [])
      .filter(r => active === 'all' || stageOf(r, engineer) === active || pinned.includes(r.requestId))
      .filter(r => !s || [r.firstName, r.lastName, r.projectTitle, r.email, r.phoneNumber, r.nationalId, reqNo(r.requestNumber)].some(v => String(v || '').toLowerCase().includes(s)));
  }, [rows, active, q, engineer, pinned]);

  if (!rows || flow === undefined) return <div className="tq" data-theme={theme}><div className="tq-empty">جارٍ تحميل الطلبات…</div></div>;
  const decided = (row, askAssign) => {
    setRows(list => list.map(x => (x.requestId === row.requestId ? { ...x, ...row, files: undefined, fileCount: x.fileCount } : x)));
    if (askAssign) setPinned(p => (p.includes(row.requestId) ? p : [...p, row.requestId]));
  };
  const unpin = (id) => setPinned(p => p.filter(x => x !== id));
  const consult = shown.filter(r => r.source === 'consultation');
  const sections = [
    ...(consult.length ? [{ key: 'consult', title: '💡 أفكار محوّلة من استشارات براءات الاختراع', hint: `حوّلها ${engineer?.name || 'مهندس الاستشارات'} إلى التنفيذ بعد الاستشارة مع ملاحظاته — أكّدها ثم أسندها لموظف.`, list: consult }] : []),
    { key: 'code', title: '🔑 طلبات برمز التسجيل — أولوية', hint: 'قُدّمت بالرمز الذي تشاركه الإدارة، فتُراجع أولًا.', list: shown.filter(r => r.withCode && r.source !== 'consultation') },
    { key: 'plain', title: 'الطلبات العادية', hint: 'قُدّمت بدون رمز.', list: shown.filter(r => !r.withCode && r.source !== 'consultation') }
  ];
  const intro = mode === 'pm'
    ? `للاطلاع والمتابعة: القبول والرفض النهائي لطلبات دعم المشاريع من صفحة المدير فقط${engineer ? ` بعد مراجعة ${engineer.name}` : ''}.`
    : !engineer
    ? 'اقبل الطلب أو ارفضه مع كتابة الملاحظات — تصل الملاحظات لمقدم الطلب بالبريد. القرار النهائي للمدير، ويطّلع عليها مسؤول إدارة المشاريع.'
    : mode === 'engineer'
      ? 'تصلك طلبات دعم المشاريع أولًا: اقبل الطلب أو ارفضه مع ملاحظاتك — يصل ردك لمقدم الطلب بالبريد فورًا، ثم يُحال الطلب للمدير ليؤكد القرار أو يغيّره. يمكنك تغيير قرارك ما دام المدير لم يؤكده.'
      : mode === 'manager'
        ? `يراجع ${engineer.name} كل طلب أولًا ويصل قراره لمقدم الطلب، ثم يصلك هنا لتأكيده: تأكيد القبول يرسل الاعتماد النهائي لمقدم الطلب، وتأكيد الرفض لا يرسل بريدًا آخر، والقرار المخالف يُرسل مع ردك. وتصلك هنا أيضًا الأفكار التي يحوّلها من استشارات براءات الاختراع إلى التنفيذ. بعد القبول أسند المشروع لموظف.`
        : `يراجع ${engineer.name} طلبات دعم المشاريع أولًا ثم يؤكدها المدير — هذه الصفحة للمتابعة.`;

  return (
    <div className="tq psb" data-theme={theme} dir="rtl">
      {!embedded && (
        <div className="tq-head">
          <div>
            <h2>طلبات دعم المشاريع</h2>
            <p>{intro}</p>
          </div>
        </div>
      )}
      {embedded && <p className="psb-intro">{intro}</p>}
      <div className="tq-sum" role="tablist" aria-label="حالة الطلبات">
        {filters.map(f => (
          <button type="button" key={f.key} role="tab" aria-selected={active === f.key} className={active === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
            {f.dot && <i className={`tq-dot-${f.dot}`} />}{f.label} <b>{counts[f.key] || 0}</b>
          </button>
        ))}
        <input className="tq-in" style={{ marginInlineStart: 'auto', minWidth: 220 }} placeholder="بحث بالاسم أو المشروع أو الرقم…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في الطلبات" />
      </div>

      {mode === 'manager' && <QuotaPanel api={api} />}
      {sections.map(sec => (
        <section key={sec.key} className={`tq-group psb-sec ${sec.key}`} aria-labelledby={`psb-${mode}-${sec.key}`}>
          <div className="tq-group-head">
            <h3 id={`psb-${mode}-${sec.key}`}>{sec.title} <span className="tq-pill outline">{sec.list.length}</span></h3>
            <small>{sec.hint}</small>
          </div>
          {sec.list.length
            ? <div className="tq-list">{sec.list.map(r => <RequestCard key={r.requestId} r={r} api={api} routes={routes} mode={mode} engineer={engineer} onDecided={decided} assignNow={pinned.includes(r.requestId)} onAssignDone={unpin} />)}</div>
            : <div className="tq-empty">{active === mine ? 'لا توجد طلبات بانتظارك هنا' : 'لا توجد طلبات هنا'}</div>}
        </section>
      ))}
    </div>
  );
};

export default SupportReviewBoard;
