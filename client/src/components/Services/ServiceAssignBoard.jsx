import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import '../Tasks/Tasks.css';
import './ServiceAssignBoard.css';

/**
 * طلبات المتجر والطباعة ثلاثية الأبعاد — one card per request, from the
 * assignment to the delivery, for the manager and the employee alike.
 *
 *   mode="manager"  — «الاعتمادات والطلبات ← المتجر والطباعة»: assign each new
 *     request (defaults: 3D printing → سعد السلمان, store → يوسف علي), then
 *     follow it step by step: the quote and its details (weight, total,
 *     print time, ready date), the beneficiary's decision, printing, ready,
 *     delivered with proof — and «سجل العملية»: every step and every e-mail
 *     the beneficiary received, with the proof files.
 *   mode="employee" — «طلبات المتجر والطباعة»: accept (or decline with a
 *     reason), then do every step from the same card — the quote (3D
 *     printing) or the confirmation (store), «بدء الطباعة», «جاهز للاستلام»
 *     with proof, payment, «تم التسليم» with proof. Each step is logged for
 *     the manager and can e-mail the beneficiary.
 *
 * API: /service-assignments/admin… and /service-assignments/mine…
 */

const BASE = '/service-assignments';
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const L = 'ar-SA-u-ca-gregory-nu-latn';
const fmtT = (d) => (d ? new Date(d).toLocaleString(L, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00+03:00`).toLocaleDateString(L, { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const money = (n) => (n == null ? '—' : Number(n) === 0 ? 'مجاني' : `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`);
const bytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const countAr = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
const hoursText = (h) => {
  const n = Number(h);
  if (!Number.isFinite(n) || n <= 0) return '';
  const H = Math.floor(n); const M = Math.round((n - H) * 60);
  return [H ? countAr(H, 'ساعة', 'ساعتان', 'ساعات', 'ساعة') : '', M ? countAr(M, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة') : ''].filter(Boolean).join(' و') || 'أقل من ساعة';
};
const todayRiyadh = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const KIND = { print3d: { icon: '🖨', ar: 'طباعة ثلاثية الأبعاد' }, store: { icon: '🛒', ar: 'طلب متجر' } };

// Where the request stands (server: serviceAssignmentController stageOf).
const STAGE = {
  unassigned: ['بانتظار الإسناد', 'amber'],
  awaiting: ['بانتظار قبول الموظف', 'violet'],
  emp_rejected: ['اعتذر الموظف', 'red'],
  quote: ['يُعدّ عرض السعر', 'blue'],
  customer: ['بانتظار موافقة المستفيد', 'amber'],
  customer_rejected: ['رفض المستفيد العرض', 'red'],
  to_print: ['وافق المستفيد — بانتظار الطباعة', 'blue'],
  printing: ['قيد الطباعة', 'blue'],
  confirm: ['بانتظار تأكيد الطلب', 'blue'],
  preparing: ['قيد التجهيز', 'blue'],
  ready: ['جاهز للاستلام', 'green'],
  delivered: ['سُلّم — مكتمل', 'green'],
  cancelled: ['ملغى', 'gray']
};
const STEPS = {
  print3d: ['الإسناد', 'قبول الموظف', 'عرض السعر', 'موافقة المستفيد', 'الطباعة', 'جاهز', 'التسليم'],
  store: ['الإسناد', 'قبول الموظف', 'تأكيد الطلب', 'جاهز', 'التسليم']
};
const STEP_AT = {
  print3d: { unassigned: 0, awaiting: 1, emp_rejected: 1, quote: 2, customer: 3, customer_rejected: 3, to_print: 4, printing: 4, ready: 6, delivered: 7 },
  store: { unassigned: 0, awaiting: 1, emp_rejected: 1, confirm: 2, preparing: 3, ready: 4, delivered: 5 }
};
// Finally closed (or every) group: no number beside it.
const NO_COUNT = ['delivered', 'closed', 'all'];
const CLOSED_STAGES = ['delivered', 'cancelled', 'customer_rejected'];
const GROUPS = {
  manager: [
    ['waiting', 'تحتاج إسنادك', 'amber', ['unassigned', 'emp_rejected']],
    ['progress', 'قيد التنفيذ', 'blue', ['awaiting', 'quote', 'to_print', 'printing', 'confirm', 'preparing']],
    ['customer', 'بانتظار المستفيد', 'violet', ['customer']],
    ['ready', 'جاهزة للاستلام', 'green', ['ready']],
    ['delivered', 'مكتملة', 'green', ['delivered']],
    ['closed', 'ملغاة / مرفوضة', 'gray', ['cancelled', 'customer_rejected']],
    ['all', 'الكل', null, null]
  ],
  employee: [
    ['todo', 'بانتظارك', 'violet', ['awaiting', 'quote', 'to_print', 'printing', 'confirm', 'preparing']],
    ['customer', 'بانتظار المستفيد', 'amber', ['customer']],
    ['ready', 'جاهزة — للتسليم', 'green', ['ready']],
    ['delivered', 'مكتملة', 'green', ['delivered']],
    ['closed', 'مغلقة', 'gray', ['emp_rejected', 'cancelled', 'customer_rejected']],
    ['all', 'الكل', null, null]
  ]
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

// The journey: done steps, the current one, a stop (rejected / cancelled).
const Steps = ({ r }) => {
  const steps = STEPS[r.kind];
  const stopped = ['emp_rejected', 'customer_rejected', 'cancelled'].includes(r.stage);
  const at = r.stage === 'cancelled' ? -1 : (STEP_AT[r.kind][r.stage] ?? 0);
  return (
    <ol className={`sv-steps${stopped ? ' is-stopped' : ''}`} aria-label="مراحل الطلب">
      {steps.map((s, i) => {
        const cls = i < at ? 'done' : i === at ? (stopped ? 'stop' : 'now') : '';
        return <li key={s} className={cls} aria-current={i === at ? 'step' : undefined}><i aria-hidden="true">{i < at ? '✓' : i === at && stopped ? '✕' : i + 1}</i><span>{s}</span></li>;
      })}
    </ol>
  );
};

// The figures that matter at a glance: the quote, the decision, payment.
const Facts = ({ r }) => {
  const q = r.quote;
  const items = [];
  if (r.kind === 'print3d') {
    if (q) {
      items.push(['عرض السعر', money(q.total)]);
      if (q.weight != null) items.push(['الوزن', `${q.weight} غ`]);
      if (q.printHours) items.push(['مدة الطباعة', hoursText(q.printHours)]);
      if (q.readyBy) items.push(['موعد الجاهزية', fmtDay(q.readyBy)]);
      if (q.quotedAt) items.push(['أُرسل العرض', fmtT(q.quotedAt)]);
    }
    if (r.decision) items.push([r.decision.accepted ? 'وافق المستفيد' : 'رفض المستفيد', fmtT(r.decision.at)]);
  } else {
    items.push(['الإجمالي', money(r.amount)]);
    items.push(['الدفع', r.paymentMethod === 'cash' ? 'نقدًا عند الاستلام' : r.paymentMethod === 'mada' ? 'مدى عند الاستلام' : r.paymentMethod === 'bank_transfer' ? 'تحويل بنكي' : r.paymentMethod === 'free' ? 'مجاني' : (r.paymentMethod || '—')]);
  }
  if (r.paidAt) items.push(['الدفع', `✓ ${fmtT(r.paidAt)}`]);
  if (r.assignment?.deliveredAt) items.push(['التسليم', `✓ ${fmtT(r.assignment.deliveredAt)}`]);
  else if (r.completedAt) items.push(['اكتمل', fmtT(r.completedAt)]);
  if (!items.length) return null;
  return <dl className="sv-facts">{items.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
};

// What was requested: the 3D print's material / colors, or the order's items.
const Details = ({ r, api, modelFiles, assignmentId }) => (
  <div className="sv-details">
    <dl className="sv-info">
      <div><dt>العميل</dt><dd>{r.customerName}</dd></div>
      <div><dt>الجوال</dt><dd dir="ltr"><a href={`tel:${r.customerPhone}`}>{r.customerPhone}</a></dd></div>
      <div><dt>البريد</dt><dd dir="ltr">{r.customerEmail}</dd></div>
      {r.coupon && <div><dt>كود الخصم</dt><dd dir="ltr">{r.coupon}{r.discountPercent ? ` (${r.discountPercent}%)` : ''}</dd></div>}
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

// ───────────────────────── «سجل العملية» ─────────────────────────

const ACTOR_AR = { customer: 'المستفيد', employee: 'الموظف', manager: 'المدير', admin: 'الإدارة', system: 'النظام' };
const iconOf = (e) => {
  if (e.action === 'status') return ({ printing: '🖨', ready: '📦', completed: '🤝', cancelled: '⛔', confirmed: '✔', accepted: '👍', rejected: '👎' })[e.data?.to] || '🔄';
  return ({
    submitted: '📝', quoted: '💰', quote_accepted: '👍', quote_rejected: '👎', paid: '💳', payment: '💳', coupon: '🏷', email: '📧', note: '🗒',
    assign_assigned: '📌', assign_accepted: '✅', assign_rejected: '↩', assign_done: '📦', assign_delivered: '🤝'
  })[e.action] || '•';
};
const QuoteChips = ({ d }) => (
  <div className="sv-tl-chips">
    {d.weight != null && <span>الوزن <b>{d.weight} غ</b></span>}
    {d.materialRate != null && <span>{d.material || 'الخامة'} <b>{money(d.materialRate)}/غ</b></span>}
    {d.setupFee != null && <span>الإعداد <b>{money(d.setupFee)}</b></span>}
    {Number(d.multiColorFee) > 0 && <span>الألوان <b>{money(d.multiColorFee)}</b></span>}
    {d.discountPercent ? <span>خصم <b>{d.discountPercent}%{d.coupon ? ` (${d.coupon})` : ''}</b></span> : null}
    {d.total != null && <span className="is-total">الإجمالي <b>{money(d.total)}</b></span>}
    {d.printHours ? <span>مدة الطباعة <b>{hoursText(d.printHours)}</b></span> : null}
    {d.readyBy ? <span>موعد الجاهزية <b>{fmtDay(d.readyBy)}</b></span> : null}
  </div>
);
const Timeline = ({ items, api, fileUrl }) => (
  items?.length ? (
    <ol className="sv-tl">
      {items.map((e, i) => (
        <li key={i} className={`sv-tl-item${e.email ? (e.email.ok ? ' mail-ok' : ' mail-fail') : ''}${e.actorType === 'customer' ? ' by-customer' : ''}`}>
          <span className="sv-tl-dot" aria-hidden="true">{iconOf(e)}</span>
          <div className="sv-tl-body">
            <div className="sv-tl-head"><b>{e.title}</b><time dateTime={new Date(e.at).toISOString()}>{fmtT(e.at)}</time></div>
            <div className="sv-tl-meta">{ACTOR_AR[e.actorType] || ''}{e.actorName ? `: ${e.actorName}` : ''}{e.rebuilt ? ' · من بيانات الطلب' : ''}</div>
            {e.email && <div className="sv-tl-mail">{e.email.ok ? '✓ أُرسل إلى' : '✕ لم يُرسل إلى'} <span dir="ltr">{e.email.to}</span>{!e.email.ok && e.note ? <small> — {e.note.replace(/^لم يُرسل\s*/, '').replace(/^\((.*)\)$/, '$1')}</small> : null}</div>}
            {e.action === 'quoted' && e.data && <QuoteChips d={e.data} />}
            {e.note && !e.email && <p className="sv-tl-note">{e.note}</p>}
            {e.files?.length > 0 && (
              <div className="sv-files">
                {e.files.map(f => <button type="button" key={f.fileId} className="sv-file" onClick={() => download(api, fileUrl(f.fileId), f.name)}>⬇ <b>{f.name}</b><small dir="ltr">{bytes(f.size)}</small></button>)}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  ) : <div className="sv-muted">لا توجد خطوات مسجّلة بعد</div>
);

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

const CardHead = ({ r, who }) => {
  const [label, tone] = STAGE[r.stage] || ['—', 'gray'];
  return (
    <div className="tq-card-top">
      <div style={{ minWidth: 0, flex: 1 }}>
        <h4><span aria-hidden="true">{KIND[r.kind].icon}</span> {KIND[r.kind].ar} <span className="sv-no" dir="ltr">{r.no}</span></h4>
        <div className="tq-meta">
          <span>👤 <b>{r.customerName}</b></span>
          <span>{fmtT(r.createdAt)}</span>
          {r.kind === 'store' ? <span>{(r.items || []).length} أصناف · {money(r.amount)}</span> : <span>{r.material} · {r.colorMode === 'multi' ? 'متعدد الألوان' : 'لون واحد'}</span>}
          {who}
        </div>
      </div>
      <span className={`tq-pill ${tone}`}>{label}</span>
    </div>
  );
};

const ManagerCard = ({ r, api, employees, defaults, onChanged }) => {
  const [open, setOpen] = useState(['unassigned', 'emp_rejected'].includes(r.stage));
  const [reassign, setReassign] = useState(false);
  const [log, setLog] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const a = r.assignment;
  useEffect(() => {
    if (!showLog || log) return;
    api.get(`${BASE}/admin/${r.kind}/${r.refId}`).then(({ data }) => setLog(data.timeline || [])).catch((err) => { toast.error(errText(err, 'تعذّر تحميل السجل')); setShowLog(false); });
  }, [showLog, log, api, r.kind, r.refId]);
  const canReassign = a && ['awaiting', 'accepted'].includes(a.status) && !['delivered', 'cancelled'].includes(r.stage);
  return (
    <article className={`tq-card sv-card st-${r.stage}`}>
      <CardHead r={r} who={a && <span>🧑‍🔧 {a.employeeName}</span>} />
      <Steps r={r} />
      <Facts r={r} />
      {r.stage === 'emp_rejected' && <div className="tq-note red"><b>{a.employeeName} اعتذر عن الطلب: </b>{a.reason}</div>}
      {r.stage === 'customer_rejected' && r.decision?.message && <div className="tq-note red"><b>رسالة المستفيد: </b>{r.decision.message}</div>}
      {a?.managerNote && r.stage !== 'emp_rejected' && <div className="tq-note blue"><b>ملاحظتك: </b>{a.managerNote}</div>}
      {open && <Details r={r} api={api} />}
      {(r.stage === 'unassigned' || r.stage === 'emp_rejected' || reassign) && (
        <AssignForm api={api} r={r} employees={employees} defaults={defaults} onDone={() => { setReassign(false); onChanged(); }} onCancel={reassign ? () => setReassign(false) : null} />
      )}
      <div className="tq-actions">
        <button type="button" className="tq-btn sm" aria-expanded={showLog} onClick={() => setShowLog(s => !s)}>🧾 {showLog ? 'إخفاء سجل العملية' : 'سجل العملية'}</button>
        <button type="button" className="tq-link" onClick={() => setOpen(o => !o)}>{open ? 'إخفاء التفاصيل' : 'تفاصيل الطلب'}</button>
        {canReassign && !reassign && <button type="button" className="tq-btn sm ghost" onClick={() => setReassign(true)}>↺ تغيير الموظف</button>}
      </div>
      {showLog && (log ? <Timeline items={log} api={api} fileUrl={(id) => `${BASE}/admin/files/${id}`} /> : <div className="sv-muted">جارٍ التحميل…</div>)}
    </article>
  );
};

// ───────────────────────── Employee ─────────────────────────

// Proof upload + note + «e-mail the beneficiary»: «جاهز للاستلام» and «تم التسليم».
const ProofForm = ({ api, a, endpoint, title, hint, notifyLabel, confirmLabel, onDone, onCancel }) => {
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
      const { data } = await api.post(`${BASE}/mine/${a.assignmentId}/${endpoint}`, { note, fileIds: files.map(f => f.fileId), notifyCustomer });
      toast.success(data.messageAr || 'تم');
      onDone?.(data);
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  return (
    <div className="sv-done">
      <b>{title}</b>
      <small>{hint}</small>
      <div className="sv-files">
        <label className="tq-btn sm">📎 إرفاق صور / ملفات<input type="file" multiple hidden accept="image/*,application/pdf" onChange={pick} /></label>
        {up > 0 && <small>جارٍ الرفع…</small>}
        {files.map(f => <span key={f.fileId} className="sv-chip">{f.name} <button type="button" aria-label={`إزالة ${f.name}`} onClick={() => setFiles(fs => fs.filter(x => x.fileId !== f.fileId))}>✕</button></span>)}
      </div>
      <textarea className="tq-in" rows={2} value={note} maxLength={3000} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" aria-label="ملاحظة" />
      <label className="sv-check"><input type="checkbox" checked={notifyCustomer} onChange={(e) => setNotify(e.target.checked)} /> {notifyLabel}</label>
      <div className="tq-actions">
        <button type="button" className="tq-btn sm ok" disabled={busy || up > 0 || !files.length} onClick={go}>{busy ? 'جارٍ الحفظ…' : confirmLabel}</button>
        <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>
      </div>
    </div>
  );
};

// The 3D print's quote: the cost (weight × rate + setup [+ colors]), the
// estimated print time and the expected ready date → e-mailed to the beneficiary.
const QuoteForm = ({ api, r, a, onDone, onCancel, onCoupon }) => {
  const q = r.quote || {};
  const [rates, setRates] = useState(null);
  const [v, setV] = useState({
    weight: q.weight ?? '', printHours: q.printHours ?? '', readyBy: q.readyBy || '',
    materialRate: q.materialRate ?? '', setupFee: q.setupFee ?? '', multiColorFee: q.multiColorFee ?? ''
  });
  const [more, setMore] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`${BASE}/mine/${a.assignmentId}/rates`).then(({ data }) => setRates(data)).catch(() => {}); }, [api, a.assignmentId]);
  const set = (k) => (e) => setV(x => ({ ...x, [k]: e.target.value }));
  const mat = String(r.material || '').toUpperCase();
  const preview = useMemo(() => {
    const w = Number(v.weight);
    if (!rates || !(w > 0)) return null;
    const rate = v.materialRate !== '' ? Number(v.materialRate) : Number(rates[mat] || 0);
    const setup = v.setupFee !== '' ? Number(v.setupFee) : Number(rates.setupFee || 0);
    const multi = r.colorMode === 'multi' ? (v.multiColorFee !== '' ? Number(v.multiColorFee) : Number(rates.multiColorFee || 0)) : 0;
    const sub = Math.max(w * rate + setup + multi, Number(rates.minCharge || 0));
    const pct = Number(r.discountPercent) || 0;
    return { sub, total: Math.round((sub - sub * pct / 100) * 100) / 100, pct };
  }, [rates, v, mat, r.colorMode, r.discountPercent]);
  const go = async () => {
    setBusy(true);
    try {
      const body = { estimatedWeight: Number(v.weight), printHours: v.printHours === '' ? null : Number(v.printHours), readyBy: v.readyBy || null, sendEmail };
      ['materialRate', 'setupFee', 'multiColorFee'].forEach(k => { if (v[k] !== '' && Number.isFinite(Number(v[k]))) body[k] = Number(v[k]); });
      const { data } = await api.post(`${BASE}/mine/${a.assignmentId}/quote`, body);
      toast.success(data.messageAr || 'أُرسل عرض السعر');
      onDone?.(data);
    } catch (err) { toast.error(errText(err, 'تعذّر حفظ عرض السعر')); }
    setBusy(false);
  };
  return (
    <div className="sv-done sv-quote">
      <b>💰 عرض السعر</b>
      <small>يصل للمستفيد بالبريد مع رابط الموافقة أو الرفض، ويظهر للمدير بتفاصيله في سجل العملية.</small>
      <div className="sv-quote-grid">
        <label><span>الوزن التقديري (غ) <i>*</i></span><input className="tq-in" type="number" min="0.1" step="0.1" value={v.weight} onChange={set('weight')} placeholder="مثال: 45.5" /></label>
        <label><span>مدة الطباعة (ساعات)</span><input className="tq-in" type="number" min="0.25" step="0.25" value={v.printHours} onChange={set('printHours')} placeholder="مثال: 3.5" /></label>
        <label><span>موعد الجاهزية المتوقع</span><input className="tq-in" type="date" min={todayRiyadh()} value={v.readyBy} onChange={set('readyBy')} /></label>
      </div>
      {!more ? <button type="button" className="tq-link" onClick={() => setMore(true)}>تعديل سعر الغرام / رسوم الإعداد</button> : (
        <div className="sv-quote-grid">
          <label><span>سعر الغرام ({r.material})</span><input className="tq-in" type="number" min="0" step="0.01" value={v.materialRate} onChange={set('materialRate')} placeholder={rates ? String(rates[mat] ?? '') : 'الافتراضي'} /></label>
          <label><span>رسوم الإعداد</span><input className="tq-in" type="number" min="0" step="0.01" value={v.setupFee} onChange={set('setupFee')} placeholder={rates ? String(rates.setupFee ?? '') : 'الافتراضي'} /></label>
          {r.colorMode === 'multi' && <label><span>رسوم الألوان</span><input className="tq-in" type="number" min="0" step="0.01" value={v.multiColorFee} onChange={set('multiColorFee')} placeholder={rates ? String(rates.multiColorFee ?? '') : 'الافتراضي'} /></label>}
        </div>
      )}
      <CouponRow api={api} r={r} a={a} onApplied={onCoupon} />
      {preview && <div className="sv-quote-preview">الإجمالي: {preview.pct ? <><s>{money(preview.sub)}</s> − {preview.pct}% → </> : null}<b>{money(preview.total)}</b>{v.printHours ? ` · ${hoursText(v.printHours)}` : ''}{v.readyBy ? ` · جاهز ${fmtDay(v.readyBy)}` : ''}</div>}
      <label className="sv-check"><input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} /> إرسال عرض السعر للمستفيد بالبريد الآن</label>
      <div className="tq-actions">
        <button type="button" className="tq-btn sm primary" disabled={busy || !(Number(v.weight) > 0)} onClick={go}>{busy ? 'جارٍ الحفظ…' : sendEmail ? 'إرسال عرض السعر' : 'حفظ عرض السعر'}</button>
        {onCancel && <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={onCancel}>إلغاء</button>}
      </div>
    </div>
  );
};

// A discount code on the request, before the beneficiary decides (an empty
// code takes it off); the total in the quote follows it.
const CouponRow = ({ api, r, a, onApplied }) => {
  const [code, setCode] = useState(r.coupon || '');
  const [busy, setBusy] = useState(false);
  const go = async (value) => {
    setBusy(true);
    try {
      const { data } = await api.post(`${BASE}/mine/${a.assignmentId}/coupon`, { code: value });
      toast.success(data.messageAr || 'تم');
      if (!value) setCode('');
      onApplied?.(data);
    } catch (err) { toast.error(errText(err, 'تعذّر تطبيق الكود')); }
    setBusy(false);
  };
  return (
    <div className="sv-coupon">
      <span>🏷 كود الخصم</span>
      <input className="tq-in" dir="ltr" value={code} maxLength={40} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="FAB20" aria-label="كود الخصم" />
      <button type="button" className="tq-btn sm ghost" disabled={busy || !code.trim() || code.trim() === r.coupon} onClick={() => go(code.trim())}>تطبيق</button>
      {r.coupon && <button type="button" className="tq-link" disabled={busy} onClick={() => go('')}>إزالة ({r.coupon}{r.discountPercent ? ` · ${r.discountPercent}%` : ''})</button>}
    </div>
  );
};

// A single step button with «e-mail the beneficiary» (start printing / confirm the order).
const StepAction = ({ label, notifyLabel, busy, onGo }) => {
  const [notifyCustomer, setNotify] = useState(true);
  return (
    <div className="sv-step-action">
      <button type="button" className="tq-btn sm primary" disabled={busy} onClick={() => onGo(notifyCustomer)}>{label}</button>
      <label className="sv-check"><input type="checkbox" checked={notifyCustomer} onChange={(e) => setNotify(e.target.checked)} /> {notifyLabel}</label>
    </div>
  );
};

const EmployeeCard = ({ r: row, api, onChanged }) => {
  const [full, setFull] = useState(null);
  const r = full ? { ...row, ...full } : row;
  const a = r.assignment;
  const active = !['delivered', 'cancelled', 'customer_rejected', 'emp_rejected'].includes(r.stage);
  const [open, setOpen] = useState(active);
  const [reject, setReject] = useState(null);
  const [form, setForm] = useState(null); // quote | ready | delivered
  const [showLog, setShowLog] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`${BASE}/mine/${a.assignmentId}`).then(({ data }) => setFull(data)).catch(() => {}), [api, a.assignmentId]);
  useEffect(() => { if ((open || showLog) && !full) load(); }, [open, showLog, full, load]);
  const after = (data) => { if (data?.assignment) setFull(data); setForm(null); onChanged(); };
  const onCoupon = (data) => { if (data?.assignment) setFull(data); onChanged(); };
  const post = async (path, body, fb) => {
    setBusy(true);
    try {
      const { data } = await api.post(`${BASE}/mine/${a.assignmentId}/${path}`, body);
      toast.success(data.messageAr || 'تم');
      after(data);
    } catch (err) { toast.error(errText(err, fb)); }
    setBusy(false);
  };
  const respond = async (accept) => {
    setBusy(true);
    try {
      const { data } = await api.post(`${BASE}/mine/${a.assignmentId}/respond`, accept ? { accept: true } : { accept: false, reason: reject });
      toast.success(data.messageAr || 'تم');
      setReject(null); setFull(null); onChanged();
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setBusy(false);
  };
  const canPay = !r.paidAt && ['to_print', 'printing', 'ready', 'confirm', 'preparing'].includes(r.stage) && Number(r.amount) !== 0;
  return (
    <article className={`tq-card sv-card st-${r.stage}`}>
      <CardHead r={r} who={<span>أُسند {fmtT(a.assignedAt)} — {a.assignedBy}</span>} />
      <Steps r={r} />
      <Facts r={r} />
      {a.managerNote && <div className="tq-note blue"><b>ملاحظة المدير: </b>{a.managerNote}</div>}
      {r.stage === 'emp_rejected' && <div className="tq-note"><b>سبب اعتذارك: </b>{a.reason} — بانتظار إعادة إسناد المدير.</div>}
      {r.stage === 'customer_rejected' && <div className="tq-note red"><b>رفض المستفيد عرض السعر{r.decision?.message ? ': ' : ''}</b>{r.decision?.message || ''}</div>}
      {r.stage === 'customer' && <div className="tq-note amber">⏳ أُرسل عرض السعر — بانتظار موافقة المستفيد من الرابط في بريده. يمكنك تعديله وإعادة إرساله.</div>}
      {open && <Details r={r} api={api} modelFiles={full?.modelFiles} assignmentId={a.assignmentId} />}

      {/* The next step, right here */}
      {r.stage === 'awaiting' && reject == null && (
        <div className="tq-actions">
          <button type="button" className="tq-btn sm ok" disabled={busy} onClick={() => respond(true)}>✓ قبول الطلب</button>
          <button type="button" className="tq-btn sm danger" disabled={busy} onClick={() => setReject('')}>✕ اعتذار</button>
        </div>
      )}
      {reject != null && (
        <div className="sv-reject">
          <label htmlFor={`sv-r-${a.assignmentId}`}>سبب الاعتذار <i>*</i> <small>— يصل للمدير ليعيد إسناده</small></label>
          <textarea id={`sv-r-${a.assignmentId}`} className="tq-in" rows={2} value={reject} onChange={(e) => setReject(e.target.value)} autoFocus />
          <div className="tq-actions">
            <button type="button" className="tq-btn sm danger" disabled={busy || reject.trim().length < 5} onClick={() => respond(false)}>إرسال</button>
            <button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => setReject(null)}>إلغاء</button>
          </div>
        </div>
      )}
      {r.kind === 'print3d' && r.stage === 'quote' && <QuoteForm api={api} r={r} a={a} onDone={after} onCoupon={onCoupon} />}
      {r.kind === 'print3d' && r.stage === 'customer' && (form === 'quote'
        ? <QuoteForm api={api} r={r} a={a} onDone={after} onCancel={() => setForm(null)} onCoupon={onCoupon} />
        : <div className="tq-actions"><button type="button" className="tq-btn sm ghost" onClick={() => setForm('quote')}>✎ تعديل عرض السعر وإعادة إرساله</button></div>)}
      {r.kind === 'print3d' && r.stage === 'to_print' && <StepAction busy={busy} label="🖨 بدء الطباعة" notifyLabel="إشعار المستفيد بالبريد أن طلبه قيد الطباعة" onGo={(n) => post('status', { status: 'printing', notifyCustomer: n }, 'تعذّر الحفظ')} />}
      {r.kind === 'store' && r.stage === 'confirm' && <StepAction busy={busy} label="✓ تأكيد الطلب والبدء في تجهيزه" notifyLabel="إشعار المستفيد بالبريد بتأكيد طلبه" onGo={(n) => post('status', { status: 'confirmed', notifyCustomer: n }, 'تعذّر الحفظ')} />}
      {['to_print', 'printing', 'confirm', 'preparing'].includes(r.stage) && (form === 'ready'
        ? <ProofForm api={api} a={a} endpoint="done" title="📦 جاهز للاستلام — إثبات التنفيذ" hint="أرفق صورة الطلب المنفّذ (ملف واحد على الأقل)." notifyLabel="إشعار المستفيد بالبريد أن طلبه جاهز للاستلام" confirmLabel="تأكيد: جاهز للاستلام" onDone={after} onCancel={() => setForm(null)} />
        : (r.stage === 'printing' || r.stage === 'preparing' || r.stage === 'confirm' || r.stage === 'to_print') && <div className="tq-actions"><button type="button" className={`tq-btn sm ${['printing', 'preparing'].includes(r.stage) ? 'primary' : 'ghost'}`} onClick={() => setForm('ready')}>📦 جاهز للاستلام</button></div>)}
      {r.stage === 'ready' && (form === 'delivered'
        ? <ProofForm api={api} a={a} endpoint="delivered" title="🤝 تم التسليم — إثبات التسليم" hint="أرفق صورة التسليم للمستفيد أو سند الاستلام الموقّع." notifyLabel="إرسال بريد للمستفيد بإتمام التسليم" confirmLabel="تأكيد التسليم" onDone={after} onCancel={() => setForm(null)} />
        : <div className="tq-actions"><button type="button" className="tq-btn sm ok" onClick={() => setForm('delivered')}>🤝 تم التسليم للمستفيد</button></div>)}
      {canPay && <div className="tq-actions"><button type="button" className="tq-btn sm ghost" disabled={busy} onClick={() => post('paid', {}, 'تعذّر تسجيل الدفع')}>💳 تسجيل استلام الدفع ({money(r.amount)})</button></div>}

      <div className="tq-actions">
        <button type="button" className="tq-btn sm" aria-expanded={showLog} onClick={() => setShowLog(s => !s)}>🧾 {showLog ? 'إخفاء سجل العملية' : 'سجل العملية'}</button>
        <button type="button" className="tq-link" onClick={() => setOpen(o => !o)}>{open ? 'إخفاء التفاصيل' : 'تفاصيل الطلب'}</button>
      </div>
      {showLog && (full ? <Timeline items={full.timeline} api={api} fileUrl={(id) => `${BASE}/mine/files/${id}`} /> : <div className="sv-muted">جارٍ التحميل…</div>)}
    </article>
  );
};

// ───────────────────────── Board ─────────────────────────

const ServiceAssignBoard = ({ api, mode = 'manager', theme, onCount, title, intro }) => {
  const [rows, setRows] = useState(null);
  const [defaults, setDefaults] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [filter, setFilter] = useState(null);
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    try {
      if (mode === 'manager') {
        const { data } = await api.get(`${BASE}/admin`);
        setRows(data.rows || []); setDefaults(data.defaults || null);
      } else {
        const { data } = await api.get(`${BASE}/mine`);
        setRows(Array.isArray(data) ? data : []);
      }
    } catch (err) { toast.error(errText(err, 'تعذّر تحميل الطلبات')); setRows([]); }
  }, [api, mode]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (mode !== 'manager') return;
    api.get(`${BASE}/admin/employees`).then(({ data }) => setEmployees(data.employees || [])).catch(() => {});
  }, [api, mode]);
  const groups = GROUPS[mode === 'manager' ? 'manager' : 'employee'];
  const inGroup = (r, g) => !g[3] || g[3].includes(r.stage);
  const counts = useMemo(() => {
    const c = {};
    const list = (rows || []).filter(r => kind === 'all' || r.kind === kind);
    groups.forEach(g => { c[g[0]] = list.filter(r => inGroup(r, g)).length; });
    return c;
  }, [rows, kind, groups]);
  useEffect(() => {
    if (!rows) return;
    const g = groups[0];
    // The manager's badge: every request not closed yet.
    onCount?.(mode === 'manager'
      ? rows.filter(r => !CLOSED_STAGES.includes(r.stage)).length
      : rows.filter(r => inGroup(r, g)).length + rows.filter(r => r.stage === 'ready').length);
  }, [rows, mode, onCount, groups]);

  const first = groups.find(g => g[0] !== 'all' && counts[g[0]])?.[0] || 'all';
  const active = filter || first;
  const g = groups.find(x => x[0] === active) || groups[groups.length - 1];
  const needle = q.trim().toLowerCase();
  const shown = (rows || []).filter(r => (kind === 'all' || r.kind === kind) && inGroup(r, g)
    && (!needle || `${r.no} ${r.customerName} ${r.customerPhone} ${r.assignment?.employeeName || ''}`.toLowerCase().includes(needle)));

  if (!rows) return <div className="tq" data-theme={theme}><div className="tq-empty">جارٍ التحميل…</div></div>;
  return (
    <div className="tq sv" data-theme={theme} dir="rtl">
      <div className="tq-head">
        <div>
          <h2>{title || (mode === 'manager' ? 'طلبات المتجر والطباعة ثلاثية الأبعاد' : 'طلبات المتجر والطباعة')}</h2>
          <p>{intro || (mode === 'manager'
            ? 'كل طلب من الإسناد إلى التسليم في بطاقة واحدة: أسنده لموظف، ثم تابع مراحله — عرض السعر بتفاصيله ومدة الطباعة وموعد الجاهزية، قرار المستفيد، الطباعة، الجاهزية، والتسليم مع الإثبات. «سجل العملية» يعرض كل خطوة وكل بريد وصل للمستفيد.'
            : 'نفّذ كل خطوة من البطاقة نفسها: اقبل الطلب، أرسل عرض السعر (للطباعة) أو أكّد الطلب (للمتجر)، ابدأ التنفيذ، ثم «جاهز للاستلام» و«تم التسليم» مع الإثبات. كل خطوة تُسجَّل للمدير ويمكن إشعار المستفيد بها.')}</p>
        </div>
      </div>
      {mode === 'manager' && <Defaults api={api} employees={employees} defaults={defaults} onSaved={load} />}
      <div className="tq-sum" role="tablist" aria-label="مراحل الطلبات">
        {groups.map(([k, label, dot]) => (
          <button type="button" key={k} role="tab" aria-selected={active === k} className={active === k ? 'on' : ''} onClick={() => setFilter(k)}>
            {dot && <i className={`tq-dot-${dot}`} />}{label}{!NO_COUNT.includes(k) && <> <b>{counts[k] || 0}</b></>}
          </button>
        ))}
      </div>
      <div className="sv-bar">
        <input className="tq-in sv-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث برقم الطلب أو اسم المستفيد أو الجوال" aria-label="بحث" />
        <select className="tq-in sv-kind" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="نوع الطلب">
          <option value="all">كل الطلبات</option>
          <option value="print3d">🖨 الطباعة ثلاثية الأبعاد</option>
          <option value="store">🛒 المتجر</option>
        </select>
      </div>
      {shown.length ? (
        <div className="tq-list">
          {shown.map(r => (mode === 'manager'
            ? <ManagerCard key={`${r.kind}:${r.refId}:${r.stage}:${r.assignment?.employeeId || ''}`} r={r} api={api} employees={employees} defaults={defaults} onChanged={load} />
            : <EmployeeCard key={`${r.assignment.assignmentId}:${r.stage}`} r={r} api={api} onChanged={load} />))}
        </div>
      ) : (
        <div className="tq-empty">{mode === 'manager' ? (active === 'waiting' ? 'لا توجد طلبات بانتظار الإسناد' : 'لا توجد طلبات هنا') : (rows.length ? 'لا توجد طلبات هنا' : 'لم يُسند إليك أي طلب بعد')}</div>
      )}
    </div>
  );
};

export default ServiceAssignBoard;
