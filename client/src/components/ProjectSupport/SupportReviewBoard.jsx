import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import '../Tasks/Tasks.css';
import './SupportReviewBoard.css';

/**
 * طلبات دعم المشاريع — the manager's and the project manager's review
 * board. Requests sent with the registration code are priority and sit in
 * their own section above the regular ones. Either reviewer accepts or
 * rejects with notes; the notes are emailed to the requester.
 *
 *   manager: GET /project-support, POST /project-support/:id/admin-respond
 *   pm:      GET /project-support/pm/requests, POST …/:id/respond
 */
const ROUTES = {
  manager: {
    list: '/project-support',
    one: (id) => `/project-support/${id}`,
    file: (id, i) => `/project-support/${id}/files/${i}`,
    decide: (id) => `/project-support/${id}/admin-respond`
  },
  pm: {
    list: '/project-support/pm/requests',
    one: (id) => `/project-support/pm/requests/${id}`,
    file: (id, i) => `/project-support/pm/requests/${id}/files/${i}`,
    decide: (id) => `/project-support/pm/requests/${id}/respond`
  }
};

const SUPPORT = { funding: '💰 دعم مالي', tech: '🛠 دعم فني', materials: '📦 مواد وأدوات', mentorship: '👨‍🏫 إرشاد وتوجيه', other: '🎯 أخرى' };
const typesOf = (r) => (Array.isArray(r?.supportTypes) ? r.supportTypes : r?.supportType ? [r.supportType] : []);
const ROLE = { manager: 'المدير', pm: 'إدارة المشاريع', admin: 'الإدارة' };
const isOpen = (r) => r.approvalStatus === 'draft' || r.approvalStatus === 'pending';
const STATUS = {
  open: { label: 'بانتظار القرار', tone: 'amber', icon: '⏳' },
  approved: { label: 'مقبول', tone: 'green', icon: '✓' },
  rejected: { label: 'مرفوض', tone: 'red', icon: '✕' }
};
const statusOf = (r) => (isOpen(r) ? STATUS.open : STATUS[r.approvalStatus] || STATUS.open);
const FILTERS = [
  { key: 'open', label: 'بانتظار القرار' },
  { key: 'approved', label: 'مقبولة' },
  { key: 'rejected', label: 'مرفوضة' },
  { key: 'all', label: 'الكل' }
];
const reqNo = (n) => (n == null ? '—' : `PSR-${String(n).padStart(3, '0')}`);
const fmt = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
};
const bytes = (n) => { const b = Number(n) || 0; return b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`; };
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const Pill = ({ tone, children, title }) => <span className={`tq-pill ${tone}`} title={title}>{children}</span>;

// One request: summary row, details on open, decision with notes.
const RequestCard = ({ r, api, routes, onDecided }) => {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(null);
  const [deciding, setDeciding] = useState(null); // 'approved' | 'rejected'
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const st = statusOf(r);
  const name = `${r.firstName || ''} ${r.lastName || ''}`.trim();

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
  const start = (d) => { setDeciding(d); setNotes(''); if (!open) toggle(); };
  const send = async () => {
    if (!notes.trim()) { toast.error('اكتب الملاحظات — تصل لمقدم الطلب بالبريد'); return; }
    setBusy(true);
    try {
      const { data } = await api.post(routes.decide(r.requestId), { decision: deciding, response: notes.trim() });
      toast.success(deciding === 'approved' ? 'قُبل الطلب وأُرسلت الملاحظات لمقدمه' : 'رُفض الطلب وأُرسلت الملاحظات لمقدمه');
      setDeciding(null);
      onDecided(data.row);
    } catch (err) {
      toast.error(errText(err, 'تعذّر حفظ القرار'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`tq-card psb-card ${r.withCode ? 'is-code' : ''} ${isOpen(r) ? 'is-open' : ''}`}>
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
          <Pill tone={st.tone}>{st.icon} {st.label}</Pill>
        </div>
      </div>

      {!isOpen(r) && (
        <div className={`tq-note ${r.approvalStatus === 'rejected' ? 'red' : 'green'}`}>
          <b>{r.approvalStatus === 'approved' ? '✓ قبله' : '✕ رفضه'} {r.managerName || ROLE[r.decidedByRole] || ''}{r.decidedByRole ? ` (${ROLE[r.decidedByRole]})` : ''}{r.approvedAt || r.rejectedAt ? ` — ${fmt(r.approvedAt || r.rejectedAt)}` : ''}: </b>
          {r.managerResponse || '—'}
        </div>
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
              </dl>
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
        <div className={`psb-decide ${deciding}`}>
          <label htmlFor={`psb-n-${r.requestId}`}>{deciding === 'approved' ? 'ملاحظات القبول' : 'سبب الرفض والملاحظات'} <i>*</i> <small>— تصل لمقدم الطلب بالبريد</small></label>
          <textarea id={`psb-n-${r.requestId}`} className="tq-in" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} autoFocus
            placeholder={deciding === 'approved' ? 'مثال: نرحب بمشروعك — سنتواصل معك لتحديد موعد الاجتماع الأول' : 'مثال: المشروع خارج نطاق الدعم الحالي، ونقترح…'} />
          <div className="tq-actions">
            <button type="button" className={`tq-btn sm ${deciding === 'approved' ? 'ok' : 'danger'}`} disabled={busy || !notes.trim()} onClick={send}>
              {busy ? 'جارٍ الحفظ…' : deciding === 'approved' ? '✓ تأكيد القبول' : '✕ تأكيد الرفض'}
            </button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setDeciding(null)}>إلغاء</button>
          </div>
        </div>
      )}

      {!deciding && (
        <div className="tq-actions">
          {isOpen(r) ? (
            <>
              <button type="button" className="tq-btn ok sm" onClick={() => start('approved')}>✓ قبول</button>
              <button type="button" className="tq-btn danger sm" onClick={() => start('rejected')}>✕ رفض</button>
            </>
          ) : (
            <button type="button" className="tq-btn sm" onClick={() => start(r.approvalStatus === 'approved' ? 'rejected' : 'approved')}>
              ↺ تغيير القرار إلى {r.approvalStatus === 'approved' ? 'رفض' : 'قبول'}
            </button>
          )}
          <span className="tq-sp" />
          <button type="button" className="tq-link" onClick={toggle}>{open ? 'إخفاء التفاصيل' : 'التفاصيل والمرفقات'}</button>
        </div>
      )}
    </article>
  );
};

const SupportReviewBoard = ({ api, mode = 'manager', theme, onCount }) => {
  const routes = ROUTES[mode];
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(routes.list);
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحميل الطلبات'));
      setRows([]);
    }
  }, [api, routes]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (rows) onCount?.(rows.filter(isOpen).length); }, [rows, onCount]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || [])
      .filter(r => filter === 'all' || (filter === 'open' ? isOpen(r) : r.approvalStatus === filter))
      .filter(r => !s || [r.firstName, r.lastName, r.projectTitle, r.email, r.phoneNumber, r.nationalId, reqNo(r.requestNumber)].some(v => String(v || '').toLowerCase().includes(s)));
  }, [rows, filter, q]);
  const counts = useMemo(() => {
    const c = { open: 0, approved: 0, rejected: 0, all: (rows || []).length };
    (rows || []).forEach(r => { if (isOpen(r)) c.open += 1; else if (c[r.approvalStatus] != null) c[r.approvalStatus] += 1; });
    return c;
  }, [rows]);

  if (!rows) return <div className="tq" data-theme={theme}><div className="tq-empty">جارٍ تحميل الطلبات…</div></div>;
  const decided = (row) => setRows(list => list.map(x => (x.requestId === row.requestId ? { ...x, ...row, files: undefined, fileCount: x.fileCount } : x)));
  const sections = [
    { key: 'code', title: '🔑 طلبات برمز التسجيل — أولوية', hint: 'قُدّمت بالرمز الذي تشاركه الإدارة، فتُراجع أولًا.', list: shown.filter(r => r.withCode) },
    { key: 'plain', title: 'الطلبات العادية', hint: 'قُدّمت بدون رمز.', list: shown.filter(r => !r.withCode) }
  ];

  return (
    <div className="tq psb" data-theme={theme} dir="rtl">
      <div className="tq-head">
        <div>
          <h2>طلبات دعم المشاريع</h2>
          <p>اقبل الطلب أو ارفضه مع كتابة الملاحظات — تصل الملاحظات لمقدم الطلب بالبريد. يراجعها المدير ومسؤول إدارة المشاريع والإدارة، ويظهر لكل طلب من قرّر فيه.</p>
        </div>
      </div>
      <div className="tq-sum" role="tablist" aria-label="حالة الطلبات">
        {FILTERS.map(f => (
          <button type="button" key={f.key} role="tab" aria-selected={filter === f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
            {f.key !== 'all' && <i className={`tq-dot-${f.key === 'open' ? 'amber' : f.key === 'approved' ? 'green' : 'red'}`} />}{f.label} <b>{counts[f.key]}</b>
          </button>
        ))}
        <input className="tq-in" style={{ marginInlineStart: 'auto', minWidth: 220 }} placeholder="بحث بالاسم أو المشروع أو الرقم…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في الطلبات" />
      </div>

      {sections.map(sec => (
        <section key={sec.key} className={`tq-group psb-sec ${sec.key}`} aria-labelledby={`psb-${sec.key}`}>
          <div className="tq-group-head">
            <h3 id={`psb-${sec.key}`}>{sec.title} <span className="tq-pill outline">{sec.list.length}</span></h3>
            <small>{sec.hint}</small>
          </div>
          {sec.list.length
            ? <div className="tq-list">{sec.list.map(r => <RequestCard key={r.requestId} r={r} api={api} routes={routes} onDecided={decided} />)}</div>
            : <div className="tq-empty">{filter === 'open' ? 'لا توجد طلبات بانتظار القرار هنا' : 'لا توجد طلبات هنا'}</div>}
        </section>
      ))}
    </div>
  );
};

export default SupportReviewBoard;
