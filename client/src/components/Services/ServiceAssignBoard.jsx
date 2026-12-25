import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import '../Tasks/Tasks.css';
import './ServiceAssignBoard.css';

/**
 * طلبات المتجر والطباعة ثلاثية الأبعاد — the manager assigns, the employee executes.
 *
 *   mode="manager"  — «الاعتمادات والطلبات ← المتجر والطباعة»: every new store
 *     order / 3D printing request waits for the manager to assign it
 *     (defaults: 3D printing → سعد السلمان, store → يوسف علي — changeable per
 *     request and as the defaults); a rejection comes back with its reason
 *     to be reassigned; completions arrive with their proof.
 *   mode="employee" — «طلبات المتجر والطباعة» in the employee dashboard:
 *     accept, or reject with a reason (to the manager); once accepted,
 *     execute and press «الانتهاء» with proof of completion.
 *
 * API: /service-assignments/admin… and /service-assignments/mine…
 */

const BASE = '/service-assignments';
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const fmtT = (d) => (d ? new Date(d).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const money = (n) => (n == null ? '—' : `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`);
const bytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const KIND = { print3d: { icon: '🖨', ar: 'طباعة ثلاثية الأبعاد' }, store: { icon: '🛒', ar: 'طلب متجر' } };
const STATE = {
  unassigned: { tone: 'amber', ar: 'بانتظار الإسناد' },
  rejected: { tone: 'red', ar: 'رفضه الموظف' },
  awaiting: { tone: 'violet', ar: 'بانتظار قبول الموظف' },
  accepted: { tone: 'blue', ar: 'قيد التنفيذ' },
  done: { tone: 'green', ar: 'نُفّذ' },
  closed: { tone: 'gray', ar: 'مغلق' }
};
const EMP_STATE = { awaiting: 'بانتظار ردّك', accepted: 'قيد التنفيذ', done: 'نُفّذ', rejected: 'رفضتَه' };
const ACTION_AR = { assigned: 'أُسند', accepted: 'قُبل', rejected: 'رُفض', done: 'نُفّذ' };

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

// What was requested: the 3D print's material / colors, or the order's items.
const Details = ({ r, api, modelFiles, assignmentId }) => (
  <div className="sv-details">
    <dl className="sv-info">
      <div><dt>العميل</dt><dd>{r.customerName}</dd></div>
      <div><dt>الجوال</dt><dd dir="ltr"><a href={`tel:${r.customerPhone}`}>{r.customerPhone}</a></dd></div>
      <div><dt>البريد</dt><dd dir="ltr">{r.customerEmail}</dd></div>
      <div><dt>حالة الطلب</dt><dd>{r.statusAr}</dd></div>
      {r.amount != null && <div><dt>{r.kind === 'store' ? 'الإجمالي' : 'التكلفة التقديرية'}</dt><dd>{money(r.amount)}</dd></div>}
      {r.kind === 'store' && r.paymentMethod && <div><dt>الدفع</dt><dd>{r.paymentMethod === 'cash' ? 'نقدًا عند الاستلام' : r.paymentMethod}{r.paymentStatus === 'verified' ? ' · مدفوع' : ''}</dd></div>}
      {r.deliveryAddress && <div className="wide"><dt>العنوان</dt><dd>{r.deliveryAddress}</dd></div>}
    </dl>
    {r.kind === 'print3d' ? (
      <div className="sv-what">
        <span className="tq-pill outline">الخامة: {r.material}</span>
        <span className="tq-pill outline">{r.colorMode === 'multi' ? 'متعدد الألوان' : 'لون واحد'}{r.colorMode !== 'multi' && r.singleColor ? <i className="sv-swatch" style={{ background: r.singleColor }} aria-hidden="true" /> : null}</span>
        {r.colorMode === 'multi' && (r.multiColorParts || []).map((p, i) => <span key={i} className="tq-pill outline">{p.part || `جزء ${i + 1}`} <i className="sv-swatch" style={{ background: p.color }} aria-hidden="true" /></span>)}
        {modelFiles?.length > 0 && (
          <div className="sv-files">
            {modelFiles.map(f => (
              <button type="button" key={f.index} className="sv-file" onClick={() => download(api, `${BASE}/mine/${assignmentId}/model/${f.index}`, f.fileName)}>
                ⬇ <b dir="ltr">{f.fileName}</b>{f.fileSize ? <small dir="ltr">{bytes(f.fileSize)}</small> : null}
              </button>
            ))}
          </div>
        )}
        {!modelFiles && r.fileName && <small className="sv-muted">ملف التصميم: <span dir="ltr">{r.fileName}</span></small>}
      </div>
    ) : (
      <table className="sv-items">
        <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th></tr></thead>
        <tbody>{(r.items || []).map((i, k) => <tr key={k}><td>{i.name}</td><td>{i.quantity}</td><td>{money(i.price)}</td></tr>)}</tbody>
      </table>
    )}
    {r.notes && <div className="tq-note"><b>ملاحظات العميل: </b>{r.notes}</div>}
  </div>
);

const Proofs = ({ a, api, fileUrl }) => (a?.proofs?.length ? (
  <div className="sv-proofs">
    <b>إثبات التنفيذ{a.doneAt ? ` — ${fmtT(a.doneAt)}` : ''}</b>
    {a.doneNote && <p>{a.doneNote}</p>}
    <div className="sv-files">
      {a.proofs.map(f => (
        <button type="button" key={f.fileId} className="sv-file" onClick={() => download(api, fileUrl(f.fileId), f.name)}>⬇ <b>{f.name}</b><small dir="ltr">{bytes(f.size)}</small></button>
      ))}
    </div>
  </div>
) : null);

const History = ({ a }) => (a?.history?.length ? (
  <details className="sv-hist">
    <summary>السجل ({a.history.length})</summary>
    <ul>{a.history.slice().reverse().map((h, i) => <li key={i}><b>{ACTION_AR[h.action] || h.action}</b> — {h.by} · {fmtT(h.at)}{h.note ? <span> — {h.note}</span> : null}</li>)}</ul>
  </details>
) : null);

// ───────────────────────── Manager ─────────────────────────

const AssignForm = ({ api, r, employees, defaults, onDone, onCancel }) => {
  const def = defaults?.[r.kind]?.employeeId || '';
  const [employeeId, setEmployeeId] = useState(r.assignment?.status === 'rejected' ? '' : (r.assignment?.employeeId || def));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`${BASE}/admin/${r.kind}/${r.refId}/assign`, { employeeId, note });
      toast.success(data.messageAr || 'أُسند الطلب');
      onDone?.();
    } catch (err) { toast.error(errText(err, 'تعذّر الإسناد')); }
    setBusy(false);
  };
  return (
    <div className="sv-assign">
      <label>
        <span>الموظف المنفّذ {def && employeeId === def ? <small>(الافتراضي)</small> : null}</span>
        <select className="tq-in" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="الموظف المنفّذ">
          <option value="">اختر الموظف…</option>
          {employees.map(e => <option key={e.employeeId} value={e.employeeId}>{e.name}{e.employeeId === def ? ' ★' : ''}{e.section ? ` — ${e.section}` : ''}</option>)}
        </select>
      </label>
      <label className="grow">
        <span>ملاحظة للموظف (اختياري)</span>
        <input className="tq-in" value={note} maxLength={3000} onChange={(e) => setNote(e.target.value)} placeholder="موعد التسليم، تفاصيل مهمة…" />
      </label>
      <div className="tq-actions">
        <button type="button" className="tq-btn sm primary" disabled={busy || !employeeId} onClick={go}>{busy ? 'جارٍ الإسناد…' : 'إسناد'}</button>
        {onCancel && <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>}
      </div>
    </div>
  );
};

const Defaults = ({ api, employees, defaults, onSaved }) => {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ print3d: defaults?.print3d?.employeeId || '', store: defaults?.store?.employeeId || '' });
  useEffect(() => { setV({ print3d: defaults?.print3d?.employeeId || '', store: defaults?.store?.employeeId || '' }); }, [defaults]);
  const save = async () => {
    try {
      const { data } = await api.put(`${BASE}/admin/defaults`, v);
      toast.success(data.messageAr || 'حُفظ');
      setOpen(false); onSaved?.();
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
  };
  return (
    <div className="sv-defaults">
      <span>الموظف الافتراضي: 🖨 الطباعة <b>{defaults?.print3d?.name || '—'}</b> · 🛒 المتجر <b>{defaults?.store?.name || '—'}</b></span>
      {!open && <button type="button" className="tq-link" onClick={() => setOpen(true)}>تغيير</button>}
      {open && (
        <div className="sv-defaults-edit">
          {['print3d', 'store'].map(k => (
            <label key={k}><span>{KIND[k].icon} {k === 'print3d' ? 'الطباعة ثلاثية الأبعاد' : 'المتجر'}</span>
              <select className="tq-in" value={v[k]} onChange={(e) => setV(x => ({ ...x, [k]: e.target.value }))}>
                <option value="">—</option>
                {employees.map(e => <option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}
              </select>
            </label>
          ))}
          <button type="button" className="tq-btn sm primary" onClick={save}>حفظ</button>
          <button type="button" className="tq-btn sm ghost" onClick={() => setOpen(false)}>إلغاء</button>
        </div>
      )}
    </div>
  );
};

const ManagerCard = ({ r, api, employees, defaults, onChanged }) => {
  const [open, setOpen] = useState(['unassigned', 'rejected'].includes(r.state));
  const [reassign, setReassign] = useState(false);
  const a = r.assignment;
  const st = STATE[r.state] || STATE.closed;
  return (
    <article className={`tq-card sv-card is-${r.state}`}>
      <div className="tq-card-top">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h4><span aria-hidden="true">{KIND[r.kind].icon}</span> {KIND[r.kind].ar} <span className="sv-no" dir="ltr">{r.no}</span></h4>
          <div className="tq-meta">
            <span>👤 <b>{r.customerName}</b></span>
            <span>{fmtT(r.createdAt)}</span>
            {r.kind === 'store' ? <span>{(r.items || []).length} أصناف · {money(r.amount)}</span> : <span>{r.material} · {r.colorMode === 'multi' ? 'متعدد الألوان' : 'لون واحد'}</span>}
            {a && <span>🧑‍🔧 {a.employeeName}</span>}
          </div>
        </div>
        <span className={`tq-pill ${st.tone}`}>{st.ar}</span>
      </div>
      {r.state === 'rejected' && <div className="tq-note red"><b>{a.employeeName} رفض الطلب: </b>{a.reason}</div>}
      {a?.managerNote && r.state !== 'rejected' && <div className="tq-note blue"><b>ملاحظتك: </b>{a.managerNote}</div>}
      {open && <Details r={r} api={api} />}
      {r.state === 'done' && <Proofs a={a} api={api} fileUrl={(id) => `${BASE}/admin/files/${id}`} />}
      {(r.state === 'unassigned' || r.state === 'rejected' || reassign) && (
        <AssignForm api={api} r={r} employees={employees} defaults={defaults} onDone={() => { setReassign(false); onChanged(); }} onCancel={reassign ? () => setReassign(false) : null} />
      )}
      <div className="tq-actions">
        <button type="button" className="tq-link" onClick={() => setOpen(o => !o)}>{open ? 'إخفاء التفاصيل' : 'تفاصيل الطلب'}</button>
        {['awaiting', 'accepted'].includes(r.state) && !reassign && <button type="button" className="tq-btn sm ghost" onClick={() => setReassign(true)}>↺ تغيير الموظف</button>}
      </div>
      <History a={a} />
    </article>
  );
};

// ───────────────────────── Employee ─────────────────────────

const DoneForm = ({ api, a, onDone, onCancel }) => {
  const [files, setFiles] = useState([]);
  const [up, setUp] = useState(0);
  const [note, setNote] = useState('');
  const [notifyCustomer, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    for (const file of list) {
      if (file.size > 25 * 1048576) { toast.error(`«${file.name}» أكبر من 25 MB`); continue; }
      setUp(n => n + 1);
      try {
        const { data } = await api.post(`${BASE}/mine/${a.assignmentId}/files`, file, {
          headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-File-Type': file.type || 'application/octet-stream' }
        });
        setFiles(fs => [...fs, data]);
      } catch (err) { toast.error(errText(err, `تعذّر رفع «${file.name}»`)); }
      setUp(n => n - 1);
    }
  };
  const go = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`${BASE}/mine/${a.assignmentId}/done`, { note, fileIds: files.map(f => f.fileId), notifyCustomer });
      toast.success(data.messageAr || 'سُجّل الانتهاء');
      onDone?.();
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  return (
    <div className="sv-done">
      <b>🏁 الانتهاء — إثبات التنفيذ</b>
      <small>أرفق صورة الطلب المنفّذ أو ما يثبت التسليم (ملف واحد على الأقل).</small>
      <div className="sv-files">
        <label className="tq-btn sm">📎 إرفاق صور / ملفات<input type="file" multiple hidden accept="image/*,application/pdf" onChange={pick} /></label>
        {up > 0 && <small>جارٍ الرفع…</small>}
        {files.map(f => <span key={f.fileId} className="sv-chip">{f.name} <button type="button" aria-label={`إزالة ${f.name}`} onClick={() => setFiles(fs => fs.filter(x => x.fileId !== f.fileId))}>✕</button></span>)}
      </div>
      <textarea className="tq-in" rows={2} value={note} maxLength={3000} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري): ما الذي نُفّذ، موعد الاستلام…" aria-label="ملاحظة الانتهاء" />
      <label className="sv-check"><input type="checkbox" checked={notifyCustomer} onChange={(e) => setNotify(e.target.checked)} /> إشعار العميل بالبريد أن طلبه جاهز للاستلام</label>
      <div className="tq-actions">
        <button type="button" className="tq-btn sm ok" disabled={busy || up > 0 || !files.length} onClick={go}>{busy ? 'جارٍ الحفظ…' : 'تأكيد الانتهاء'}</button>
        <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>
      </div>
    </div>
  );
};

const EmployeeCard = ({ r, api, onChanged }) => {
  const a = r.assignment;
  const [open, setOpen] = useState(a.status === 'awaiting' || a.status === 'accepted');
  const [full, setFull] = useState(null);
  const [reject, setReject] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || full) return;
    api.get(`${BASE}/mine/${a.assignmentId}`).then(({ data }) => setFull(data)).catch(() => {});
  }, [open, full, api, a.assignmentId]);
  const respond = async (accept) => {
    setBusy(true);
    try {
      const { data } = await api.post(`${BASE}/mine/${a.assignmentId}/respond`, accept ? { accept: true } : { accept: false, reason: reject });
      toast.success(data.messageAr || 'تم');
      setReject(null); onChanged();
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  return (
    <article className={`tq-card sv-card is-${a.status}`}>
      <div className="tq-card-top">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h4><span aria-hidden="true">{KIND[r.kind].icon}</span> {KIND[r.kind].ar} <span className="sv-no" dir="ltr">{r.no}</span></h4>
          <div className="tq-meta"><span>👤 <b>{r.customerName}</b></span><span>أُسند {fmtT(a.assignedAt)} — {a.assignedBy}</span></div>
        </div>
        <span className={`tq-pill ${STATE[a.status]?.tone || 'gray'}`}>{EMP_STATE[a.status]}</span>
      </div>
      {a.managerNote && <div className="tq-note blue"><b>ملاحظة المدير: </b>{a.managerNote}</div>}
      {a.status === 'rejected' && <div className="tq-note"><b>سبب رفضك: </b>{a.reason} — بانتظار إعادة إسناد المدير.</div>}
      {open && <Details r={full || r} api={api} modelFiles={full?.modelFiles} assignmentId={a.assignmentId} />}
      {a.status === 'done' && <Proofs a={a} api={api} fileUrl={(id) => `${BASE}/mine/files/${id}`} />}
      {a.status === 'awaiting' && reject == null && (
        <div className="tq-actions">
          <button type="button" className="tq-btn sm ok" disabled={busy} onClick={() => respond(true)}>✓ قبول الطلب</button>
          <button type="button" className="tq-btn sm danger" disabled={busy} onClick={() => setReject('')}>✕ رفض</button>
        </div>
      )}
      {reject != null && (
        <div className="sv-reject">
          <label htmlFor={`sv-r-${a.assignmentId}`}>سبب الرفض <i>*</i> <small>— يصل للمدير ليعيد إسناده</small></label>
          <textarea id={`sv-r-${a.assignmentId}`} className="tq-in" rows={2} value={reject} onChange={(e) => setReject(e.target.value)} autoFocus />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm danger" disabled={busy || reject.trim().length < 5} onClick={() => respond(false)}>إرسال الرفض</button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setReject(null)}>إلغاء</button>
          </div>
        </div>
      )}
      {a.status === 'accepted' && !done && <div className="tq-actions"><button type="button" className="tq-btn sm primary" onClick={() => setDone(true)}>🏁 الانتهاء</button></div>}
      {a.status === 'accepted' && done && <DoneForm api={api} a={a} onCancel={() => setDone(false)} onDone={() => { setDone(false); onChanged(); }} />}
      <div className="tq-actions"><button type="button" className="tq-link" onClick={() => setOpen(o => !o)}>{open ? 'إخفاء التفاصيل' : 'تفاصيل الطلب'}</button></div>
    </article>
  );
};

// ───────────────────────── Board ─────────────────────────

const ServiceAssignBoard = ({ api, mode = 'manager', theme, onCount }) => {
  const [rows, setRows] = useState(null);
  const [defaults, setDefaults] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [filter, setFilter] = useState(null);
  const [kind, setKind] = useState('all');
  const load = useCallback(async () => {
    try {
      if (mode === 'manager') {
        const { data } = await api.get(`${BASE}/admin`);
        setRows(data.rows || []); setDefaults(data.defaults || null);
      } else {
        const { data } = await api.get(`${BASE}/mine`);
        setRows((Array.isArray(data) ? data : []).map(r => ({ ...r, state: r.assignment.status })));
      }
    } catch (err) { toast.error(errText(err, 'تعذّر تحميل الطلبات')); setRows([]); }
  }, [api, mode]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (mode !== 'manager') return;
    api.get(`${BASE}/admin/employees`).then(({ data }) => setEmployees(data.employees || [])).catch(() => {});
  }, [api, mode]);
  const counts = useMemo(() => {
    const c = { all: 0 };
    (rows || []).filter(r => kind === 'all' || r.kind === kind).forEach(r => { c[r.state] = (c[r.state] || 0) + 1; c.all++; });
    return c;
  }, [rows, kind]);
  useEffect(() => {
    if (!rows) return;
    const all = {}; rows.forEach(r => { all[r.state] = (all[r.state] || 0) + 1; });
    onCount?.(mode === 'manager' ? (all.unassigned || 0) + (all.rejected || 0) : (all.awaiting || 0) + (all.accepted || 0));
  }, [rows, mode, onCount]);

  const filters = mode === 'manager'
    ? [['unassigned', 'بانتظار الإسناد', 'amber'], ['rejected', 'رفضها الموظف', 'red'], ['awaiting', 'بانتظار قبول الموظف', 'violet'], ['accepted', 'قيد التنفيذ', 'blue'], ['done', 'نُفّذت', 'green'], ['all', 'الكل']]
    : [['awaiting', 'بانتظار ردّي', 'violet'], ['accepted', 'قيد التنفيذ', 'blue'], ['done', 'نُفّذت', 'green'], ['rejected', 'رفضتُها', 'gray'], ['all', 'الكل']];
  const first = (mode === 'manager' ? ['rejected', 'unassigned', 'awaiting', 'accepted', 'done'] : ['awaiting', 'accepted', 'done']).find(k => counts[k]) || 'all';
  const active = filter || first;
  const shown = (rows || []).filter(r => (kind === 'all' || r.kind === kind) && (active === 'all' || r.state === active));

  if (!rows) return <div className="tq" data-theme={theme}><div className="tq-empty">جارٍ التحميل…</div></div>;
  return (
    <div className="tq sv" data-theme={theme} dir="rtl">
      <div className="tq-head">
        <div>
          <h2>{mode === 'manager' ? 'طلبات المتجر والطباعة ثلاثية الأبعاد' : 'طلبات المتجر والطباعة'}</h2>
          <p>{mode === 'manager'
            ? 'كل طلب جديد من المستفيدين يصلك أولًا: أسنده لموظف (الافتراضي للطباعة سعد السلمان وللمتجر يوسف علي، ويمكنك التغيير). يقبله الموظف أو يرفضه مع السبب فيعود إليك، ثم ينفّذه ويضغط «الانتهاء» مع إثبات التنفيذ.'
            : 'الطلبات التي أسندها إليك المدير: اقبل الطلب أو ارفضه مع ذكر السبب، وبعد القبول نفّذه ثم اضغط «الانتهاء» وارفع إثبات التنفيذ.'}</p>
        </div>
      </div>
      {mode === 'manager' && <Defaults api={api} employees={employees} defaults={defaults} onSaved={load} />}
      <div className="tq-sum" role="tablist" aria-label="حالة الطلبات">
        {filters.map(([k, label, dot]) => (
          <button type="button" key={k} role="tab" aria-selected={active === k} className={active === k ? 'on' : ''} onClick={() => setFilter(k)}>
            {dot && <i className={`tq-dot-${dot}`} />}{label} <b>{counts[k] || 0}</b>
          </button>
        ))}
        <select className="tq-in sv-kind" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="نوع الطلب">
          <option value="all">كل الطلبات</option>
          <option value="print3d">🖨 الطباعة ثلاثية الأبعاد</option>
          <option value="store">🛒 المتجر</option>
        </select>
      </div>
      {shown.length ? (
        <div className="tq-list">
          {shown.map(r => (mode === 'manager'
            ? <ManagerCard key={`${r.kind}:${r.refId}:${r.assignment?.status || ''}:${r.assignment?.employeeId || ''}`} r={r} api={api} employees={employees} defaults={defaults} onChanged={load} />
            : <EmployeeCard key={`${r.assignment.assignmentId}:${r.assignment.status}`} r={r} api={api} onChanged={load} />))}
        </div>
      ) : (
        <div className="tq-empty">{mode === 'manager' ? (active === 'unassigned' ? 'لا توجد طلبات بانتظار الإسناد' : 'لا توجد طلبات هنا') : (rows.length ? 'لا توجد طلبات هنا' : 'لم يُسند إليك أي طلب بعد')}</div>
      )}
    </div>
  );
};

export default ServiceAssignBoard;
